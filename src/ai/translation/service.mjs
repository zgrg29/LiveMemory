import {callProvider} from '../providers/adapters.mjs';
import {providerSessionId} from '../providers/session.mjs';
import {assertSafeResolvedUrl} from '../providers/url-safety.mjs';
import {addUsage, countRequestWithoutUsage} from '../providers/pricing.mjs';
import {providerFromConfig} from '../api/runner.mjs';
import {sleepWithSignal} from '../runtime/json.mjs';
import {retryDelayMs} from '../runtime/scheduler.mjs';
import {ERROR_KIND, isCanceledError, shouldRetryAttempt} from '../runtime/attempt.mjs';
import {withTransaction} from '../../storage/database/connection.mjs';
import {
  getTranslationRun,
  insertTranslationRun,
  latestTranslationRun,
  listTranslationItems,
  markRunningTranslationRunsInterrupted,
  updateTranslationRun,
  upsertTranslationItem
} from '../../storage/repositories/ai-translations.mjs';
import {readTranslationSource} from './source.mjs';
import {
  applyReportTranslation,
  translationSourceLocale
} from './apply.mjs';
import {
  collectTranslatableItems,
  sanitizeTranslatedText,
  summarizeTranslation,
  translationRowKey,
  TRANSLATION_VERSION
} from './fields.mjs';
import {SUPPORTED_LOCALES} from '../constants.mjs';
import {LOCALE_REGISTRY} from '../../shared/locale.mjs';
import {createId} from '../../shared/ids.mjs';
import {buildTranslationMessages, translationOutputBudget, translationResponseOptions,
  parseTranslationAnswer, isTranslationFormatRejection, providerResponseShape} from './protocol.mjs';

/**
 * On-demand translation of an already imported report.
 *
 * This service is intentionally independent from AnalysisRunner:
 *   - it never creates an ai_job, never reads chat messages and never runs
 *     session/memory analysis;
 *   - its usage and cost live in ai_translation_runs, never in ai_jobs;
 *   - it only writes ai_translations rows (display cache) and never touches
 *     ai_results, memory_facts or viewer_memories.
 */

const DEFAULT_TIMEOUT_MS = 180000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_CHUNK_CHARS = 6000;
const MAX_ITEMS_PER_CHUNK = 40;

const LOCALE_NAME = Object.freeze(Object.fromEntries(
  LOCALE_REGISTRY.map((entry) => [entry.code, `${entry.englishName ?? entry.nativeName} (${entry.code})`])
));

const ERROR_CODES = Object.freeze({
  LOCALE_INVALID: 'TRANSLATION_LOCALE_INVALID',
  NOT_NEEDED: 'TRANSLATION_NOT_NEEDED',
  CONSENT_REQUIRED: 'TRANSLATION_CONSENT_REQUIRED',
  PROVIDER_REQUIRED: 'TRANSLATION_PROVIDER_REQUIRED',
  PROVIDER_NOT_FOUND: 'TRANSLATION_PROVIDER_NOT_FOUND',
  CREDENTIAL_MISSING: 'TRANSLATION_CREDENTIAL_MISSING',
  NO_TEXT: 'TRANSLATION_NO_TEXT',
  ALREADY_RUNNING: 'TRANSLATION_ALREADY_RUNNING',
  SESSION_NOT_FOUND: 'TRANSLATION_SESSION_NOT_FOUND'
});

export class TranslationError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = 'TranslationError';
    this.code = code;
    this.details = details;
  }
}

function chunkItems(items, {maxChars = DEFAULT_CHUNK_CHARS, maxItems = MAX_ITEMS_PER_CHUNK} = {}) {
  const chunks = [];
  let current = [];
  let chars = 0;
  for (const item of items) {
    const size = item.text.length;
    if (current.length > 0 && (chars + size > maxChars || current.length >= maxItems)) {
      chunks.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function publicProvider(config) {
  return {
    id: config.id,
    name: config.name ?? null,
    modelId: config.modelId ?? null,
    providerId: config.providerId ?? null,
    hasCredential: config.hasCredential === true,
    isDefault: config.isDefault === true,
    pricingStatus: config.pricingStatus ?? null,
    pricing: config.pricing ?? null
  };
}

export class ReportTranslationService {
  constructor({
    db,
    configStore,
    logger = null,
    now = Date.now,
    fetchImpl = globalThis.fetch,
    maxRetries = DEFAULT_MAX_RETRIES,
    chunkChars = DEFAULT_CHUNK_CHARS,
    idleTimeoutMs = null
  }) {
    this.db = db;
    this.configStore = configStore;
    this.logger = logger;
    this.now = now;
    this.fetchImpl = fetchImpl;
    this.maxRetries = Math.max(0, Math.min(3, Number(maxRetries) || 0));
    this.chunkChars = Math.max(500, Math.min(40000, Number(chunkChars) || DEFAULT_CHUNK_CHARS));
    this.idleTimeoutMs = idleTimeoutMs ?? null;
    this.active = new Map();
    this.urlChecks = new Map();
    this.urlCheckTtlMs = 5 * 60 * 1000;
    try {
      markRunningTranslationRunsInterrupted(db, {now: this.now()});
    } catch (error) {
      this.logger?.warn?.({event: 'ai.translation.recover.failed', code: error?.code ?? 'db'});
    }
  }

  providers() {
    return this.configStore.list().map(publicProvider);
  }

  #key(sessionId, targetLocale) {
    return `${sessionId}\u0000${targetLocale}`;
  }

  #activeProgress(sessionId, targetLocale) {
    return this.active.get(this.#key(sessionId, targetLocale))?.progress ?? null;
  }

  /**
   * Build a read-only status object for one session/locale.
   * Cached translations are applied to the returned report payload only for the
   * caller that needs it; this method itself never writes.
   */
  async getStatus(sessionId, targetLocale, view = 'chat') {
    if (!SUPPORTED_LOCALES.includes(targetLocale)) {
      throw new TranslationError(ERROR_CODES.LOCALE_INVALID, {locale: targetLocale});
    }
    const report = readTranslationSource(this.db, sessionId, view);
    if (!report) throw new TranslationError(ERROR_CODES.SESSION_NOT_FOUND, {sessionId});
    const {translation} = applyReportTranslation(this.db, report, {
      locale: targetLocale,
      providers: this.providers()
    });
    if (translation.status === 'running') {
      const progress = this.#activeProgress(sessionId, targetLocale);
      if (progress) translation.progress = progress;
    }
    return {sessionId, translation};
  }

  /**
   * Start (or resume) translation of missing and previously failed items.
   * Successful items are never re-requested: they are already cached.
   */
  async start({sessionId, targetLocale, configId = null, consent = false, view = 'chat', revision = null} = {}) {
    if (typeof sessionId !== 'string' || !sessionId.trim()
      || (configId != null && typeof configId !== 'string')) {
      throw new TranslationError('TRANSLATION_REQUEST_INVALID');
    }
    if (!SUPPORTED_LOCALES.includes(targetLocale)) {
      throw new TranslationError(ERROR_CODES.LOCALE_INVALID, {locale: targetLocale});
    }
    if (consent !== true) throw new TranslationError(ERROR_CODES.CONSENT_REQUIRED);
    const session = readTranslationSource(this.db, sessionId, view);
    if (!session) throw new TranslationError(ERROR_CODES.SESSION_NOT_FOUND, {sessionId});
    if (session.speechView && session.result.id !== `${view}:${revision}`) {
      throw new TranslationError('TRANSLATION_REQUEST_INVALID');
    }
    const translatorVersion = session.translatorVersion ?? TRANSLATION_VERSION;
    const sourceLocale = translationSourceLocale(session);
    if (sourceLocale && targetLocale === sourceLocale) {
      throw new TranslationError(ERROR_CODES.NOT_NEEDED, {locale: targetLocale});
    }
    const items = collectTranslatableItems(session);
    if (items.length === 0) throw new TranslationError(ERROR_CODES.NO_TEXT);

    if (this.active.has(this.#key(sessionId, targetLocale))) {
      throw new TranslationError(ERROR_CODES.ALREADY_RUNNING, {locale: targetLocale});
    }
    // One translation run per broadcast. Two concurrent languages would be
    // valid technically but would make progress and cost attribution confusing;
    // the UI can switch to the other language after the current run settles.
    for (const key of this.active.keys()) {
      if (key.startsWith(`${sessionId}\u0000`)) {
        throw new TranslationError(ERROR_CODES.ALREADY_RUNNING, {locale: targetLocale});
      }
    }

    const cached = listTranslationItems(this.db, {
      sessionId,
      targetLocale,
      translatorVersion, items
    });
    const state = summarizeTranslation(items, cached, {
      targetLocale,
      sourceLocale,
      run: latestTranslationRun(this.db, {sessionId, targetLocale, translatorVersion}),
      providers: this.providers()
    });
    const byKey = new Map(cached.map(row =>
      [translationRowKey(row.targetKind, row.targetId, row.itemPath, row.sourceHash), row]));
    const pending = items.filter((item) => {
      const row = byKey.get(translationRowKey(item.kind, item.targetId, item.path, item.hash));
      return !row || row.status !== 'ok' || !sanitizeTranslatedText(row.translatedText);
    });
    if (pending.length === 0) {
      return {sessionId, translation: {...state, status: 'complete'}};
    }

    const config = configId ? this.configStore.get(configId) : null;
    if (!config) throw new TranslationError(ERROR_CODES.PROVIDER_REQUIRED);
    if (!config.modelId) throw new TranslationError(ERROR_CODES.PROVIDER_REQUIRED);
    if (!this.configStore.hasSecret(config.id)) {
      throw new TranslationError(ERROR_CODES.CREDENTIAL_MISSING, {configId: config.id});
    }

    const run = insertTranslationRun(this.db, {
      id: createId('atr'),
      sessionId,
      targetLocale,
      sourceLocale,
      status: 'running',
      providerConfigId: config.id,
      providerId: config.providerId,
      modelId: config.modelId,
      translatorVersion,
      totalItems: items.length,
      translatedItems: state.translated,
      failedItems: state.failed,
      pendingItems: pending.length,
      startedAt: this.now()
    });
    const controller = new AbortController();
    const progress = {
      phase: 'preparing',
      chunksDone: 0,
      chunksTotal: chunkItems(pending, {maxChars: this.chunkChars}).length,
      itemsDone: 0,
      itemsTotal: pending.length,
      totalItems: items.length
    };
    const promise = this.#run({
      sessionId,
      targetLocale,
      sourceLocale,
      config,
      run,
      items,
      pending,
      progress,
      signal: controller.signal
    }).catch((error) => {
      this.#finishWithError(run.id, sessionId, targetLocale, error, progress);
    }).finally(() => {
      this.active.delete(this.#key(sessionId, targetLocale));
    });
    this.active.set(this.#key(sessionId, targetLocale), {controller, promise, runId: run.id, progress});
    const status = await this.getStatus(sessionId, targetLocale, view);
    return {sessionId, translation: status.translation};
  }

  #finishWithError(runId, sessionId, targetLocale, error, progress) {
    const causeCode = error?.code ?? null;
    const code = isCanceledError(error) ? 'TRANSLATION_INTERRUPTED'
      : (causeCode?.startsWith('ERR_SQLITE') || (progress?.phase === 'saving' && !error?.kind)
        ? 'TRANSLATION_STORAGE_FAILED' : (!error?.kind && !(error instanceof TranslationError)
          ? 'TRANSLATION_INTERNAL_ERROR' : (causeCode ?? 'TRANSLATION_FAILED')));
    try {
      const row = getTranslationRun(this.db, runId);
      updateTranslationRun(this.db, runId, {
        status: code === 'TRANSLATION_INTERRUPTED' ? 'interrupted' : 'failed',
        error: {code, causeCode, phase: progress?.phase ?? 'preparing', kind: error?.kind ?? null, httpStatus: error?.status ?? null, at: this.now()},
        pendingItems: Math.max(0, Number(row?.totalItems ?? 0) - Number(row?.translatedItems ?? 0) - Number(row?.failedItems ?? 0)),
        updatedAt: this.now(),
        completedAt: this.now()
      });
    } catch {
      /* best effort */
    }
    this.logger?.warn?.({
      event: 'ai.translation.failed',
      sessionId,
      targetLocale,
      code,
      chunksDone: progress?.chunksDone ?? null,
      itemsDone: progress?.itemsDone ?? null
    });
  }

  async #run({sessionId, targetLocale, sourceLocale, config, run, items, pending, progress, signal}) {
    const provider = providerFromConfig(config, {responseMode: 'non_streaming'});
    await this.#ensureSafeProviderUrl(provider);
    // Reading translation is a conversation of its own: one stable id for every
    // chunk and retry of this run, distinct per session and target language, and
    // distinct from the analysis jobs that produced the report.
    const providerSession = providerSessionId(
      'translate',
      config.id ?? config.providerId,
      sessionId,
      targetLocale
    );
    this.logger?.info?.({
      event: 'ai.translation.start',
      sessionId,
      targetLocale,
      provider: config.providerId,
      model: config.modelId,
      totalItems: items.length,
      pendingItems: pending.length
    });
    let usage = null;
    let translated = run.translatedItems;
    let failed = 0;
    let failureCode = null;
    let failureDetails = null;
    let responseOptions = translationResponseOptions(config);
    let formatFallbackUsed = false;
    const chunks = chunkItems(pending, {maxChars: this.chunkChars});
    progress.phase = 'translating';
    progress.chunksTotal = chunks.length;

    for (let index = 0; index < chunks.length; index += 1) {
      if (signal.aborted) {
        const error = Object.assign(new Error('translation canceled'), {code: 'ANALYSIS_CANCELED'});
        error.kind = ERROR_KIND.CANCELED;
        throw error;
      }
      progress.phase = 'translating';
      const chunk = chunks[index];
      const ids = chunk.map((_item, itemIndex) => `t${itemIndex + 1}`);
      let answer;
      let lastError = null;
      let chunkFailure = null;
      const outputBudget = translationOutputBudget(chunk);
      for (let attempt = 0; attempt <= this.maxRetries + 1; attempt += 1) {
        let usageRecorded = false;
        let dispatched = false;
        const previousUsage = usage;
        const saveAttempt = (actual) => {
          usage = this.#addUsage(previousUsage, actual, provider.pricing);
          usage.retries = (previousUsage?.retries ?? 0) + Number(attempt > 0);
          usage.retryTokens = (previousUsage?.retryTokens ?? 0) +
            (attempt > 0 ? (actual?.inputTokens ?? 0) + (actual?.outputTokens ?? 0) : 0);
          updateTranslationRun(this.db, run.id, {usage, updatedAt: this.now()});
        };
        let responseShape = null;
        let responseMetadata = Promise.resolve(null);
        try {
          const messages = buildTranslationMessages(chunk, targetLocale);
          const startedAt = this.now();
          const result = await callProvider(provider, {
            apiKey: this.configStore.secret(config.id),
            messages,
            maxTokens: outputBudget,
            ...responseOptions,
            fetchImpl: async (...args) => {
              saveAttempt(null);
              dispatched = true;
              const response = await this.fetchImpl(...args);
              if (response.ok) {
                responseMetadata = response.clone().json().then(providerResponseShape,
                  () => ({envelope: 'invalid-http-json'}));
              }
              return response;
            },
            signal,
            timeoutMs: provider.timeoutMs,
            idleTimeoutMs: this.idleTimeoutMs ?? provider.timeoutMs,
            streaming: false,
            now: this.now,
            sessionId: providerSession
          });
          responseShape = await responseMetadata;
          if (dispatched) saveAttempt(result.usage);
          usageRecorded = true;
          const parsed = parseTranslationAnswer(result.text, ids, result);
          const diagnostics = {...responseShape, ...parsed.diagnostics,
            outputBudget, responseFormat: responseOptions.responseFormat};
          if (parsed.code) {
            chunkFailure = parsed.code;
            failureDetails = diagnostics;
            if (parsed.translations.size === 0) throw Object.assign(new Error(parsed.code), {
              code: parsed.code, kind: ERROR_KIND.INVALID_RESPONSE, diagnostics
            });
          }
          answer = parsed.translations;
          this.logger?.info?.({
            event: 'ai.translation.chunk',
            sessionId,
            targetLocale,
            chunk: index + 1,
            chunks: chunks.length,
            items: chunk.length,
            attempt: attempt + 1,
            durationMs: this.now() - startedAt,
            usageKnown: Boolean(result.usage), diagnostics
          });
          break;
        } catch (error) {
          responseShape = await responseMetadata;
          if (error?.code === 'PROVIDER_RESPONSE_EMPTY') {
            error.code = error.finishReason === 'length' ? 'TRANSLATION_OUTPUT_TRUNCATED'
              : (responseShape?.contentField === false || responseShape?.textBlocks === 0
                ? 'TRANSLATION_FINAL_CONTENT_MISSING' : 'TRANSLATION_EMPTY_CONTENT');
            error.retryable = false;
          }
          error.diagnostics ??= {...responseShape, outputBudget, responseFormat: responseOptions.responseFormat,
            finishReason: ['stop', 'length', 'max_tokens', 'end_turn'].includes(error.finishReason) ? error.finishReason : null};
          lastError = error;
          failureDetails = error.diagnostics;
          if (dispatched && !usageRecorded && error?.usage) saveAttempt(error.usage);
          if (signal.aborted || isCanceledError(error)) {
            const canceled = Object.assign(new Error('translation canceled'), {code: 'ANALYSIS_CANCELED'});
            canceled.kind = ERROR_KIND.CANCELED;
            throw canceled;
          }
          if (!formatFallbackUsed && responseOptions.responseFormat !== 'none' && isTranslationFormatRejection(error)) {
            // A narrowly identified 400/422 rejected the optional output hint.
            // Keep the same ids/contract, and remember prompt-only for this run.
            responseOptions = {responseSchema: null, responseFormat: 'none'};
            formatFallbackUsed = true;
            continue;
          }
          if (formatFallbackUsed && isTranslationFormatRejection(error)) error.code = 'TRANSLATION_FORMAT_UNSUPPORTED';
          const retry = shouldRetryAttempt(error, {
            attempt,
            maxRetries: this.maxRetries,
            random: Math.random
          });
          if (!retry || attempt + 1 > this.maxRetries) break;
          const delay = error.kind === ERROR_KIND.RATE_LIMIT
            ? Math.min(300000, Number(error.retryAfterMs) || 1500)
            : retryDelayMs(attempt, {baseMs: 1000, maxMs: 15000, retryAfterMs: error.retryAfterMs});
          await sleepWithSignal(delay, signal);
        }
      }

      if (!answer) {
        const code = lastError?.code ?? 'TRANSLATION_PROVIDER_FAILED';
        failureCode = code;
        progress.phase = 'saving';
        const failedCounts = this.#saveChunk(sessionId, chunk, ids, null, {
          translatorVersion: run.translatorVersion,
          targetLocale, sourceLocale, config, errorCode: code
        });
        failed += failedCounts.failed;
        progress.chunksDone = index + 1;
        progress.itemsDone += chunk.length;
        this.#updateRunProgress(run.id, {translated, failed, usage}, progress, items);
        // Bounded transport retries have already finished. A content/protocol
        // error is not a reason to buy the same failure for every later chunk.
        this.logger?.warn?.({event: 'ai.translation.stopped', sessionId, targetLocale,
          code, chunk: index + 1, diagnostics: failureDetails});
        break;
      }

      // Save every successfully translated item. Missing/invalid ids in an
      // otherwise valid answer are recorded as failed so only those are retried.
      progress.phase = 'saving';
      const counts = this.#saveChunk(sessionId, chunk, ids, answer, {
        translatorVersion: run.translatorVersion,
        targetLocale, sourceLocale, config, errorCode: chunkFailure
      });
      translated += counts.ok;
      failed += counts.failed;
      progress.chunksDone = index + 1;
      progress.itemsDone += chunk.length;
      this.#updateRunProgress(run.id, {translated, failed, usage}, progress, items);
      if (chunkFailure || counts.failed > 0) {
        failureCode = chunkFailure ?? 'TRANSLATION_ITEM_MISSING';
        failureDetails ??= {expectedItems: chunk.length, recoveredItems: counts.ok, missingItems: counts.failed};
        this.logger?.warn?.({
          event: 'ai.translation.chunk.partial',
          sessionId,
          targetLocale,
          chunk: index + 1,
          ok: counts.ok,
          failed: counts.failed, code: failureCode, diagnostics: failureDetails
        });
        break;
      }
    }

    const rows = listTranslationItems(this.db, {
      sessionId,
      targetLocale,
      translatorVersion: run.translatorVersion, items
    });
    const summary = summarizeTranslation(items, rows, {
      targetLocale,
      sourceLocale,
      providers: this.providers()
    });
    const status = summary.status === 'complete'
      ? 'complete'
      : (summary.translated > 0 ? 'partial' : 'failed');
    updateTranslationRun(this.db, run.id, {
      status,
      translatedItems: summary.translated,
      failedItems: summary.failed,
      pendingItems: summary.missing,
      usage,
      error: status === 'complete'
        ? null
        : {code: failureCode ?? 'TRANSLATION_INCOMPLETE', at: this.now(), failedItems: summary.failed, diagnostics: failureDetails, stopped: true},
      updatedAt: this.now(),
      completedAt: this.now()
    });
    this.logger?.info?.({
      event: 'ai.translation.complete',
      sessionId,
      targetLocale,
      status,
      totalItems: summary.total,
      translatedItems: summary.translated,
      failedItems: summary.failed,
      usageKnown: Boolean(usage),
      costKnown: Boolean(usage?.cost)
    });
  }

  #addUsage(total, usage, pricing) {
    if (usage) return addUsage(total, usage, pricing);
    return countRequestWithoutUsage(total);
  }

  /**
   * Persist one chunk. `answer === null` marks every item failed (a request-level
   * failure); otherwise items missing from a valid answer are marked failed.
   * Already-successful items from an earlier run are never overwritten with a
   * failure because only `pending` items reach this method.
   */
  #saveChunk(sessionId, chunk, ids, answer, {targetLocale, sourceLocale, config, translatorVersion, errorCode = null}) {
    let ok = 0;
    let failed = 0;
    withTransaction(this.db, () => {
      chunk.forEach((item, index) => {
        const id = ids[index];
        const text = answer?.get(id) ?? null;
        if (text) {
          upsertTranslationItem(this.db, {
            sessionId,
            targetKind: item.kind,
            targetId: item.targetId,
            itemPath: item.path,
            targetLocale,
            sourceHash: item.hash,
            sourceLocale: item.sourceLocale ?? sourceLocale,
            translatedText: text,
            status: 'ok',
            providerConfigId: config.id,
            providerId: config.providerId,
            modelId: config.modelId,
            translatorVersion,
            now: this.now()
          });
          ok += 1;
        } else {
          upsertTranslationItem(this.db, {
            sessionId,
            targetKind: item.kind,
            targetId: item.targetId,
            itemPath: item.path,
            targetLocale,
            sourceHash: item.hash,
            sourceLocale: item.sourceLocale ?? sourceLocale,
            translatedText: null,
            status: 'failed',
            errorCode: errorCode ?? 'TRANSLATION_ITEM_MISSING',
            providerConfigId: config.id,
            providerId: config.providerId,
            modelId: config.modelId,
            translatorVersion,
            now: this.now()
          });
          failed += 1;
        }
      });
    });
    return answer === null ? {ok: 0, failed: chunk.length} : {ok, failed};
  }

  #updateRunProgress(runId, {usage}, progress, items) {
    const run = getTranslationRun(this.db, runId);
    const rows = listTranslationItems(this.db, {sessionId: run.sessionId, targetLocale: run.targetLocale,
      translatorVersion: run.translatorVersion, items});
    const state = summarizeTranslation(items, rows, {targetLocale: run.targetLocale});
    const translated = state.translated;
    const failed = state.failed;
    updateTranslationRun(this.db, runId, {
      translatedItems: translated,
      failedItems: failed,
      pendingItems: Math.max(0, Number(progress.totalItems) - Number(translated) - Number(failed)),
      usage,
      updatedAt: this.now()
    });
  }

  async #ensureSafeProviderUrl(provider) {
    const key = `${provider.baseUrl}|${provider.allowLocalNetwork === true ? 'local' : 'public'}`;
    const cached = this.urlChecks.get(key);
    if (cached && this.now() - cached.at < this.urlCheckTtlMs) return;
    try {
      await assertSafeResolvedUrl(provider.baseUrl, {
        allowLocalNetwork: provider.allowLocalNetwork === true
      });
      this.urlChecks.set(key, {at: this.now()});
    } catch (error) {
      throw Object.assign(new Error('translation base url blocked'), {
        code: error?.code ?? 'PROVIDER_URL_BLOCKED',
        kind: ERROR_KIND.CONFIG
      });
    }
  }

  async shutdown() {
    for (const active of this.active.values()) active.controller.abort();
    if (this.active.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.active.values()].map((item) => item.promise)),
        new Promise((resolve) => {
          const timer = setTimeout(resolve, 3000);
          timer.unref?.();
        })
      ]);
    }
  }

  cancel({sessionId, targetLocale, view = 'chat', revision = null}) {
    const active = this.active.get(this.#key(sessionId, targetLocale));
    const run = active && getTranslationRun(this.db, active.runId);
    const version = view === 'chat' ? TRANSLATION_VERSION : `${TRANSLATION_VERSION}:${view}:${revision}`;
    if (!run || run.translatorVersion !== version) throw new TranslationError('TRANSLATION_REQUEST_INVALID');
    active.controller.abort();
  }
}

export {ERROR_CODES as TRANSLATION_ERROR_CODES, LOCALE_NAME, chunkItems};
