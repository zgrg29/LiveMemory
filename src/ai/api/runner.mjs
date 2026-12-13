import {join} from 'node:path';
import {
  getJob,
  listJobBatches,
  listJobMemoryViewers,
  recordJobFailure,
  setJobMemoryViewerSplits,
  setJobUsage
} from '../../storage/repositories/ai-jobs.mjs';
import {getJobPackage} from '../../storage/repositories/ai-packages.mjs';
import {
  aggregateNodeSummary,
  getAggregateNode,
  listAggregateNodes,
  upsertAggregateNode
} from '../../storage/repositories/ai-aggregate-nodes.mjs';
import {latestResultForScope, listResults} from '../../storage/repositories/ai-results.mjs';
import {getSession} from '../../storage/repositories/sessions.mjs';
import {listSessionViewers} from '../../storage/repositories/viewers.mjs';
import {computeJobStatus} from '../tasks/status.mjs';
import {buildRecovery} from '../tasks/recovery.mjs';
import {validateAnalysisImport} from '../import/validate.mjs';
import {importAnalysisResult} from '../import/importer.mjs';
import {createSessionAnalysisJob, createViewerMemoryJob} from '../export/split-jobs.mjs';
import {ANALYSIS_MODE, TASK_KIND} from '../constants.mjs';
import {countFactQuality} from '../quality/facts.mjs';
import {callProvider, ProviderHttpError} from '../providers/adapters.mjs';
import {providerSessionId} from '../providers/session.mjs';
import {assertSafeResolvedUrl} from '../providers/url-safety.mjs';
import {addUsage, countRequestWithoutUsage} from '../providers/pricing.mjs';
import {AnalysisState} from '../runtime/state.mjs';
import {
  extractJsonObject,
  sleepWithSignal,
  cancellationError,
  looksDegenerate
} from '../runtime/json.mjs';
import {ProviderRequestScheduler, retryDelayMs} from '../runtime/scheduler.mjs';
import {
  ERROR_KIND,
  attemptRecord,
  isCanceledError,
  shouldRetryAttempt
} from '../runtime/attempt.mjs';
import {
  MIN_AGGREGATE_OUTPUT_TOKENS,
  DEFAULT_BATCH_INPUT_TOKENS,
  DIGEST_OUTPUT_TOKENS,
  MAX_AGGREGATE_DEPTH,
  MAX_AGGREGATE_NODES,
  MAX_MEMORY_SPLIT_DEPTH,
  MEMORY_MAX_VIEWERS_PER_BATCH,
  estimateJsonTokens,
  estimateMemoryViewerOutputTokens,
  estimateTokens,
  resolveAggregateContextBudget,
  resolveAggregateInputLimit,
  resolveAggregateOutputTokens,
  resolveBatchInputTokens,
  resolveDigestOutputTokens,
  resolveMaxCompletionTokens,
  resolveMemoryOutputTokens,
  resolveOutputTokens
} from '../batching/tokens.mjs';
import {
  AGGREGATE_NODE_PROTOCOL,
  AGGREGATE_NODE_VERSION,
  AGGREGATE_PLAN_VERSION,
  DIGEST_AGGREGATE_LIMITS,
  FINAL_AGGREGATE_LIMITS,
  MAX_DIGEST_UNITS,
  MAX_FINAL_UNITS,
  TIGHT_AGGREGATE_LIMITS,
  canonicalJson,
  checkBatchCoverage,
  collectDigestRefs,
  collectResultRefs,
  coverageLedger,
  deterministicDigest,
  deterministicFinal,
  digestHash,
  digestSchema,
  ensureFinalBatchEvidence,
  finalEnvelopeSchema,
  groupBatchesContiguously,
  groupSourceHash,
  normalizeDigestAnswer,
  normalizeFinalAnswer,
  partialReportsForPrompt,
  resultIsReportable,
  schemaIssuesFor,
  splitGroup,
  uniqueIntegers
} from '../aggregate/hierarchy.mjs';
import {
  SESSION_FILES,
  MEMORY_FILES,
  buildAggregateDigestPrompt,
  buildSessionPrompt,
  buildMemoryPrompt,
  buildTargetedMemoryPrompt,
  buildSessionAggregatePrompt,
  condenseBatchResult,
  buildRepairMessages,
  readAnalysisPackage
} from './prompts.mjs';
import {
  assembleMemoryCompact,
  assembleSessionAnswer,
  assembleSessionAggregateAnswer,
  mergeMemorySupplement
} from './compact.mjs';

/**
 * Configured-provider analysis runner.
 *
 * The only supported AI path is a user-supplied API key and a user-configured
 * provider/model. There is no anonymous free route and no manual prompt/JSON
 * round trip in the product UI. Session and memory are separate jobs:
 *
 *   - a session report is imported as soon as each batch succeeds;
 *   - a large session is split by an input-token budget and finished with one
 *     aggregate answer, so one oversized request can never block the report;
 *   - viewer memory batches are independent and may run with bounded
 *     concurrency inside one job;
 *   - a failed batch never aborts sibling batches that already produced or are
 *     producing a valid answer;
 *   - a memory failure never invalidates a saved session report, and already
 *     imported batches remain valid and are skipped on resume.
 *
 * Every answer still goes through the existing schema/business validator and
 * the single transactional importer. The runner never writes analysis tables
 * directly.
 */

const DEFAULT_TIMEOUT_MS = 180000;
const DEFAULT_IDLE_TIMEOUT_MS = 60000;
const MAX_CONCURRENCY = 8;

/** Repair and aggregate must never recreate an unbounded prompt. */
const MAX_REPAIR_INPUT_TOKENS = 48000;
const MAX_AGGREGATE_INPUT_TOKENS = 48000;
/** Minimum previous-answer text kept when a repair request is tightened. */
const MIN_REPAIR_PREVIOUS_CHARS = 2000;
const MAX_REPAIR_PREVIOUS_CHARS = 12000;

/**
 * Second condense pass used only when the default aggregate input does not fit
 * the model/request budget. It still includes every batch and every evidence
 * reference; it only reduces per-batch cardinality and text length.
 */
const COMPACT_AGGREGATE_LIMITS = Object.freeze({
  topics: 16,
  sentiment: 8,
  disputes: 8,
  highlights: 8,
  summaryChars: 1200,
  topicSummaryChars: 800,
  keyPoints: 5,
  keyPointChars: 180,
  messageRefs: 6
});

export class AnalysisPermissionError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = 'AnalysisPermissionError';
    this.code = code;
    this.details = details;
  }
}

function abortError() {
  return cancellationError();
}

/**
 * Errors the user can fix or retry later, or transient failures where the
 * provider may already have processed the request. These must not discard the
 * completed batches; the task becomes resumable instead of a dead failure.
 */
function needsUserAction(error) {
  const code = String(error?.code ?? '');
  if ([
    'PROVIDER_AUTH_FAILED',
    'PROVIDER_ENDPOINT_NOT_FOUND',
    'PROVIDER_CONFIG_INVALID',
    'PROVIDER_TIMEOUT',
    'PROVIDER_RATE_LIMITED',
    'PROVIDER_NETWORK_FAILED'
  ].includes(code)) return true;
  const status = Number(error?.status ?? 0);
  if (code === 'PROVIDER_HTTP_ERROR' && [400, 401, 402, 403, 404, 408, 422, 429, 500, 502, 503, 504].includes(status)) {
    return true;
  }
  return false;
}

/**
 * A batch-level validation failure is local to that batch. Later batches should
 * still run; provider/auth/cancel/database failures are different and still
 * stop new scheduling to avoid repeated paid calls or corrupt state.
 */
function isBatchValidationFailure(error) {
  return ['AI_IMPORT_INVALID', 'AUTO_SCHEMA_INVALID', 'AUTO_VIEWER_COVERAGE_INCOMPLETE'].includes(error?.code);
}

/**
 * Output truncation is a response-level fact, not a schema failure. It can be
 * recovered by making the next request smaller; repeating the identical large
 * request is explicitly forbidden.
 */
function isOutputTruncationError(error) {
  return error?.code === 'AUTO_OUTPUT_TRUNCATED'
    || (error?.kind === ERROR_KIND.INVALID_RESPONSE && error?.finishReason === 'length');
}

/** A 200 response with no assistant content at all (after the safe retry). */
function isEmptyProviderResponse(error) {
  return error?.code === 'PROVIDER_RESPONSE_EMPTY';
}

/**
 * These failures stay local to one viewer group; sibling batches may continue.
 * A run of them still stops scheduling after a small threshold so a broken
 * provider cannot cause an unbounded paid retry storm.
 */
function isMemoryOutputFailure(error) {
  return isOutputTruncationError(error) || isEmptyProviderResponse(error);
}

const MAX_CONSECUTIVE_MEMORY_OUTPUT_FAILURES = 3;

function emptyAttemptStats() {
  return {
    total: 0,
    succeeded: 0,
    failed: 0,
    canceled: 0,
    timedOut: 0,
    retried: 0,
    usageUnknown: 0,
    // Attempt-level token ledger. These are provider-reported tokens summed over
    // every attempt, including failures that carried usage. They make the retry
    // share and the input/output split auditable without storing prompt text.
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cachedInputTokens: 0,
    cacheWriteInputTokens: 0,
    // Tokens spent on attempts that were sent again (transport retry) or on a
    // second logical request for the same batch (schema repair / viewer
    // supplement). This is the numerator of the retry-overhead rate.
    retryTokens: 0,
    repairTokens: 0,
    repairAttempts: 0,
    // A provider HTTP success is not a usable analysis result. This counter
    // records successful responses whose output was truncated, degenerate or
    // rejected by JSON/Schema/coverage validation, so the console can explain
    // "20 API requests succeeded, but the task failed".
    outputRejected: 0
  };
}

function emptyRecoveryStats() {
  return {
    // Automatic requests made because one bounded provider output was unusable.
    autoRetries: 0,
    // `finish_reason=length` responses (with or without text).
    truncations: 0,
    // HTTP 200 responses with no assistant text after the safe retry.
    emptyResponses: 0,
    // Planned batch splits and the resulting child groups.
    splits: 0,
    subBatches: 0,
    // Single-viewer requests that raised the answer budget once.
    budgetBumps: 0
  };
}

/**
 * Batch indexes are 1-based. `Number(null)` is 0, which used to turn an
 * aggregate failure (no batch) into a fake "batch 0" in persisted errors and
 * recovery conditions. Normalize every source to null or a positive integer.
 */
function normalizeBatchIndex(value) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) return null;
  return number;
}

/**
 * Requests belong to exactly one child job. Session and memory jobs are
 * separate rows with separate usage; a task-level cumulative total must never
 * be written into both rows, otherwise both display a bill that includes the
 * other half.
 */
function jobIdForRequestKind(entry, kind) {
  const value = String(kind ?? '');
  if (value.startsWith('memory')) return entry?.memoryJobId ?? null;
  return entry?.sessionJobId ?? null;
}

function sumUsageValues(values) {
  const list = (values ?? []).filter((value) => value && typeof value === 'object');
  if (list.length === 0) return null;
  const total = {
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cachedInputTokens: 0,
    cacheWriteInputTokens: 0,
    providerReportedCost: 0,
    providerCostRequests: 0,
    requests: 0,
    attempts: 0,
    unknownUsageAttempts: 0,
    usageReported: true,
    cost: null
  };
  let costAmount = 0;
  let costCurrency = null;
  let costKnown = true;
  for (const usage of list) {
    total.inputTokens += Number(usage.inputTokens ?? 0);
    total.outputTokens += Number(usage.outputTokens ?? 0);
    total.reasoningTokens += Number(usage.reasoningTokens ?? 0);
    total.cachedInputTokens += Number(usage.cachedInputTokens ?? 0);
    total.cacheWriteInputTokens += Number(usage.cacheWriteInputTokens ?? 0);
    total.providerReportedCost += Number(usage.providerReportedCost ?? 0);
    total.providerCostRequests += Number(usage.providerCostRequests ?? 0);
    total.requests += Number(usage.requests ?? 0);
    total.attempts += Math.max(Number(usage.requests ?? 0), Number(usage.attempts ?? 0));
    total.unknownUsageAttempts += Number(usage.unknownUsageAttempts ?? 0);
    if (usage.usageReported === false) total.usageReported = false;
    const cost = usage.cost;
    if (!cost || !Number.isFinite(Number(cost.amount)) || !cost.currency) {
      // Unknown is not zero: if any child job has no reliable cost, the task
      // total is unknown rather than a misleading partial amount.
      costKnown = false;
      continue;
    }
    if (costCurrency && cost.currency !== costCurrency) {
      costKnown = false;
      continue;
    }
    costCurrency = cost.currency;
    costAmount += Number(cost.amount);
  }
  total.cost = costKnown && costCurrency
    ? {
      currency: costCurrency,
      amount: costAmount,
      inputTokens: total.inputTokens,
      outputTokens: total.outputTokens,
      cachedInputTokens: total.cachedInputTokens,
      basis: 'sum_of_jobs'
    }
    : null;
  if (total.providerCostRequests === 0) total.providerReportedCost = null;
  return total;
}

function capParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
  const out = {};
  for (const [key, value] of Object.entries(params).slice(0, 12)) {
    if (typeof value === 'string') out[key] = value.slice(0, 160);
    else if (typeof value === 'number' || typeof value === 'boolean' || value === null) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Field-level errors, capped and stripped of anything that is not diagnostic. */
function extractValidationErrors(error, {limit = 20} = {}) {
  const source = Array.isArray(error?.details?.errors)
    ? error.details.errors
    : (Array.isArray(error?.errors) ? error.errors : []);
  return source.slice(0, limit).map((item) => ({
    path: typeof item?.path === 'string' ? item.path.slice(0, 300) : '',
    code: typeof item?.code === 'string' ? item.code.slice(0, 80) : 'UNKNOWN',
    params: capParams(item?.params)
  }));
}

function describeValidationErrors(errors, {limit = 3} = {}) {
  return (errors ?? []).slice(0, limit)
    .map((item) => `${item.path || '(root)'}:${item.code}`)
    .join(', ');
}

/**
 * Move the JSON Schema back into the prompt after a provider rejects the
 * requested `response_format`.
 *
 * Structured-output providers normally receive the schema only through
 * `response_format` (the prompt carries a one-line pointer), so a rejected
 * format would leave the model without any schema. Appending it to the last user
 * turn restores the full contract without changing any other instruction.
 */
function withSchemaFallbackMessages(messages, answerSchema) {
  const contract = '\n\n## OUTPUT FORMAT FALLBACK\n'
    + 'The provider rejected the structured output parameter. Return exactly one JSON object that matches '
    + 'this JSON Schema. Do not add prose, Markdown or a code fence.\n'
    + JSON.stringify(answerSchema);
  const list = Array.isArray(messages) ? [...messages] : [];
  const last = list[list.length - 1];
  if (last?.role === 'user') {
    list[list.length - 1] = {...last, content: `${last.content}${contract}`};
  } else {
    list.push({role: 'user', content: contract.trimStart()});
  }
  return list;
}

export function providerFromConfig(config, {responseMode = null} = {}) {
  return {
    id: config.id,
    label: config.name || config.providerId,
    providerId: config.providerId,
    protocol: config.protocol,
    regionId: config.regionId,
    baseUrl: config.baseUrl,
    modelId: config.modelId,
    supportsStructuredOutputs: config.capabilities?.structuredOutputs === true && config.supportsStructuredOutputs !== false,
    timeoutMs: Math.max(10000, Math.min(600000, Number(config.timeoutMs) || DEFAULT_TIMEOUT_MS)),
    batchInputTokens: Number(config.batchInputTokens) > 0 ? Number(config.batchInputTokens) : null,
    responseMode: responseMode === 'non_streaming' ? 'non_streaming' : 'streaming',
    pricingStatus: config.pricingStatus,
    pricing: config.pricing,
    allowLocalNetwork: config.allowLocalNetwork === true,
    contextLength: config.contextLength ?? null,
    concurrency: Math.max(1, Math.min(MAX_CONCURRENCY, Number(config.concurrency) || 3)),
    configId: config.id
  };
}

/**
 * Viewer batch size is a model property, not a global constant. The token
 * planner reduces the batch further when excerpts or existing memory would not
 * fit the request budget; this cap is only the outer viewer bound.
 */
function memoryViewersPerBatch(provider) {
  const context = Number(provider.contextLength ?? 0);
  if (context >= 200000) return 20;
  if (context >= 100000) return 15;
  return 10;
}

function schedulerKey(provider) {
  if (provider.configId) return `config:${provider.configId}`;
  return `${provider.providerId}:${provider.regionId ?? 'default'}:${provider.modelId}`;
}

/**
 * Run a worker pool over independent batches with safe isolation.
 *
 * A failure stops *scheduling* new batches but does not abort requests that are
 * already running: those imports are valuable and may already have been paid
 * for. Only user cancel/pause/shutdown aborts in-flight work, through the
 * external signal. The first error is re-thrown after every worker settles.
 */
async function runPool(items, limit, worker, signal, {shouldStop = () => true} = {}) {
  let nextIndex = 0;
  let firstError = null;
  let stopped = false;
  const maxWorkers = Math.max(1, Math.min(Number(limit) || 1, items.length));
  const workers = Array.from({length: maxWorkers}, async () => {
    for (;;) {
      if (signal?.aborted) {
        if (!firstError) firstError = abortError();
        return;
      }
      if (stopped) return;
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      try {
        await worker(items[index], index, signal);
      } catch (error) {
        if (!firstError) {
          firstError = signal?.aborted ? abortError() : error;
          // A batch-level validation failure must not block later batches; a
          // provider/auth/cancel/database failure still stops new scheduling.
          stopped = shouldStop(error);
        }
      }
    }
  });
  await Promise.allSettled(workers);
  if (firstError) throw firstError;
}

export class AnalysisRunner {
  constructor({
    db,
    paths,
    configStore,
    logger = null,
    now = Date.now,
    fetchImpl = globalThis.fetch,
    maxRetries = 5,
    random = Math.random,
    idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
    // Shipped default viewer ceiling. `MEMORY_MAX_VIEWERS_PER_BATCH` (20) remains
    // the technical maximum and is still used by the controlled A/B harness, but
    // the real DeepSeek acceptance run showed a systematic quality regression at
    // 20: in two independent runs the 20-viewer ceiling produced only 73% and 51%
    // as many effective facts as the 10-viewer ceiling (coverage stayed 25/25).
    // RC0 therefore ships the conservative 10 until a prompt/quality fix is
    // verified against a real provider again. This is a constructor/script
    // option, never an HTTP or config setting.
    memoryViewerCapHard = 10
  }) {
    this.db = db;
    this.paths = paths;
    this.configStore = configStore;
    this.logger = logger;
    this.now = now;
    this.fetchImpl = fetchImpl;
    this.maxRetries = Math.max(0, Math.min(5, Number(maxRetries) || 0));
    this.random = random;
    this.idleTimeoutMs = Math.max(10000, Number(idleTimeoutMs) || DEFAULT_IDLE_TIMEOUT_MS);
    this.memoryViewerCapHard = Math.max(1, Math.min(
      MEMORY_MAX_VIEWERS_PER_BATCH,
      Number.isFinite(Number(memoryViewerCapHard)) && Number(memoryViewerCapHard) > 0
        ? Math.floor(Number(memoryViewerCapHard))
        : 10
    ));
    this.active = new Map();
    this.schedulers = new Map();
    this.memoryGates = new Map();
    // Base URL safety is checked once per origin per short TTL. Re-resolving DNS
    // for every batch would add seconds of local latency to large jobs while
    // providing no additional protection within one run.
    this.urlChecks = new Map();
    this.urlCheckTtlMs = 5 * 60 * 1000;
    const runtimeDir = paths.runtime ?? join(paths.root, 'runtime');
    this.state = new AnalysisState({runtimeDir, now, fileName: 'ai-v13.json'});
    this.state.recoverInterrupted();
  }

  services() {
    return {configured: this.configStore.list()};
  }

  /**
   * True while an in-process analysis is actively using this config. Editing or
   * deleting it now would change the credential/model underneath a running task.
   */
  isConfigInUse(configId) {
    if (!configId) return false;
    for (const active of this.active.values()) {
      if (active?.context?.provider?.configId === configId) return true;
    }
    return false;
  }

  #schedulerFor(provider) {
    const key = schedulerKey(provider);
    let scheduler = this.schedulers.get(key);
    if (!scheduler) {
      scheduler = new ProviderRequestScheduler({
        key,
        initialConcurrency: provider.concurrency ?? 3,
        maxConcurrency: provider.concurrency ?? 3,
        minConcurrency: 1,
        now: this.now,
        random: this.random
      });
      this.schedulers.set(key, scheduler);
    }
    return scheduler;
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
      throw Object.assign(new Error(error?.code ?? 'PROVIDER_URL_BLOCKED'), {
        code: error?.code ?? 'PROVIDER_URL_BLOCKED',
        detail: 'base-url-rejected'
      });
    }
  }

  #checkProvider({mode, configId, consent}) {
    if (consent !== true) throw new AnalysisPermissionError('CONSENT_REQUIRED');
    if (!configId) throw new AnalysisPermissionError('PROVIDER_CONFIG_REQUIRED');
    const config = this.configStore.get(configId);
    if (!config) throw new AnalysisPermissionError('PROVIDER_CONFIG_NOT_FOUND');
    if (!config.modelId) throw new AnalysisPermissionError('MODEL_REQUIRED');
    if (!config.capabilities?.session) {
      throw new AnalysisPermissionError('SESSION_CAPABILITY_REQUIRED');
    }
    // Long-term profiling depends on a verified technical capability, never on
    // price, a "paid/free" label, or a billing confirmation.
    if (mode !== ANALYSIS_MODE.SESSION && config.capabilities?.memory !== true) {
      throw new AnalysisPermissionError('MEMORY_CAPABILITY_REQUIRED');
    }
    const provider = providerFromConfig(config, {
      responseMode: this.state.getProviderMode(configId)
    });
    return {provider, config};
  }

  async start({
    sessionId,
    locale = 'en',
    mode = ANALYSIS_MODE.SESSION,
    configId = null,
    consent = false,
    rerun = false,
    unifiedSpeech = null
  } = {}) {
    if (this.active.has(sessionId)) throw new AnalysisPermissionError('ALREADY_RUNNING');
    // The console exposes the user-facing value `both`; the database and the
    // legacy jobs use `combined` for the same task. Accept both spellings here
    // so selecting "session + memory" can never silently degrade to session-only.
    if (mode === 'both') mode = ANALYSIS_MODE.COMBINED;
    if (![ANALYSIS_MODE.SESSION, ANALYSIS_MODE.MEMORY, ANALYSIS_MODE.COMBINED].includes(mode)) {
      throw new AnalysisPermissionError('INVALID_MODE');
    }
    const checked = this.#checkProvider({mode, configId, consent});
    const state = this.state.get(sessionId);
    if (state?.status === 'running') {
      throw new AnalysisPermissionError('ALREADY_RUNNING');
    }
    // Resume only when the same config, provider/region/model and mode are still
    // selected. Otherwise the old job would mix two models; start a new task
    // instead and keep the old reports untouched.
    const sameConfiguration = state
      && state.providerId === checked.provider.providerId
      && (state.regionId ?? checked.provider.regionId) === checked.provider.regionId
      && state.modelId === checked.provider.modelId;
    const resumable = !rerun && sameConfiguration
      && state.configId === configId
      && state.mode === mode
      && state.status !== 'complete'
      && (state.sessionJobId || state.memoryJobId);
    if (resumable) {
      this.state.set(sessionId, {
        status: 'running',
        stage: 'resuming',
        error: null,
        providerConfigId: configId,
        providerId: checked.provider.providerId,
        modelId: checked.provider.modelId,
        pricingStatus: checked.provider.pricingStatus,
        unifiedSpeech: unifiedSpeech ?? state.unifiedSpeech ?? null
      });
      return this.launch({sessionId, provider: checked.provider, mode, resume: true});
    }
    this.state.set(sessionId, {
      status: 'running',
      stage: 'preparing',
      mode,
      locale,
      configId,
      providerConfigId: configId,
      providerName: checked.provider.label,
      providerId: checked.provider.providerId,
      regionId: checked.provider.regionId,
      modelId: checked.provider.modelId,
      pricingStatus: checked.provider.pricingStatus,
      unifiedSpeech,
      sessionReportDone: false,
      memoryDone: mode === ANALYSIS_MODE.SESSION,
      memorySkipped: false,
      memorySkipReason: null,
      // A new task must not inherit the previous task's job ids. Keeping them
      // made a memory-only run appear to own an older, already complete session
      // report and changed a real failure into "partial".
      sessionJobId: null,
      memoryJobId: null,
      sessionBatchTotal: 0,
      sessionBatchesCompleted: 0,
      batchTotal: 0,
      batchIndex: 0,
      usage: null,
      error: null,
      batchesCompleted: 0,
      activeBatches: 0,
      batchDurationMsTotal: 0,
      batchSamples: 0,
      attemptStats: emptyAttemptStats(),
      currentRequest: null,
      lastRequest: null,
      startedAt: this.now()
    });
    return this.launch({sessionId, provider: checked.provider, mode, resume: false});
  }

  launch({sessionId, provider, mode, resume}) {
    const controller = new AbortController();
    const previous = this.state.get(sessionId);
    // Rehydrate per-job usage from the database after a restart. A resumed task
    // must keep adding new requests to the right child job instead of copying a
    // task-level total into both jobs.
    const usageByJob = {...(previous?.usageByJob ?? {})};
    for (const jobId of [previous?.sessionJobId, previous?.memoryJobId]) {
      if (!jobId || usageByJob[jobId]) continue;
      const job = getJob(this.db, jobId);
      if (job?.usage) usageByJob[jobId] = job.usage;
    }
    this.state.set(sessionId, {
      status: 'running',
      taskStartedAt: this.now(),
      taskPausedAt: null,
      currentRequest: null,
      usageByJob,
      usage: sumUsageValues(Object.values(usageByJob)),
      usageAttribution: 'per_job',
      attemptStats: resume
        ? (previous?.attemptStats ?? emptyAttemptStats())
        : emptyAttemptStats()
    });
    const context = {
      sessionId,
      provider,
      mode,
      controller,
      signal: controller.signal,
      paused: false,
      streamFallbackUsed: false
    };
    const promise = this.run(context, {resume})
      .catch((error) => this.fail(context, error))
      .then(() => {
        const entry = this.state.get(sessionId);
        if (!entry?.unifiedSpeech?.transcriptId || controller.signal.aborted ||
            !(entry.sessionReportDone || (mode === ANALYSIS_MODE.MEMORY && entry.status === 'complete'))) return;
        try {
          this.onSessionReady?.(sessionId, entry.unifiedSpeech, entry.locale);
          this.state.set(sessionId, {unifiedSpeech: null});
        } catch (error) {
          this.logger?.warn({event: 'ai.analysis.fusionStartFailed', sessionId, code: error.code ?? 'ANALYSIS_FAILED'});
        }
      })
      .finally(() => {
        this.active.delete(sessionId);
      });
    this.active.set(sessionId, {controller, promise, context});
    return this.getStatus(sessionId);
  }

  getStatus(sessionId) {
    const entry = this.state.get(sessionId);
    if (!entry) {
      return {
        sessionId,
        status: 'idle',
        stage: 'idle',
        running: false,
        canPause: false,
        canResume: false,
        canCancel: false
      };
    }
    const active = this.active.get(sessionId) ?? null;
    const sessionJob = entry.sessionJobId ? getJob(this.db, entry.sessionJobId) : null;
    const memoryJob = entry.memoryJobId ? getJob(this.db, entry.memoryJobId) : null;
    const sessionStatus = sessionJob ? computeJobStatus(this.db, sessionJob) : null;
    const memoryStatus = memoryJob ? computeJobStatus(this.db, memoryJob) : null;
    let status = entry.status;
    let stage = entry.stage;
    let error = entry.error ? {...entry.error} : null;
    if (error && error.batchIndex !== undefined) {
      // Legacy tasks persisted `batchIndex: 0` for aggregate failures because
      // `Number(null)` is 0. Batch indexes are 1-based; expose null, never 0.
      error.batchIndex = normalizeBatchIndex(error.batchIndex);
    }
    if (status === 'running' && !active) {
      status = 'interrupted';
      stage = 'interrupted';
      error = {code: 'ANALYSIS_INTERRUPTED', detail: null};
    }
    const sessionReportDone = Boolean(sessionStatus?.complete) || entry.sessionReportDone === true;
    const memoryCoverage = memoryStatus?.memoryCoverage ?? null;
    const memoryDone = entry.memorySkipped === true
      ? true
      : (!entry.memoryJobId
        ? entry.mode === ANALYSIS_MODE.SESSION
        : Boolean(memoryStatus?.complete));
    const scheduler = entry.configId && this.schedulers.get(`config:${entry.configId}`);
    const requestStats = scheduler ? scheduler.stats() : null;
    const sessionBatchTotal = Number(sessionStatus?.batchTotal ?? entry.sessionBatchTotal ?? 0);
    const sessionBatchesCompleted = Number(
      sessionStatus?.batchesImported ?? entry.sessionBatchesCompleted ?? 0
    );
    const memoryBatchTotal = entry.memoryJobId
      ? Number(memoryStatus?.batchTotal ?? entry.batchTotal ?? 0)
      : 0;
    const memoryBatchesCompleted = entry.memoryJobId
      ? Number(
        memoryStatus?.batchesCompleted
          ?? memoryStatus?.batchesImported
          ?? entry.batchesCompleted
          ?? (memoryDone ? memoryBatchTotal : 0)
      )
      : 0;
    const batchTotal = entry.memoryJobId ? memoryBatchTotal : sessionBatchTotal;
    const batchesCompleted = entry.memoryJobId ? memoryBatchesCompleted : sessionBatchesCompleted;
    const averageBatchMs = Number(entry.batchSamples ?? 0) > 0
      ? Number(entry.batchDurationMsTotal ?? 0) / Number(entry.batchSamples)
      : null;
    const remainingBatches = Math.max(0, batchTotal - batchesCompleted);
    const hasBasisForEta = Number(entry.batchSamples ?? 0) >= 3
      && averageBatchMs !== null
      && remainingBatches > 0
      && Boolean(requestStats);
    const estimatedRemainingMs = (status === 'running' && hasBasisForEta)
      ? Math.round((averageBatchMs * remainingBatches)
        / Math.max(1, requestStats.concurrency))
      : null;
    const currentRequest = (status === 'running' && active)
      ? (entry.currentRequest ?? null)
      : null;
    const attemptStats = entry.attemptStats ?? emptyAttemptStats();
    const taskElapsedMs = entry.taskStartedAt
      ? Math.max(0, (entry.taskPausedAt ?? entry.completedAt ?? this.now()) - entry.taskStartedAt)
      : null;
    const sessionAggregateRequired = Boolean(sessionJob && sessionJob.batchTotal > 1);
    const sessionAggregateDone = Boolean(sessionStatus?.aggregateImported);
    const waitingAggregate = sessionAggregateRequired
      && !sessionAggregateDone
      && sessionBatchesCompleted >= sessionBatchTotal
      && sessionBatchTotal > 0;
    const pendingSessionBatches = Math.max(0, sessionBatchTotal - sessionBatchesCompleted);
    const pendingMemoryBatches = Math.max(0, memoryBatchTotal - memoryBatchesCompleted);
    const recovery = buildRecovery({
      status,
      errorCode: error?.code ?? null,
      sessionJobId: entry.sessionJobId ?? null,
      memoryJobId: entry.memoryJobId ?? null,
      sessionStatus,
      memoryStatus
    });
    const aggregateSummary = entry.sessionJobId
      ? aggregateNodeSummary(this.db, entry.sessionJobId)
      : null;
    // Old tasks did not persist the rejection counter. A truncation/schema
    // failure still proves at least one successful response was unusable, so
    // report a conservative 1 instead of zero for backward compatibility.
    const rejectionCodes = new Set([
      'AUTO_OUTPUT_TRUNCATED',
      'AUTO_OUTPUT_DEGENERATED',
      'AUTO_SCHEMA_INVALID',
      'AUTO_INVALID_JSON',
      'AI_IMPORT_INVALID',
      'AUTO_VIEWER_COVERAGE_INCOMPLETE',
      'AGGREGATE_COVERAGE_INCOMPLETE'
    ]);
    const outputRejected = Math.max(
      Number(attemptStats.outputRejected ?? 0),
      rejectionCodes.has(error?.code) && status !== 'complete' ? 1 : 0
    );
    if (error) {
      // The recovery object is the current source of truth. Older persisted
      // errors only had a generic "resume"; normalize them on read without
      // rewriting historical rows.
      error.recoveryKind = recovery?.kind ?? error.recoveryKind ?? null;
      error.recoverable = recovery ? recovery.canResume : error.recoverable;
      error.suggestedAction = recovery?.action ?? error.suggestedAction ?? null;
      if (!error.finishReason && error.detail === 'finish-reason-length') {
        error.finishReason = 'length';
      }
    }
    const savedResults = sessionBatchesCompleted
      + (sessionAggregateDone ? 1 : 0)
      + memoryBatchesCompleted;
    const analysisOutcome = status === 'complete'
      ? 'complete'
      : (status === 'running' ? 'running' : (recovery ? 'incomplete' : (status === 'canceled' ? 'canceled' : 'failed')));
    return {
      sessionId,
      status,
      stage,
      running: status === 'running',
      canPause: status === 'running' && Boolean(active),
      canResume: status !== 'complete'
        && Boolean(sessionJob || memoryJob)
        && (recovery ? recovery.canResume : true),
      canCancel: status === 'running' && Boolean(active),
      mode: entry.mode ?? ANALYSIS_MODE.SESSION,
      locale: entry.locale ?? null,
      configId: entry.configId ?? null,
      providerName: entry.providerName ?? null,
      providerId: entry.providerId ?? null,
      regionId: entry.regionId ?? null,
      modelId: entry.modelId ?? null,
      pricingStatus: entry.pricingStatus ?? null,
      batchIndex: batchesCompleted,
      batchTotal,
      batchesCompleted,
      activeBatches: Number(entry.activeBatches ?? 0),
      sessionBatchIndex: sessionBatchesCompleted,
      sessionBatchTotal,
      sessionBatchesCompleted,
      sessionAggregateRequired,
      sessionAggregateDone,
      waitingAggregate,
      aggregate: {
        mode: aggregateSummary?.mode ?? entry.aggregateMode ?? null,
        level: entry.aggregateLevel ?? aggregateSummary?.levels ?? null,
        levelCount: entry.aggregateLevelCount ?? aggregateSummary?.levels ?? null,
        levels: aggregateSummary?.levels ?? entry.aggregateLevelCount ?? 0,
        nodeTotal: Math.max(
          Number(aggregateSummary?.nodeTotal ?? 0),
          Number(entry.aggregateNodeTotal ?? 0)
        ),
        nodesComplete: Math.max(
          Number(aggregateSummary?.nodesComplete ?? 0),
          Number(entry.aggregateNodesComplete ?? 0)
        ),
        nodesFailed: Math.max(
          Number(aggregateSummary?.nodesFailed ?? 0),
          Number(entry.aggregateNodesFailed ?? 0)
        ),
        requests: Number(aggregateSummary?.requests ?? 0),
        inputTokens: Number(aggregateSummary?.inputTokens ?? 0),
        outputTokens: Number(aggregateSummary?.outputTokens ?? 0),
        fallback: aggregateSummary?.fallback ?? entry.aggregateFallback ?? null,
        coverage: aggregateSummary?.coverage ?? null,
        finalSaved: aggregateSummary?.finalSaved === true || sessionAggregateDone
      },
      pendingSessionBatches,
      pendingMemoryBatches,
      analysisOutcome,
      recovery,
      savedResults,
      memoryBatchIndex: memoryBatchesCompleted,
      memoryBatchTotal,
      memoryBatchesCompleted,
      averageBatchMs: averageBatchMs === null ? null : Math.round(averageBatchMs),
      estimatedRemainingMs,
      startedAt: entry.startedAt ?? null,
      sessionReportDone,
      speechPreparation: entry.unifiedSpeech && ['complete', 'partial'].includes(entry.status) &&
        (sessionReportDone || (entry.mode === ANALYSIS_MODE.MEMORY && entry.status === 'complete'))
        ? {...entry.unifiedSpeech, locale: entry.locale} : null,
      memoryDone,
      memorySkipped: entry.memorySkipped === true,
      memorySkipReason: entry.memorySkipReason ?? null,
      memoryCoverage,
      memoryViewersTotal: Number(memoryCoverage?.total ?? 0),
      memoryViewersProcessed: Number(memoryCoverage?.covered ?? 0),
      sessionJobId: entry.sessionJobId ?? null,
      memoryJobId: entry.memoryJobId ?? null,
      sessionJob: sessionStatus,
      memoryJob: memoryStatus,
      usage: entry.usage ?? null,
      usageByJob: {
        session: entry.sessionJobId ? (entry.usageByJob?.[entry.sessionJobId] ?? sessionJob?.usage ?? null) : null,
        memory: entry.memoryJobId ? (entry.usageByJob?.[entry.memoryJobId] ?? memoryJob?.usage ?? null) : null
      },
      usageAttribution: entry.usageAttribution ?? 'per_job',
      // "Known" means at least one response actually carried a usage block.
      // A job whose only requests were rejected without usage still has an
      // attempt record, but its token count is unknown, never zero.
      usageKnown: Number(entry.usage?.requests ?? 0) > 0,
      usageUnknownAttempts: Number(attemptStats.usageUnknown ?? 0),
      estimatedCost: entry.estimatedCost ?? null,
      // Token-efficiency summary. Provider-reported usage and the derived
      // per-100 numbers are kept separate so the console never presents an
      // estimate as a bill.
      efficiency: this.#efficiencyStatus({
        entry,
        usage: entry.usage ?? null,
        attemptStats,
        memoryCoverage
      }),
      requestStats,
      attemptStats,
      recoveryStats: {...emptyRecoveryStats(), ...(entry.recoveryStats ?? {})},
      outputStats: {
        // HTTP/provider responses that returned successfully. This is an API
        // statistic, not a claim that the model produced a valid report.
        responses: Number(attemptStats.succeeded ?? 0),
        rejected: outputRejected,
        lastCode: (() => {
          const rejection = entry.lastOutputRejection;
          // A rejection belongs to the job that produced it. Older tasks did
          // not persist a job id; never show that stale value as if it came
          // from the current memory stage.
          const activeJobId = error?.jobId ?? entry.memoryJobId ?? entry.sessionJobId ?? null;
          return rejection?.jobId && rejection.jobId === activeJobId
            ? rejection.code
            : (error?.code ?? null);
        })(),
        lastFinishReason: (() => {
          const rejection = entry.lastOutputRejection;
          const activeJobId = error?.jobId ?? entry.memoryJobId ?? entry.sessionJobId ?? null;
          if (error?.finishReason) return error.finishReason;
          if (rejection?.jobId && rejection.jobId === activeJobId) return rejection.finishReason ?? null;
          return null;
        })(),
        truncations: Number(entry.recoveryStats?.truncations ?? 0),
        emptyResponses: Number(entry.recoveryStats?.emptyResponses ?? 0),
        autoRetries: Number(entry.recoveryStats?.autoRetries ?? 0),
        splits: Number(entry.recoveryStats?.splits ?? 0)
      },
      outputTruncated: Boolean(error?.outputTruncated || error?.finishReason === 'length'),
      providerEmpty: error?.code === 'PROVIDER_RESPONSE_EMPTY',
      currentSplitPath: entry.currentSplitPath ?? null,
      memorySplitBatches: Number(memoryStatus?.splitBatches ?? 0),
      memorySplitViewers: Number(memoryStatus?.splitViewers ?? 0),
      lastOutputRejection: entry.lastOutputRejection ?? null,
      currentRequest,
      lastRequest: entry.lastRequest ?? null,
      batchErrors: memoryStatus?.batchErrors ?? sessionStatus?.batchErrors ?? [],
      requestMode: currentRequest?.mode ?? entry.lastRequest?.mode ?? entry.responseMode ?? null,
      retrying: currentRequest?.retrying === true,
      outputReceived: currentRequest?.receivedOutput === true,
      taskStartedAt: entry.taskStartedAt ?? null,
      taskElapsedMs,
      taskPausedAt: entry.taskPausedAt ?? null,
      needsUserAction: status === 'needs_action',
      resumeReason: status === 'needs_action' ? (entry.error?.code ?? null) : null,
      saved: {
        sessionReport: sessionReportDone,
        sessionBatches: sessionBatchesCompleted,
        memoryBatches: memoryBatchesCompleted,
        // A session-only task must not claim that long-term profiles were
        // saved; only a real memory job can do that. A skipped memory half is
        // reported separately, never as "saved".
        memory: entry.memoryJobId ? memoryDone : false
      },
      lastProvider: entry.lastProvider ?? null,
      lastModel: entry.lastModel ?? null,
      updatedAt: entry.updatedAt ?? null,
      error
    };
  }

  /**
   * Attribute one provider request to the child job that owns it.
   *
   * This is the single write path for `ai_jobs.usage_json`. It is called for
   * every attempt, including attempts whose provider omitted the usage block:
   * those increment `attempts`/`unknownUsageAttempts` while leaving token counts
   * unknown, so the stored usage can never under-report how many calls were made
   * and can never present an unknown request as a free one.
   */
  #attributeRequestUsage({
    context,
    kind,
    usage,
    provider,
    lastProvider = null,
    lastModel = null,
    lastRoutedProvider = null,
    responseMode = null
  }) {
    const entry = this.state.get(context.sessionId);
    const targetJobId = jobIdForRequestKind(entry, kind);
    const usageByJob = {...(entry?.usageByJob ?? {})};
    let jobUsage = null;
    if (targetJobId) {
      jobUsage = usage
        ? addUsage(usageByJob[targetJobId], usage, provider?.pricing ?? null)
        : countRequestWithoutUsage(usageByJob[targetJobId]);
      usageByJob[targetJobId] = jobUsage;
    }
    const totalUsage = sumUsageValues(Object.values(usageByJob)) ?? (entry?.usage ?? null);
    this.state.set(context.sessionId, {
      usage: totalUsage,
      usageByJob,
      usageAttribution: 'per_job',
      ...(lastProvider ? {lastProvider} : {}),
      ...(lastModel ? {lastModel} : {}),
      lastRoutedProvider,
      ...(responseMode ? {responseMode} : {})
    });
    if (targetJobId && jobUsage) {
      setJobUsage(this.db, targetJobId, jobUsage, {now: this.now()});
    }
    return jobUsage;
  }

  /**
   * Token-efficiency numbers for the console.
   *
   * Rules that must not be broken here:
   *   - a number the provider did not report stays `null`, never 0;
   *   - `tokenSource` distinguishes real usage from partial/unknown usage;
   *   - per-100-viewer / per-100-fact / cost values are derived arithmetic over
   *     reported usage, never a provider bill, so `estimated` is always true;
   *   - when no price is stored, `cost` is null and the console must say
   *     "unknown" instead of showing a made-up amount.
   */
  #efficiencyStatus({entry, usage, attemptStats, memoryCoverage}) {
    const reportedAttempts = Number(usage?.attempts ?? usage?.requests ?? 0);
    const attempts = Math.max(Number(attemptStats.total ?? 0), reportedAttempts);
    const unknownUsageAttempts = Math.max(
      Number(attemptStats.usageUnknown ?? 0),
      Number(usage?.unknownUsageAttempts ?? 0)
    );
    const tokenSource = attempts === 0
      ? 'none'
      : (unknownUsageAttempts > 0
        ? (unknownUsageAttempts >= attempts ? 'unknown' : 'partial')
        : 'provider-reported');
    const hasUsage = Boolean(usage);
    const inputTokens = hasUsage ? Number(usage.inputTokens ?? 0) : null;
    const outputTokens = hasUsage ? Number(usage.outputTokens ?? 0) : null;
    const reasoningTokens = hasUsage ? Number(usage.reasoningTokens ?? 0) : null;
    const cachedInputTokens = hasUsage ? Number(usage.cachedInputTokens ?? 0) : null;
    const totalTokens = hasUsage ? inputTokens + outputTokens : null;
    const retryTokens = Math.max(0, Number(attemptStats.retryTokens ?? 0))
      + Math.max(0, Number(attemptStats.repairTokens ?? 0));
    const retryShare = totalTokens && totalTokens > 0
      ? Math.min(1, retryTokens / totalTokens)
      : null;
    const viewersCovered = Number(memoryCoverage?.covered ?? 0);
    const viewersTotal = Number(memoryCoverage?.total ?? 0);
    const factQuality = this.#countJobFactQuality(entry.memoryJobId);
    const factsSaved = factQuality.total;
    const cost = usage?.cost && Number.isFinite(Number(usage.cost.amount)) ? usage.cost : null;
    const per100 = (value, base) => (base > 0 ? Math.round((value / base) * 100) : null);
    return {
      tokenSource,
      estimated: true,
      attempts,
      requestsWithUsage: Number(usage?.requests ?? 0),
      unknownUsageAttempts,
      inputTokens,
      outputTokens,
      reasoningTokens,
      cachedInputTokens,
      cacheWriteInputTokens: hasUsage ? Number(usage.cacheWriteInputTokens ?? 0) : null,
      totalTokens,
      // Sum of the per-attempt ledger persisted in runtime state. It can differ
      // from `usage` when a request reported usage but was not attributed to a
      // job; exposing both makes that visible instead of silently picking one.
      attemptLedgerTokens: Number(attemptStats.inputTokens ?? 0) + Number(attemptStats.outputTokens ?? 0),
      retryTokens,
      retryShare,
      repairAttempts: Number(attemptStats.repairAttempts ?? 0),
      viewersCovered,
      viewersTotal,
      factsSaved,
      // Distinguish evidence-backed facts from cautious review rows. Raw row
      // count alone is not a quality metric (see docs/archive/MEMORY_QUALITY.md).
      factQuality,
      tokensPer100Viewers: totalTokens === null ? null : per100(totalTokens, viewersCovered),
      tokensPer100Facts: totalTokens === null ? null : per100(totalTokens, factsSaved),
      cost,
      costKnown: Boolean(cost),
      // The provider's own charge, when it reports one (OpenRouter). Kept apart
      // from `cost` (tokens x user price) so an estimate is never presented as a
      // bill and a bill is never hidden behind an estimate.
      providerReportedCost: Number(usage?.providerCostRequests ?? 0) > 0
        ? Number(usage.providerReportedCost ?? 0)
        : null,
      providerCostRequests: Number(usage?.providerCostRequests ?? 0),
      costPer100Viewers: cost && viewersCovered > 0
        ? Number(((cost.amount / viewersCovered) * 100).toFixed(6))
        : null,
      costCurrency: cost?.currency ?? null,
      cachePriced: usage?.cost?.cachePriced === true
    };
  }

  #countJobFactQuality(memoryJobId) {
    return countFactQuality(this.db, memoryJobId);
  }

  #setRunning(sessionId, patch) {
    const previous = this.state.get(sessionId);
    const current = previous?.currentRequest ?? null;
    return this.state.set(sessionId, {
      status: 'running',
      stage: patch.stage ?? previous?.stage ?? 'running',
      ...patch,
      currentRequest: Object.prototype.hasOwnProperty.call(patch, 'currentRequest')
        ? patch.currentRequest
        : current
    });
  }

  #beginRequest(context, {
    kind,
    batchIndex = null,
    attempt = 1,
    maxAttempts = 1,
    mode = null,
    timeoutMs = null,
    idleTimeoutMs = null,
    stage = null,
    model = null,
    maxTokens = null,
    maxCompletionTokens = null,
    estimatedInputTokens = null
  }) {
    const currentRequest = {
      kind,
      batchIndex,
      attempt,
      maxAttempts,
      mode,
      streaming: mode === 'streaming',
      model,
      maxTokens,
      maxCompletionTokens,
      estimatedInputTokens,
      requestBytes: null,
      startedAt: this.now(),
      timeoutMs,
      idleTimeoutMs,
      receivedHeaders: false,
      receivedOutput: false,
      retrying: false,
      nextRetryAt: null
    };
    this.#setRunning(context.sessionId, {
      ...(stage ? {stage} : {}),
      currentRequest
    });
    return currentRequest;
  }

  #clearCurrentRequest(context) {
    this.#setRunning(context.sessionId, {currentRequest: null});
  }

  #markRetrying(context, {error, attempt, maxAttempts, nextRetryAt, stage}) {
    const previous = this.state.get(context.sessionId)?.currentRequest;
    this.#setRunning(context.sessionId, {
      ...(stage ? {stage} : {}),
      currentRequest: {
        ...(previous ?? {}),
        attempt,
        maxAttempts,
        retrying: true,
        nextRetryAt,
        lastErrorCode: error?.code ?? null,
        lastErrorKind: error?.kind ?? null
      }
    });
  }

  #recordAttempt(context, record) {
    const entry = this.state.get(context.sessionId);
    const stats = {...emptyAttemptStats(), ...(entry?.attemptStats ?? {})};
    stats.total += 1;
    if (record.outcome === 'succeeded') stats.succeeded += 1;
    else if (record.outcome === 'canceled') stats.canceled += 1;
    else if (record.outcome === 'timeout') stats.timedOut += 1;
    else stats.failed += 1;
    if (record.retry) stats.retried += 1;
    if (record.outcome !== 'succeeded' && record.usageKnown !== true) stats.usageUnknown += 1;
    // Provider-reported tokens per attempt. Unknown usage contributes nothing to
    // the token sums (never zero-filled) but is counted separately above.
    const attemptInput = Number(record.inputTokens);
    const attemptOutput = Number(record.outputTokens);
    const attemptTokens = (Number.isFinite(attemptInput) ? Math.max(0, attemptInput) : 0)
      + (Number.isFinite(attemptOutput) ? Math.max(0, attemptOutput) : 0);
    stats.inputTokens += Number.isFinite(attemptInput) ? Math.max(0, attemptInput) : 0;
    stats.outputTokens += Number.isFinite(attemptOutput) ? Math.max(0, attemptOutput) : 0;
    stats.reasoningTokens += Math.max(0, Number(record.reasoningTokens) || 0);
    stats.cachedInputTokens += Math.max(0, Number(record.cachedInputTokens) || 0);
    stats.cacheWriteInputTokens += Math.max(0, Number(record.cacheWriteInputTokens) || 0);
    const isRepair = String(record.kind ?? '').includes('repair')
      || String(record.kind ?? '').includes('supplement');
    if (isRepair) {
      stats.repairTokens += attemptTokens;
      stats.repairAttempts += 1;
    } else if (record.retry) {
      // A transport retry re-sends work that already consumed tokens.
      stats.retryTokens += attemptTokens;
    }
    const lastRequest = {
      kind: record.kind ?? null,
      batchIndex: record.batchIndex ?? null,
      attempt: record.attempt,
      maxAttempts: record.maxAttempts,
      mode: record.mode ?? null,
      outcome: record.outcome,
      errorCode: record.errorCode ?? null,
      errorKind: record.errorKind ?? null,
      httpStatus: record.httpStatus ?? null,
      elapsedMs: record.elapsedMs ?? null,
      receivedHeaders: record.receivedHeaders === true,
      receivedOutput: record.receivedOutput === true,
      timeToFirstByteMs: record.timeToFirstByteMs ?? null,
      usageKnown: record.usageKnown === true,
      usageSource: record.usageSource ?? (record.usageKnown === true ? 'provider-reported' : 'unknown'),
      inputTokens: record.inputTokens ?? null,
      outputTokens: record.outputTokens ?? null,
      cachedInputTokens: record.cachedInputTokens ?? null,
      cacheWriteInputTokens: record.cacheWriteInputTokens ?? null,
      model: record.model ?? null,
      maxTokens: record.maxTokens ?? null,
      maxCompletionTokens: record.maxCompletionTokens ?? null,
      estimatedInputTokens: record.estimatedInputTokens ?? null,
      requestBytes: record.requestBytes ?? null,
      reasoningChars: record.reasoningChars ?? 0,
      reasoningTokens: record.reasoningTokens ?? null,
      finishReason: record.finishReason ?? null,
      at: this.now()
    };
    this.state.set(context.sessionId, {
      attemptStats: stats,
      lastRequest,
      currentRequest: record.retry ? entry?.currentRequest ?? null : null
    });
    this.logger?.info?.({
      event: 'ai.request.attempt',
      sessionId: context.sessionId,
      kind: record.kind,
      batchIndex: record.batchIndex,
      attempt: record.attempt,
      maxAttempts: record.maxAttempts,
      mode: record.mode,
      outcome: record.outcome,
      errorCode: record.errorCode ?? null,
      errorKind: record.errorKind ?? null,
      httpStatus: record.httpStatus ?? null,
      elapsedMs: record.elapsedMs ?? null,
      timeoutMs: record.timeoutMs ?? null,
      receivedHeaders: record.receivedHeaders === true,
      receivedOutput: record.receivedOutput === true,
      retry: record.retry === true,
      usageKnown: record.usageKnown === true,
      usageSource: record.usageSource ?? null,
      inputTokens: record.inputTokens ?? null,
      outputTokens: record.outputTokens ?? null,
      cachedInputTokens: record.cachedInputTokens ?? null,
      cacheWriteInputTokens: record.cacheWriteInputTokens ?? null,
      timeToFirstByteMs: record.timeToFirstByteMs ?? null,
      timeToFirstTokenMs: record.timeToFirstTokenMs ?? null,
      model: record.model ?? null,
      maxTokens: record.maxTokens ?? null,
      maxCompletionTokens: record.maxCompletionTokens ?? null,
      estimatedInputTokens: record.estimatedInputTokens ?? null,
      requestBytes: record.requestBytes ?? null,
      reasoningChars: record.reasoningChars ?? 0,
      reasoningTokens: record.reasoningTokens ?? null,
      finishReason: record.finishReason ?? null
    });
  }

  /**
   * Record a provider response that arrived successfully but was not usable.
   * This never decrements `succeeded` and never pretends the HTTP call failed;
   * it makes the distinction visible in the status object.
   */
  #recordOutputRejected(context, {code, kind, batchIndex = null, stage = null, finishReason = null}) {
    const entry = this.state.get(context.sessionId);
    const stats = {...emptyAttemptStats(), ...(entry?.attemptStats ?? {})};
    stats.outputRejected = Number(stats.outputRejected ?? 0) + 1;
    // Scope the rejection to the child job that produced it. Without this, a
    // truncation from the session aggregate leaked into the memory stage and
    // the console displayed "model finish reason: length" for a memory batch
    // that had not returned that reason at all.
    const jobId = jobIdForRequestKind(entry, kind);
    this.state.set(context.sessionId, {
      attemptStats: stats,
      lastOutputRejection: {
        code: code ?? 'OUTPUT_REJECTED',
        kind: kind ?? null,
        jobId: jobId ?? null,
        batchIndex: normalizeBatchIndex(batchIndex),
        stage: stage ?? null,
        finishReason: finishReason ?? null,
        at: this.now()
      }
    });
    this.logger?.warn?.({
      event: 'ai.analysis.output.rejected',
      sessionId: context.sessionId,
      kind,
      jobId: jobId ?? null,
      batchIndex: normalizeBatchIndex(batchIndex),
      stage,
      code: code ?? 'OUTPUT_REJECTED',
      finishReason: finishReason ?? null
    });
  }

  /**
   * Record one bounded output-recovery action (safe retry, budget bump or
   * batch split). This is deliberately separate from transport retries so the
   * console can say "the model answer was truncated and the batch was split"
   * instead of showing "0 automatic retries".
   */
  #recordOutputRecovery(context, {batchIndex = null, stage = null, action, reason, viewerCount = null, childCount = null, splitPath = null}) {
    const entry = this.state.get(context.sessionId);
    const stats = {...emptyRecoveryStats(), ...(entry?.recoveryStats ?? {})};
    if (action === 'split') {
      stats.splits += 1;
      stats.subBatches += Math.max(0, Number(childCount) || 0);
      stats.autoRetries += Math.max(1, Number(childCount) || 2);
    } else if (action === 'budget-bump' || action === 'retry') {
      stats.autoRetries += 1;
    }
    if (action === 'budget-bump') stats.budgetBumps += 1;
    if (action === 'detected') {
      if (reason === 'length') stats.truncations += 1;
      if (reason === 'empty') stats.emptyResponses += 1;
    }
    this.state.set(context.sessionId, {recoveryStats: stats});
    this.logger?.warn?.({
      event: 'ai.analysis.memory.output_recovery',
      sessionId: context.sessionId,
      batchIndex: normalizeBatchIndex(batchIndex),
      stage,
      action,
      reason,
      viewerCount,
      childCount,
      splitPath
    });
  }

  /**
   * Attach the batch identity to an error and persist a per-batch failure.
   *
   * The job-level `last_error_json` keeps one entry per batch, so a sibling
   * batch that succeeds later clears only its own entry. This is what keeps
   * "batch 2 failed, batches 1/3/4 succeeded" diagnosable after concurrency and
   * after a restart.
   */
  #recordBatchFailure(job, batch, stage, error, sessionId = null) {
    if (error && typeof error === 'object') {
      if (error.jobId === undefined || error.jobId === null) error.jobId = job?.id ?? null;
      if (error.batchIndex === undefined || error.batchIndex === null) {
        error.batchIndex = batch?.batchIndex ?? null;
      }
      if (error.batchId === undefined || error.batchId === null) error.batchId = batch?.batchId ?? null;
      if (!error.stage) error.stage = stage ?? null;
    }
    if (!job?.id) return error;
    try {
      recordJobFailure(this.db, job.id, {
        code: error?.code ?? 'ANALYSIS_FAILED',
        errors: extractValidationErrors(error),
        viewerErrors: error?.viewerErrors ?? null,
        batchIndex: error?.batchIndex ?? null,
        batchId: error?.batchId ?? null,
        stage: error?.stage ?? stage ?? null,
        finishReason: error?.finishReason ?? null,
        outputTruncated: Boolean(error?.outputTruncated || error?.finishReason === 'length'),
        splitPath: error?.splitPath ?? null,
        now: this.now()
      });
    } catch (dbError) {
      this.logger?.warn?.({
        event: 'ai.analysis.batch_failure.persist_failed',
        sessionId,
        jobId: job.id,
        batchIndex: batch?.batchIndex ?? null,
        code: dbError?.code ?? 'UNKNOWN'
      });
    }
    return error;
  }

  async run(context, {resume}) {
    const {sessionId, provider, mode, signal} = context;
    try {
      if (signal.aborted) throw abortError();
      if (mode === ANALYSIS_MODE.SESSION || mode === ANALYSIS_MODE.COMBINED) {
        await this.runSession(context);
      }
      if (mode === ANALYSIS_MODE.MEMORY || mode === ANALYSIS_MODE.COMBINED) {
        try {
          await this.runMemory(context);
        } catch (error) {
          if (mode === ANALYSIS_MODE.COMBINED && this.#isSkippableMemoryError(error)) {
            this.state.set(sessionId, {
              stage: 'memory_skipped',
              memorySkipped: true,
              memorySkipReason: error.code,
              memoryDone: true,
              error: null
            });
            this.logger?.info?.({
              event: 'ai.analysis.memory.skipped',
              sessionId,
              reason: error.code
            });
          } else {
            throw error;
          }
        }
      }
      const entry = this.state.get(sessionId);
      this.state.set(sessionId, {
        status: 'complete',
        stage: 'complete',
        error: null,
        recovery: null,
        completedAt: this.now(),
        currentRequest: null,
        sessionReportDone: entry?.sessionReportDone === true,
        memoryDone: entry?.memorySkipped === true
          ? true
          : (entry?.memoryJobId ? true : entry?.mode === ANALYSIS_MODE.SESSION)
      });
      this.logger?.info?.({
        event: 'ai.analysis.complete',
        sessionId,
        mode,
        provider: provider.providerId,
        model: provider.modelId
      });
    } catch (error) {
      if (context.paused) {
        this.state.set(sessionId, {
          status: 'paused',
          stage: 'paused',
          error: {code: 'ANALYSIS_PAUSED', detail: null},
          taskPausedAt: this.now(),
          currentRequest: null
        });
        return;
      }
      if (signal.aborted || isCanceledError(error) || error?.code === 'ANALYSIS_CANCELED') {
        this.state.set(sessionId, {
          status: 'canceled',
          stage: 'canceled',
          error: null,
          completedAt: this.now(),
          currentRequest: null
        });
        return;
      }
      this.fail(context, error);
    }
  }

  fail(context, error) {
    const code = error?.code ?? 'ANALYSIS_FAILED';
    const entry = this.state.get(context.sessionId);
    const fieldErrors = extractValidationErrors(error);
    const detail = error?.detail
      ?? (fieldErrors.length > 0 ? describeValidationErrors(fieldErrors, {limit: 5}) : null)
      ?? (error instanceof AnalysisPermissionError ? JSON.stringify(error.details) : null)
      ?? String(error?.message ?? '').slice(0, 300);
    const sessionJob = entry?.sessionJobId ? getJob(this.db, entry.sessionJobId) : null;
    const sessionStatus = sessionJob ? computeJobStatus(this.db, sessionJob) : null;
    const memoryJob = entry?.memoryJobId ? getJob(this.db, entry.memoryJobId) : null;
    const memoryStatus = memoryJob ? computeJobStatus(this.db, memoryJob) : null;
    const sessionDone = entry?.sessionReportDone === true || Boolean(sessionStatus?.complete);
    const memoryCoverage = memoryStatus?.memoryCoverage ?? null;
    const memoryPartial = Boolean(memoryCoverage && Number(memoryCoverage.covered ?? 0) > 0
      && memoryCoverage.complete !== true);
    const actionRequired = needsUserAction(error);
    const uncertainBilling = code === 'PROVIDER_TIMEOUT'
      && (error?.receivedHeaders === true || error?.receivedOutput === true);
    const detailWithUncertainty = uncertainBilling
      ? `${detail ?? 'request-timeout'}; the provider may have processed this request, so resume retries only the unfinished batch`
      : detail;
    const jobId = error?.jobId ?? entry?.memoryJobId ?? entry?.sessionJobId ?? null;
    const batchIndex = normalizeBatchIndex(error?.batchIndex);
    const batchId = error?.batchId ?? null;
    const stage = error?.stage ?? entry?.stage ?? null;
    const finalStatus = actionRequired ? 'needs_action' : ((sessionDone || memoryPartial) ? 'partial' : 'failed');
    // The same source of truth as GET /api/ai/analyze/status: only the missing
    // unit is offered, never a re-run of saved batches.
    const recovery = buildRecovery({
      status: finalStatus,
      errorCode: code,
      sessionJobId: entry?.sessionJobId ?? null,
      memoryJobId: entry?.memoryJobId ?? null,
      sessionStatus,
      memoryStatus
    });
    const recoverable = recovery
      ? recovery.canResume
      : ((actionRequired || Boolean(entry?.sessionJobId || entry?.memoryJobId)));
    this.state.set(context.sessionId, {
      // A successful session report makes a later memory failure "partial"; a
      // memory-only task that fails stays "failed" even though its already
      // imported batches are preserved and resumable (see `saved`).
      status: finalStatus,
      stage: actionRequired ? 'needs_action' : 'failed',
      recovery,
      error: {
        code,
        detail: detailWithUncertainty,
        stage,
        jobId,
        batchId,
        batchIndex,
        // Exact field-level diagnostics stay attached to the task status so the
        // console can show why an answer was rejected. The model's raw answer
        // and chat text are never included.
        errors: fieldErrors,
        recoverable,
        recoveryKind: recovery?.kind ?? null,
        suggestedAction: recovery?.action
          ?? (actionRequired ? 'check-provider' : (recoverable ? 'resume' : 'check-provider')),
        kind: error?.kind ?? null,
        finishReason: error?.finishReason ?? null,
        outputTruncated: Boolean(error?.outputTruncated || error?.finishReason === 'length'),
        providerEmpty: code === 'PROVIDER_RESPONSE_EMPTY',
        splitPath: error?.splitPath ?? null,
        viewerCount: Number.isFinite(Number(error?.viewerCount)) ? Number(error.viewerCount) : null,
        httpStatus: error?.status ?? null,
        retryAfterMs: error?.retryAfterMs ?? null,
        receivedHeaders: error?.receivedHeaders === true,
        receivedOutput: error?.receivedOutput === true,
        // `Number(null)` is 0; a failure that never measured elapsed time must
        // not display "0 ms" as if the request failed instantly.
        elapsedMs: error?.elapsedMs === null || error?.elapsedMs === undefined
          ? null
          : (Number.isFinite(Number(error.elapsedMs)) ? Number(error.elapsedMs) : null),
        actionRequired,
        uncertainBilling
      },
      sessionReportDone: sessionDone,
      memoryDone: false,
      batchErrors: memoryStatus?.batchErrors ?? sessionStatus?.batchErrors ?? [],
      completedAt: this.now(),
      currentRequest: null
    });
    this.logger?.warn?.({
      event: actionRequired ? 'ai.analysis.needs_action' : 'ai.analysis.failed',
      sessionId: context.sessionId,
      mode: context.mode,
      provider: context.provider?.providerId ?? null,
      model: context.provider?.modelId ?? null,
      code,
      stage,
      jobId,
      batchId,
      batchIndex,
      detail: detailWithUncertainty,
      validationErrorCount: fieldErrors.length,
      validationErrorCodes: fieldErrors.slice(0, 8).map((item) => item.code),
      actionRequired,
      recoverable,
      recoveryKind: recovery?.kind ?? null,
      suggestedAction: recovery?.action ?? null,
      finishReason: error?.finishReason ?? null,
      uncertainBilling,
      errorKind: error?.kind ?? null,
      retryAfterMs: error?.retryAfterMs ?? null,
      httpStatus: error?.status ?? null,
      receivedHeaders: error?.receivedHeaders === true,
      receivedOutput: error?.receivedOutput === true
    });
  }

  #sessionOutputTokens(provider, prompt) {
    return resolveOutputTokens({
      desired: 8000,
      inputTokens: prompt?.estimatedTokens ?? 0,
      contextLength: provider.contextLength
    });
  }

  /**
   * Hard input ceiling for requests that are not planned batches (aggregate and
   * repair). Batch planning already keeps normal requests within the configured
   * budget; these two paths previously had no ceiling when `contextLength` was
   * unknown.
   */
  #maxRequestInputTokens(provider, outputReserve) {
    const context = Number(provider.contextLength ?? 0);
    const byContext = context > 0
      ? context - Math.max(1024, Number(outputReserve) || 8000) - 500
      : MAX_AGGREGATE_INPUT_TOKENS;
    return Math.max(2000, Math.min(MAX_AGGREGATE_INPUT_TOKENS, byContext));
  }

  async runSession(context) {
    const {sessionId, provider} = context;
    const entry = this.state.get(sessionId);
    let job = entry?.sessionJobId ? getJob(this.db, entry.sessionJobId) : null;
    if (!job) {
      this.#setRunning(sessionId, {stage: 'packaging_session'});
      const tokenBudget = resolveBatchInputTokens({
        configured: provider.batchInputTokens,
        contextLength: provider.contextLength,
        outputReserve: 8000
      });
      const created = await createSessionAnalysisJob({
        db: this.db,
        sessionId,
        locale: this.state.get(sessionId)?.locale ?? 'en',
        exportsDir: this.paths.exports,
        providerConfigId: provider.configId ?? null,
        providerId: provider.providerId,
        regionId: provider.regionId ?? null,
        modelId: provider.modelId,
        pricingStatus: provider.pricingStatus,
        costEstimate: null,
        tokenBudget,
        contextLength: provider.contextLength,
        now: this.now()
      });
      if (!created) throw Object.assign(new Error('SESSION_EMPTY'), {code: 'AUTO_SESSION_EMPTY'});
      job = getJob(this.db, created.job.id);
      this.state.set(sessionId, {
        sessionJobId: job.id,
        locale: job.locale,
        sessionBatchTotal: job.batchTotal,
        sessionBatchesCompleted: 0,
        batchTotal: job.batchTotal,
        batchIndex: 0,
        inputBudgetTokens: created.job.inputBudgetTokens ?? tokenBudget,
        contentBudgetTokens: created.job.contentBudgetTokens ?? null,
        overheadTokens: created.job.overheadTokens ?? null,
        batchPlan: created.job.batchPlan ?? null
      });
      this.logger?.info?.({
        event: 'ai.analysis.session.packaged',
        sessionId,
        jobId: job.id,
        batches: job.batchTotal,
        totalMessages: job.totalMessages ?? null,
        inputBudgetTokens: created.job.inputBudgetTokens ?? tokenBudget,
        contentBudgetTokens: created.job.contentBudgetTokens ?? null,
        overheadTokens: created.job.overheadTokens ?? null,
        overheadAdjusted: created.job.batchPlan?.overheadAdjusted === true,
        contextCapped: created.job.batchPlan?.contextCapped === true
      });
    }
    // The job row is the authority for the task language (L2 snapshot). A resume
    // after a restart must reuse that stored language even if the runtime state
    // file lost the field, and even if the user changed the UI or the default AI
    // output language in the meantime.
    if (job.locale && this.state.get(sessionId)?.locale !== job.locale) {
      this.state.set(sessionId, {locale: job.locale});
    }
    const batches = listJobBatches(this.db, job.id);
    const total = Math.max(1, Number(job.batchTotal) || batches.length);
    const pending = batches.filter((batch) => (
      !latestResultForScope(this.db, job.id, `batch:${batch.batchIndex}`)
    ));
    let completed = total - pending.length;
    this.#setRunning(sessionId, {
      stage: 'session_analyzing',
      sessionBatchIndex: completed,
      sessionBatchTotal: total,
      sessionBatchesCompleted: completed,
      batchTotal: total,
      batchIndex: completed,
      activeBatches: 0
    });
    let active = 0;
    await runPool(
      pending,
      Math.max(1, Math.min(provider.concurrency ?? 3, pending.length || 1)),
      async (batch, _index, workerSignal) => {
        if (workerSignal?.aborted) throw abortError();
        const pkg = getJobPackage(this.db, {
          jobId: job.id,
          stage: 'session',
          batchIndex: batch.batchIndex
        });
        if (!pkg) throw Object.assign(new Error('PACKAGE_MISSING'), {code: 'ANALYSIS_PACKAGE_MISSING'});
        const files = readAnalysisPackage(join(this.paths.exports, pkg.file_name), SESSION_FILES);
        const prompt = buildSessionPrompt(files, {structuredOutputs: this.#structuredOutputs(provider)});
        prompt.files = files;
        active += 1;
        this.#setRunning(sessionId, {
          stage: 'session_analyzing',
          sessionBatchIndex: completed,
          sessionBatchTotal: total,
          sessionBatchesCompleted: completed,
          batchTotal: total,
          batchIndex: completed,
          activeBatches: active
        });
        const batchStartedAt = this.now();
        try {
          const generated = await this.requestWithRepair({
            context: {...context, signal: workerSignal},
            prompt,
            kind: 'session',
            batchIndex: batch.batchIndex,
            stage: 'session_analyzing',
            outputTokens: this.#sessionOutputTokens(provider, prompt)
          });
          this.#setRunning(sessionId, {
            stage: 'session_importing',
            sessionBatchIndex: completed,
            sessionBatchTotal: total,
            sessionBatchesCompleted: completed,
            activeBatches: active
          });
          const outcome = importAnalysisResult({
            db: this.db,
            text: generated.text,
            source: 'api',
            now: this.now()
          });
          completed += 1;
          const batchMs = this.now() - batchStartedAt;
          const current = this.state.get(sessionId);
          this.state.set(sessionId, {
            stage: 'session_batch_done',
            sessionBatchIndex: completed,
            sessionBatchTotal: total,
            sessionBatchesCompleted: completed,
            batchTotal: total,
            batchIndex: completed,
            activeBatches: active,
            batchDurationMsTotal: Number(current?.batchDurationMsTotal ?? 0) + batchMs,
            batchSamples: Number(current?.batchSamples ?? 0) + 1,
            lastProvider: generated.providerId,
            lastModel: generated.model
          });
          this.logger?.info?.({
            event: 'ai.analysis.session.batch',
            sessionId,
            jobId: job.id,
            batchIndex: batch.batchIndex,
            provider: generated.providerId,
            model: generated.model,
            durationMs: batchMs,
            duplicate: outcome.duplicate
          });
        } catch (error) {
          throw this.#recordBatchFailure(job, batch, 'session_analyzing', error, sessionId);
        } finally {
          active = Math.max(0, active - 1);
          const current = this.state.get(sessionId);
          if (current?.status === 'running') {
            this.state.set(sessionId, {
              activeBatches: active,
              sessionBatchIndex: completed,
              sessionBatchTotal: total,
              sessionBatchesCompleted: completed,
              batchTotal: total,
              batchIndex: completed
            });
          }
        }
      },
      context.signal
    );

    const final = latestResultForScope(this.db, job.id, 'final');
    if (!final && total > 1) {
      try {
        await this.#runSessionAggregate(context, job);
      } catch (error) {
        throw this.#recordBatchFailure(job, null, 'session_aggregating', error, sessionId);
      }
    } else if (!final && total === 1) {
      const single = latestResultForScope(this.db, job.id, 'batch:1');
      if (!single) throw Object.assign(new Error('SESSION_INCOMPLETE'), {code: 'ANALYSIS_INCOMPLETE'});
    }
    this.state.set(sessionId, {
      sessionReportDone: true,
      stage: 'session_done',
      recovery: null,
      sessionBatchesCompleted: total,
      sessionBatchTotal: total,
      batchIndex: this.state.get(sessionId)?.memoryJobId ? this.state.get(sessionId).batchIndex : total,
      batchesCompleted: this.state.get(sessionId)?.memoryJobId ? this.state.get(sessionId).batchesCompleted : total,
      currentRequest: null
    });
  }

  #aggregateManifest(job) {
    return {
      job_id: job.id,
      session_id: job.sessionId,
      locale: job.locale,
      broadcaster_id: job.broadcasterId ?? null,
      tasks: [{
        task_id: job.aggregateTaskId ?? `${job.sessionId}-analysis-final`,
        kind: TASK_KIND.SESSION_AGGREGATE,
        session_id: job.sessionId
      }]
    };
  }

  #aggregateResultSchema(job) {
    const packages = getJobPackage(this.db, {jobId: job.id, stage: 'session', batchIndex: 1});
    if (!packages) throw Object.assign(new Error('PACKAGE_MISSING'), {code: 'ANALYSIS_PACKAGE_MISSING'});
    const files = readAnalysisPackage(join(this.paths.exports, packages.file_name), ['result.schema.json']);
    return JSON.parse(files['result.schema.json']);
  }

  /**
   * Latest validated result of every saved batch, with the exact metadata the
   * hierarchy needs. This function never reads raw chat and never calls the
   * provider: a resumed task consumes these rows directly.
   */
  #aggregateEntries(job) {
    const rows = listResults(this.db, job.id, {includeJson: true})
      .filter((row) => row.batchIndex !== null);
    const latest = new Map();
    for (const row of rows) {
      const current = latest.get(row.batchIndex);
      if (!current || current.resultVersion < row.resultVersion) latest.set(row.batchIndex, row);
    }
    const batchRows = new Map(listJobBatches(this.db, job.id).map((batch) => [batch.batchIndex, batch]));
    const session = getSession(this.db, job.sessionId);
    const fallbackStart = Number(session?.started_at ?? job.createdAt ?? this.now());
    const fallbackEnd = Number(session?.ended_at ?? session?.last_event_at ?? fallbackStart);
    const entries = [];
    for (const row of [...latest.values()].sort((a, b) => a.batchIndex - b.batchIndex)) {
      const batch = batchRows.get(row.batchIndex);
      const topics = row.result?.session_topics ?? {};
      const times = [
        ...(topics.topics ?? []),
        ...(topics.disputes ?? []),
        ...(topics.highlights ?? [])
      ].flatMap((entry) => [entry?.started_at, entry?.ended_at])
        .filter((value) => typeof value === 'string' && !Number.isNaN(Date.parse(value)))
        .sort();
      const fromAt = batch?.fromAt ?? (times[0] ? Date.parse(times[0]) : fallbackStart);
      const toAt = batch?.toAt ?? (times.length > 0 ? Date.parse(times[times.length - 1]) : fallbackEnd);
      const result = row.result;
      const condensed = condenseBatchResult(result, {batchIndex: row.batchIndex});
      const coverage = {
        from_seq: batch?.fromSeq ?? null,
        to_seq: batch?.toSeq ?? null,
        message_count: batch?.messageCount ?? null,
        from_at: fromAt ? new Date(fromAt).toISOString() : null,
        to_at: toAt ? new Date(toAt).toISOString() : null
      };
      entries.push({
        batchIndex: row.batchIndex,
        batchId: batch?.batchId ?? null,
        taskId: row.taskId,
        checksum: row.checksum,
        resultVersion: row.resultVersion,
        fromSeq: batch?.fromSeq ?? null,
        toSeq: batch?.toSeq ?? null,
        fromAt,
        toAt,
        messageCount: batch?.messageCount ?? 0,
        result,
        coverage,
        reportable: resultIsReportable(result),
        validRefs: collectResultRefs(result, row.batchIndex),
        condensedTokens: estimateJsonTokens({
          batch_index: row.batchIndex,
          task_id: row.taskId,
          coverage,
          result: condensed
        }) + 250
      });
    }
    if (entries.length === 0) {
      throw Object.assign(new Error('AGGREGATE_NOT_READY'), {code: 'ANALYSIS_AGGREGATE_NOT_READY'});
    }
    return entries;
  }

  #coverageForBatches(entries, batches) {
    const byBatch = new Map(entries.map((entry) => [entry.batchIndex, entry]));
    return uniqueIntegers(batches).map((batch) => {
      const entry = byBatch.get(batch);
      return {
        batch,
        from_seq: entry?.fromSeq ?? null,
        to_seq: entry?.toSeq ?? null,
        messages: entry?.messageCount ?? null,
        from_at: entry?.fromAt ? new Date(entry.fromAt).toISOString() : null,
        to_at: entry?.toAt ? new Date(entry.toAt).toISOString() : null
      };
    });
  }

  #aggregateContext(job, entries) {
    const batchMeta = new Map();
    const reportable = new Map();
    const validRefs = new Map();
    for (const entry of entries) {
      batchMeta.set(entry.batchIndex, {
        fromAt: entry.fromAt,
        toAt: entry.toAt,
        messageCount: entry.messageCount
      });
      reportable.set(entry.batchIndex, entry.reportable);
      validRefs.set(entry.batchIndex, entry.validRefs);
    }
    return {
      manifest: this.#aggregateManifest(job),
      batchMeta,
      reportable,
      validRefs,
      allBatches: entries.map((entry) => entry.batchIndex)
    };
  }

  /**
   * Fast path: all saved batch results still fit one final request.
   *
   * The input budget is now explicit (context minus answer reserve), and when it
   * is exceeded the caller moves to the hierarchy instead of throwing
   * ANALYSIS_AGGREGATE_TOO_LARGE. A compact second pass is still attempted
   * before adding a level, because it is cheaper for the user.
   */
  #directFinalPlan(job, provider, entries, resultSchema) {
    const context = this.#aggregateContext(job, entries);
    const build = (limits) => {
      const batchResults = entries.map((entry) => ({
        batch_index: entry.batchIndex,
        task_id: entry.taskId,
        coverage: entry.coverage,
        result: condenseBatchResult(entry.result, {batchIndex: entry.batchIndex, limits})
      }));
      const answerSchema = finalEnvelopeSchema(resultSchema, {limits: FINAL_AGGREGATE_LIMITS});
      const prompt = buildSessionAggregatePrompt({
        manifest: context.manifest,
        batchResults,
        coverage: coverageLedger({
          batchEntries: entries,
          nodes: [],
          batchTotal: job.batchTotal
        }),
        resultSchema,
        answerSchema,
        requireCoverage: true,
        structuredOutputs: this.#structuredOutputs(provider)
      });
      const batchResultTokens = estimateJsonTokens(batchResults);
      const outputTokens = resolveAggregateOutputTokens({
        batchResultTokens,
        inputTokens: prompt.estimatedTokens,
        contextLength: provider.contextLength
      });
      const budget = resolveAggregateInputLimit({
        contextLength: provider.contextLength,
        outputReserve: outputTokens
      });
      return {prompt, batchResults, batchResultTokens, outputTokens, budget, limits};
    };
    let plan = build(null);
    let compacted = false;
    if (plan.prompt.estimatedTokens > plan.budget.inputLimit) {
      compacted = true;
      plan = build(COMPACT_AGGREGATE_LIMITS);
    }
    const fits = plan.prompt.estimatedTokens <= plan.budget.inputLimit
      && plan.outputTokens >= MIN_AGGREGATE_OUTPUT_TOKENS
      // Direct final relies on per-batch citation. 24 topics × 6 refs is the
      // final schema's bounded capacity; beyond that the hierarchy must keep
      // every batch covered at a lower level instead.
      && entries.length <= MAX_FINAL_UNITS * FINAL_AGGREGATE_LIMITS.messageRefs;
    return {...plan, fits, compacted};
  }

  #buildDirectFinalPrompt({job, provider, entries, resultSchema, limits = null, retryNote = null}) {
    const context = this.#aggregateContext(job, entries);
    const condenseLimits = limits === TIGHT_AGGREGATE_LIMITS
      ? TIGHT_AGGREGATE_LIMITS
      : (limits ? COMPACT_AGGREGATE_LIMITS : null);
    const batchResults = entries.map((entry) => ({
      batch_index: entry.batchIndex,
      task_id: entry.taskId,
      coverage: entry.coverage,
      result: condenseBatchResult(entry.result, {batchIndex: entry.batchIndex, limits: condenseLimits})
    }));
    const answerSchema = finalEnvelopeSchema(resultSchema, {limits: limits ?? FINAL_AGGREGATE_LIMITS});
    const prompt = buildSessionAggregatePrompt({
      manifest: context.manifest,
      batchResults,
      coverage: coverageLedger({
        batchEntries: entries,
        nodes: [],
        batchTotal: job.batchTotal
      }),
      resultSchema,
      answerSchema,
      requireCoverage: true,
      retryNote,
      structuredOutputs: this.#structuredOutputs(provider)
    });
    const batchResultTokens = estimateJsonTokens(batchResults);
    const outputTokens = resolveAggregateOutputTokens({
      batchResultTokens,
      inputTokens: prompt.estimatedTokens,
      contextLength: provider.contextLength
    });
    return {prompt, outputTokens, limits};
  }

  /**
   * Normalize a final answer and, for sessions small enough to cite every
   * batch, add back only already-validated evidence refs that the model omitted.
   * This keeps a bounded report honest: prose is untouched, fake refs are still
   * rejected, and every reportable batch ends up with one real ref.
   */
  #normalizeFinalReport({answer, allBatches, nodes, entries, contextData, fallbackTime = null}) {
    const unitCoverage = nodes.length > 0
      ? nodes.map((node) => node.coveredBatches)
      : allBatches.map((batch) => [batch]);
    const perBatch = allBatches.length <= MAX_FINAL_UNITS * FINAL_AGGREGATE_LIMITS.messageRefs;
    let normalized = normalizeFinalAnswer(answer, {
      allBatches,
      units: unitCoverage,
      batchMeta: contextData.batchMeta,
      reportable: contextData.reportable,
      validRefs: contextData.validRefs,
      fallbackTime
    });
    if (!normalized.ok || !perBatch) return normalized;
    const repaired = ensureFinalBatchEvidence({
      envelope: normalized.envelope,
      allBatches,
      batchEntries: entries,
      nodes,
      maxRefsPerTopic: FINAL_AGGREGATE_LIMITS.messageRefs
    });
    return normalizeFinalAnswer(repaired, {
      allBatches,
      units: null,
      batchMeta: contextData.batchMeta,
      reportable: contextData.reportable,
      validRefs: contextData.validRefs,
      fallbackTime
    });
  }

  #finalPlanFromNodes({job, provider, entries, resultSchema, nodes, limits = null}) {
    const context = this.#aggregateContext(job, entries);
    const partialReports = partialReportsForPrompt(nodes);
    const coverage = coverageLedger({
      batchEntries: entries,
      nodes,
      batchTotal: job.batchTotal
    });
    const answerSchema = finalEnvelopeSchema(resultSchema, {limits: limits ?? FINAL_AGGREGATE_LIMITS});
    const prompt = buildSessionAggregatePrompt({
      manifest: context.manifest,
      batchResults: [],
      partialReports,
      coverage,
      resultSchema,
      answerSchema,
      requireCoverage: true,
      structuredOutputs: this.#structuredOutputs(provider)
    });
    const outputTokens = resolveAggregateOutputTokens({
      batchResultTokens: estimateJsonTokens(partialReports),
      inputTokens: prompt.estimatedTokens,
      contextLength: provider.contextLength
    });
    const budget = resolveAggregateInputLimit({
      contextLength: provider.contextLength,
      outputReserve: outputTokens
    });
    return {
      prompt,
      outputTokens,
      budget,
      partialReports,
      coverage,
      answerSchema,
      limits,
      fits: prompt.estimatedTokens <= budget.inputLimit
        && outputTokens >= MIN_AGGREGATE_OUTPUT_TOKENS
        && nodes.length <= MAX_FINAL_UNITS
    };
  }

  #buildFinalFromNodesPrompt({job, provider, entries, resultSchema, nodes, limits = null, retryNote = null}) {
    const plan = this.#finalPlanFromNodes({job, provider, entries, resultSchema, nodes, limits});
    // Rebuild only the small retry note on top of the same bounded payload.
    if (!retryNote) return {prompt: plan.prompt, outputTokens: plan.outputTokens, limits};
    const context = this.#aggregateContext(job, entries);
    const prompt = buildSessionAggregatePrompt({
      manifest: context.manifest,
      batchResults: [],
      partialReports: plan.partialReports,
      coverage: plan.coverage,
      resultSchema,
      answerSchema: plan.answerSchema,
      requireCoverage: true,
      retryNote,
      structuredOutputs: this.#structuredOutputs(provider)
    });
    const outputTokens = resolveAggregateOutputTokens({
      batchResultTokens: estimateJsonTokens(plan.partialReports),
      inputTokens: prompt.estimatedTokens,
      contextLength: provider.contextLength
    });
    return {prompt, outputTokens, limits};
  }

  /**
   * True only when the provider has a *verified* structured-output path. The
   * capability test records it after a real `response_format: json_schema`
   * request succeeded, so it is safe to drop the duplicate textual schema.
   */
  #structuredOutputs(provider) {
    return provider?.supportsStructuredOutputs === true;
  }

  #emptyDigestPromptTokens({job, resultSchema, sourceKind = 'batches', structuredOutputs = false}) {
    try {
      return buildAggregateDigestPrompt({
        manifest: this.#aggregateManifest(job),
        level: 1,
        nodeIndex: 1,
        sourceKind,
        childItems: [],
        coverage: [],
        limits: DIGEST_AGGREGATE_LIMITS,
        resultSchema,
        structuredOutputs: structuredOutputs === true
      }).estimatedTokens;
    } catch {
      return 4000;
    }
  }

  async #runSessionAggregate(context, job) {
    const {sessionId, provider} = context;
    this.#setRunning(sessionId, {stage: 'session_aggregating'});
    if (latestResultForScope(this.db, job.id, 'final')) {
      this.#setRunning(sessionId, {sessionReportDone: true, stage: 'session_done'});
      return;
    }
    const resultSchema = this.#aggregateResultSchema(job);
    const entries = this.#aggregateEntries(job);
    if (entries.length !== Number(job.batchTotal)) {
      throw Object.assign(new Error('AGGREGATE_NOT_READY'), {
        code: 'ANALYSIS_AGGREGATE_NOT_READY',
        detail: `saved batches ${entries.length}/${job.batchTotal}`
      });
    }
    const direct = this.#directFinalPlan(job, provider, entries, resultSchema);
    this.logger?.info?.({
      event: 'ai.analysis.session.aggregate.plan',
      sessionId,
      jobId: job.id,
      batches: job.batchTotal,
      mode: direct.fits ? 'single' : 'hierarchical',
      estimatedInputTokens: direct.prompt.estimatedTokens,
      inputLimit: direct.budget.inputLimit,
      outputTokens: direct.outputTokens,
      contextTokens: direct.budget.contextTokens,
      contextSource: direct.budget.source,
      compacted: direct.compacted
    });
    if (direct.fits) {
      this.#setRunning(sessionId, {
        aggregateMode: 'single',
        aggregateLevel: 1,
        aggregateLevelCount: 1,
        aggregateNodeTotal: 0,
        aggregateNodesComplete: 0,
        aggregateNodesFailed: 0
      });
      const sourceKeys = entries.map((entry) => `batch:${entry.batchIndex}:${entry.checksum}`);
      await this.#runFinalSynthesis(context, job, {
        provider,
        resultSchema,
        entries,
        mode: 'single',
        nodes: [],
        sourceKeys,
        sourceHash: groupSourceHash({kind: 'final', level: 0, sources: sourceKeys}),
        buildPrompt: ({limits, retryNote}) => this.#buildDirectFinalPrompt({
          job,
          provider,
          entries,
          resultSchema,
          limits,
          retryNote
        })
      });
      return;
    }
    await this.#runHierarchical(context, job, {
      provider,
      resultSchema,
      entries
    });
  }

  async #runHierarchical(context, job, {provider, resultSchema, entries}) {
    const {sessionId} = context;
    const batchBudget = resolveAggregateInputLimit({
      contextLength: provider.contextLength,
      outputReserve: DIGEST_OUTPUT_TOKENS
    });
    let fixedOverhead = this.#emptyDigestPromptTokens({
      job,
      resultSchema,
      sourceKind: 'batches',
      structuredOutputs: this.#structuredOutputs(provider)
    });
    let level = 1;
    let items = entries.map((entry) => ({
      kind: 'batch',
      entry,
      node: null,
      nodeIndex: entry.batchIndex,
      coveredBatches: [entry.batchIndex],
      tokens: entry.condensedTokens
    }));
    let nodes = [];
    while (level <= MAX_AGGREGATE_DEPTH) {
      const groups = groupBatchesContiguously(items, {
        budgetTokens: batchBudget.inputLimit,
        fixedOverhead,
        maxItems: level === 1 ? MAX_DIGEST_UNITS : MAX_FINAL_UNITS
      });
      this.#setRunning(sessionId, {
        aggregateMode: 'hierarchical',
        aggregateLevel: level,
        aggregateNodeTotal: groups.length,
        aggregateNodesComplete: 0,
        aggregateNodesFailed: 0,
        aggregateInputLimit: batchBudget.inputLimit,
        aggregateContextTokens: batchBudget.contextTokens,
        aggregateContextSource: batchBudget.source
      });
      const levelNodes = [];
      for (const group of groups) {
        const produced = await this.#runDigestGroup(context, job, {
          level,
          group,
          resultSchema,
          entries,
          leafBudget: batchBudget.inputLimit
        });
        levelNodes.push(...produced);
        this.#setRunning(sessionId, {
          aggregateLevel: level,
          aggregateNodeTotal: Math.max(
            Number(this.state.get(sessionId)?.aggregateNodeTotal ?? groups.length),
            groups.length + (levelNodes.length - produced.length)
          ),
          aggregateNodesComplete: levelNodes.length
        });
      }
      nodes = levelNodes.sort((a, b) => (
        Number(a.coveredBatches?.[0] ?? 0) - Number(b.coveredBatches?.[0] ?? 0)
      ));
      this.#setRunning(sessionId, {
        aggregateLevel: level,
        aggregateNodeTotal: nodes.length,
        aggregateNodesComplete: nodes.length
      });
      if (nodes.length > MAX_AGGREGATE_NODES) {
        throw Object.assign(new Error('AGGREGATE_TOO_MANY_NODES'), {
          code: 'ANALYSIS_AGGREGATE_LIMIT',
          detail: `partial summary nodes ${nodes.length} exceed ${MAX_AGGREGATE_NODES}`,
          nodes: nodes.length,
          limit: MAX_AGGREGATE_NODES
        });
      }
      const plan = this.#finalPlanFromNodes({job, provider, entries, resultSchema, nodes});
      this.logger?.info?.({
        event: 'ai.analysis.session.aggregate.level',
        sessionId,
        jobId: job.id,
        level,
        nodes: nodes.length,
        finalInputTokens: plan.prompt.estimatedTokens,
        finalInputLimit: plan.budget.inputLimit,
        finalFits: plan.fits
      });
      if (plan.fits) {
        const sourceKeys = nodes.map((node) => `node:${node.id}:${digestHash(node.digest)}`);
        await this.#runFinalSynthesis(context, job, {
          provider,
          resultSchema,
          entries,
          mode: 'hierarchical',
          nodes,
          sourceKeys,
          sourceHash: groupSourceHash({kind: 'final', level: 0, sources: sourceKeys}),
          buildPrompt: ({limits, retryNote}) => this.#buildFinalFromNodesPrompt({
            job,
            provider,
            entries,
            resultSchema,
            nodes,
            limits,
            retryNote
          })
        });
        return;
      }
      if (nodes.length === 1) {
        // One bounded digest should always fit a final request. Try the tighter
        // final contract once; if even that cannot fit, the model's context is
        // genuinely too small for a report, not a batching bug.
        const tight = this.#finalPlanFromNodes({
          job,
          provider,
          entries,
          resultSchema,
          nodes,
          limits: TIGHT_AGGREGATE_LIMITS
        });
        if (tight.fits) {
          const sourceKeys = nodes.map((node) => `node:${node.id}:${digestHash(node.digest)}`);
          await this.#runFinalSynthesis(context, job, {
            provider,
            resultSchema,
            entries,
            mode: 'hierarchical',
            nodes,
            sourceKeys,
            sourceHash: groupSourceHash({kind: 'final', level: 0, sources: sourceKeys}),
            buildPrompt: ({limits, retryNote}) => this.#buildFinalFromNodesPrompt({
              job,
              provider,
              entries,
              resultSchema,
              nodes,
              limits,
              retryNote
            })
          });
          return;
        }
        throw Object.assign(new Error('AGGREGATE_TOO_LARGE'), {
          code: 'ANALYSIS_AGGREGATE_TOO_LARGE',
          detail: `one partial summary still needs ${tight.prompt.estimatedTokens} input tokens, limit ${tight.budget.inputLimit}, output reserve ${tight.outputTokens}; all ${job.batchTotal} batch results are preserved`,
          estimatedTokens: tight.prompt.estimatedTokens,
          limit: tight.budget.inputLimit,
          outputTokens: tight.outputTokens,
          batches: job.batchTotal,
          contextLength: provider.contextLength ?? null,
          splittable: false
        });
      }
      const nextSourceKind = 'nodes';
      fixedOverhead = this.#emptyDigestPromptTokens({
        job,
        resultSchema,
        sourceKind: nextSourceKind,
        structuredOutputs: this.#structuredOutputs(provider)
      });
      items = nodes.map((node) => ({
        kind: 'node',
        node,
        entry: null,
        nodeIndex: node.nodeIndex,
        coveredBatches: node.coveredBatches,
        tokens: estimateJsonTokens(node.digest) + 300
      }));
      // The next level uses the same per-request input budget; the local
      // prompt overhead for node input is measured on the real schema.
      level += 1;
      if (level <= MAX_AGGREGATE_DEPTH) {
        this.#setRunning(sessionId, {
          aggregateLevel: level,
          aggregateNextLevelOverhead: fixedOverhead
        });
      }
    }
    throw Object.assign(new Error('AGGREGATE_DEPTH_EXCEEDED'), {
      code: 'ANALYSIS_AGGREGATE_LIMIT',
      detail: `hierarchy depth ${MAX_AGGREGATE_DEPTH} exhausted; all ${job.batchTotal} batch results are preserved`,
      batches: job.batchTotal,
      depth: MAX_AGGREGATE_DEPTH
    });
  }

  async #runDigestGroup(context, job, {
    level,
    group,
    resultSchema,
    entries,
    leafBudget
  }) {
    const {sessionId, provider} = context;
    const entriesByBatch = new Map(entries.map((entry) => [entry.batchIndex, entry]));
    const coveredBatches = uniqueIntegers(group.flatMap((item) => item.coveredBatches));
    const nodeIndex = coveredBatches[0];
    const sourceKind = group[0]?.kind === 'node' ? 'nodes' : 'batches';
    const sourceKeys = group.map((item) => (sourceKind === 'batches'
      ? `batch:${item.entry.batchIndex}:${item.entry.checksum}`
      : `node:${item.node.id}:${digestHash(item.node.digest)}`));
    const sourceHash = groupSourceHash({kind: sourceKind, level, sources: sourceKeys});
    const existing = getAggregateNode(this.db, {jobId: job.id, level, nodeIndex});
    if (existing?.status === 'complete' && existing.sourceHash === sourceHash && existing.digest) {
      this.logger?.info?.({
        event: 'ai.analysis.session.aggregate.node.reused',
        sessionId,
        jobId: job.id,
        level,
        nodeIndex,
        coveredBatches
      });
      return [existing];
    }
    const coverage = this.#coverageForBatches(entries, coveredBatches);
    const build = (limits, retryNote, condenseLimits = null) => {
      const childItems = sourceKind === 'batches'
        ? group.map((item) => ({
          batch_index: item.entry.batchIndex,
          task_id: item.entry.taskId,
          coverage: item.entry.coverage,
          result: condenseBatchResult(item.entry.result, {
            batchIndex: item.entry.batchIndex,
            limits: condenseLimits
          })
        }))
        : partialReportsForPrompt(group.map((item) => item.node));
      const prompt = buildAggregateDigestPrompt({
        manifest: this.#aggregateManifest(job),
        level,
        nodeIndex,
        sourceKind,
        childItems,
        coverage,
        limits,
        resultSchema,
        retryNote,
        structuredOutputs: this.#structuredOutputs(provider)
      });
      return {prompt, childItems, limits};
    };
    let first = build(DIGEST_AGGREGATE_LIMITS, null);
    if (first.prompt.estimatedTokens > leafBudget) {
      if (group.length > 1) {
        const [left, right] = splitGroup(group);
        const leftNodes = await this.#runDigestGroup(context, job, {
          level, group: left, resultSchema, entries, leafBudget
        });
        const rightNodes = await this.#runDigestGroup(context, job, {
          level, group: right, resultSchema, entries, leafBudget
        });
        return [...leftNodes, ...rightNodes];
      }
      // A single saved batch is already the smallest unit. Condense only its
      // redundant fields; never drop the batch or its evidence refs.
      first = build(TIGHT_AGGREGATE_LIMITS, null, TIGHT_AGGREGATE_LIMITS);
      if (first.prompt.estimatedTokens > leafBudget) {
        throw Object.assign(new Error('AGGREGATE_TOO_LARGE'), {
          code: 'ANALYSIS_AGGREGATE_TOO_LARGE',
          detail: `a single saved batch needs ${first.prompt.estimatedTokens} input tokens, limit ${leafBudget}; nothing is dropped, but this model cannot summarize it`,
          estimatedTokens: first.prompt.estimatedTokens,
          limit: leafBudget,
          batches: coveredBatches,
          contextLength: provider.contextLength ?? null,
          splittable: false
        });
      }
    }
    const RETRY_NOTE = [
      'The previous answer was truncated or failed validation.',
      'Return a shorter JSON object. Keep every covered batch, keep valid batch-qualified evidence refs, and obey the schema limits exactly.',
      'Do not omit later batches and do not invent evidence.'
    ].join(' ');
    let digest = null;
    let coverageResult = null;
    let fallback = null;
    let attempts = 0;
    let usageTotal = null;
    let lastError = null;
    const budget = {used: 0};
    for (let attemptNo = 0; attemptNo < 2 && budget.used < 6; attemptNo += 1) {
      const built = attemptNo === 0
        ? first
        : build(TIGHT_AGGREGATE_LIMITS, RETRY_NOTE, sourceKind === 'batches' ? TIGHT_AGGREGATE_LIMITS : null);
      const outputTokens = Math.max(2000, resolveDigestOutputTokens({
        childTokens: estimateJsonTokens(built.childItems),
        inputTokens: built.prompt.estimatedTokens,
        contextLength: provider.contextLength
      }));
      const generated = await this.requestOnce({
        context,
        prompt: built.prompt,
        kind: `session-aggregate-l${level}`,
        batchIndex: nodeIndex,
        stage: 'session_aggregating',
        outputTokens,
        budget
      });
      attempts += 1;
      if (generated.usage) usageTotal = addUsage(usageTotal, generated.usage, provider.pricing);
      try {
        this.#assertUsableOutput(generated, {
          context,
          kind: `session-aggregate-l${level}`,
          batchIndex: nodeIndex,
          stage: 'session_aggregating'
        });
      } catch (error) {
        lastError = error;
        continue;
      }
      const answer = extractJsonObject(generated.content);
      if (!answer) {
        this.#recordOutputRejected(context, {
          code: 'AUTO_INVALID_JSON',
          kind: `session-aggregate-l${level}`,
          batchIndex: nodeIndex,
          stage: 'session_aggregating',
          finishReason: generated.finishReason ?? null
        });
        lastError = Object.assign(new Error('AGGREGATE_INVALID_JSON'), {code: 'AUTO_INVALID_JSON'});
        continue;
      }
      const schemaErrors = schemaIssuesFor(answer, digestSchema(resultSchema, {limits: built.limits}));
      if (schemaErrors.length > 0) {
        this.#recordOutputRejected(context, {
          code: schemaErrors[0].code ?? 'AUTO_SCHEMA_INVALID',
          kind: `session-aggregate-l${level}`,
          batchIndex: nodeIndex,
          stage: 'session_aggregating'
        });
        lastError = Object.assign(new Error('AGGREGATE_SCHEMA_INVALID'), {
          code: 'AUTO_SCHEMA_INVALID',
          errors: schemaErrors
        });
        continue;
      }
      const digestContext = this.#aggregateContext(job, entries);
      const coverageUnits = sourceKind === 'nodes'
        ? group.map((item) => item.coveredBatches)
        : coveredBatches.map((batch) => [batch]);
      const normalized = normalizeDigestAnswer(answer, {
        groupBatches: coveredBatches,
        units: coverageUnits,
        batchMeta: digestContext.batchMeta,
        reportable: digestContext.reportable,
        validRefs: digestContext.validRefs,
        limits: built.limits,
        fallbackTime: entriesByBatch.get(nodeIndex)?.coverage?.from_at ?? null
      });
      if (!normalized.ok) {
        this.#recordOutputRejected(context, {
          code: normalized.issues[0]?.code ?? 'AGGREGATE_COVERAGE_INCOMPLETE',
          kind: `session-aggregate-l${level}`,
          batchIndex: nodeIndex,
          stage: 'session_aggregating'
        });
        lastError = Object.assign(new Error('AGGREGATE_COVERAGE_INCOMPLETE'), {
          code: 'AGGREGATE_COVERAGE_INCOMPLETE',
          errors: normalized.issues
        });
        continue;
      }
      digest = normalized.digest;
      coverageResult = normalized.coverage;
      break;
    }
    if (!digest) {
      fallback = 'deterministic';
      digest = deterministicDigest({
        batchEntries: entries,
        groupBatches: coveredBatches,
        limits: DIGEST_AGGREGATE_LIMITS,
        fallbackTime: entriesByBatch.get(nodeIndex)?.coverage?.from_at ?? null
      });
      coverageResult = checkBatchCoverage({
        digest,
        batchBatches: coveredBatches,
        batchMeta: this.#aggregateContext(job, entries).batchMeta,
        reportable: this.#aggregateContext(job, entries).reportable,
        validRefs: this.#aggregateContext(job, entries).validRefs
      });
    }
    const node = upsertAggregateNode(this.db, {
      id: `agg_${job.id}_${level}_${nodeIndex}`,
      jobId: job.id,
      sessionId: job.sessionId,
      level,
      nodeIndex,
      sourceKind,
      sourceKeys,
      sourceHash,
      coveredBatches,
      status: 'complete',
      digest,
      fallback,
      attempts,
      inputTokensEstimated: first.prompt.estimatedTokens,
      outputTokens: Number(usageTotal?.outputTokens ?? 0),
      usage: usageTotal,
      coverage: coverageResult,
      lastError: lastError
        ? {
          code: lastError.code ?? 'AGGREGATE_NODE_INVALID',
          detail: String(lastError.detail ?? lastError.message ?? '').slice(0, 300)
        }
        : null,
      now: this.now()
    });
    this.logger?.info?.({
      event: 'ai.analysis.session.aggregate.node',
      sessionId,
      jobId: job.id,
      level,
      nodeIndex,
      coveredBatches,
      fallback,
      attempts,
      estimatedInputTokens: first.prompt.estimatedTokens,
      usage: usageTotal
    });
    return [node];
  }

  async #runFinalSynthesis(context, job, {
    provider,
    resultSchema,
    entries,
    mode,
    nodes,
    sourceKeys,
    sourceHash,
    buildPrompt
  }) {
    const {sessionId} = context;
    if (latestResultForScope(this.db, job.id, 'final')) {
      this.#setRunning(sessionId, {sessionReportDone: true, stage: 'session_done'});
      return;
    }
    const existingNode = getAggregateNode(this.db, {jobId: job.id, level: 0, nodeIndex: 0});
    if (existingNode?.status === 'complete'
      && existingNode.sourceHash === sourceHash
      && existingNode.digest) {
      this.logger?.info?.({
        event: 'ai.analysis.session.aggregate.final.reused',
        sessionId,
        jobId: job.id,
        fallback: existingNode.fallback ?? null
      });
      try {
        await this.#importFinalEnvelope(context, job, existingNode.digest);
      } catch (error) {
        upsertAggregateNode(this.db, {
          id: existingNode.id,
          jobId: job.id,
          sessionId: job.sessionId,
          level: 0,
          nodeIndex: 0,
          sourceKind: 'final',
          sourceKeys,
          sourceHash,
          coveredBatches: entries.map((entry) => entry.batchIndex),
          status: 'failed',
          digest: existingNode.digest,
          fallback: existingNode.fallback ?? null,
          attempts: existingNode.attempts,
          inputTokensEstimated: existingNode.inputTokensEstimated,
          outputTokens: existingNode.outputTokens,
          usage: existingNode.usage,
          coverage: existingNode.coverage,
          lastError: {code: error?.code ?? 'AGGREGATE_IMPORT_FAILED'},
          now: this.now()
        });
        throw error;
      }
      this.#setRunning(sessionId, {
        sessionReportDone: true,
        stage: 'session_done',
        aggregateLevelCount: Number(this.state.get(sessionId)?.aggregateLevel ?? 1),
        aggregateFallback: existingNode.fallback ?? null,
        currentRequest: null
      });
      return;
    }
    const allBatches = entries.map((entry) => entry.batchIndex);
    const contextData = this.#aggregateContext(job, entries);
    const RETRY_NOTE = [
      'The previous final answer was truncated or failed validation.',
      'Return a shorter JSON object. Keep every covered batch, keep valid batch-qualified evidence refs, and obey the schema limits exactly.',
      'Merge the partial reports instead of concatenating them; do not drop later batches and do not invent evidence.'
    ].join(' ');
    let envelope = null;
    let coverageResult = null;
    let fallback = null;
    let attempts = 0;
    let usageTotal = null;
    let lastError = null;
    let finalInputTokens = 0;
    const budget = {used: 0};
    for (let attemptNo = 0; attemptNo < 2 && budget.used < 6; attemptNo += 1) {
      const built = attemptNo === 0
        ? buildPrompt({limits: null, retryNote: null})
        : buildPrompt({limits: TIGHT_AGGREGATE_LIMITS, retryNote: RETRY_NOTE});
      finalInputTokens = Number(built.prompt?.estimatedTokens ?? 0);
      const outputTokens = Number(built.outputTokens ?? 0);
      if (outputTokens < MIN_AGGREGATE_OUTPUT_TOKENS) {
        throw Object.assign(new Error('CONTEXT_TOO_SMALL'), {
          code: 'ANALYSIS_CONTEXT_TOO_SMALL',
          detail: `context leaves only ${outputTokens} output tokens for the final report (minimum ${MIN_AGGREGATE_OUTPUT_TOKENS})`,
          outputTokens,
          contextLength: provider.contextLength ?? null
        });
      }
      const generated = await this.requestOnce({
        context,
        prompt: built.prompt,
        kind: 'session-aggregate',
        batchIndex: null,
        stage: 'session_aggregating',
        outputTokens,
        budget
      });
      attempts += 1;
      if (generated.usage) usageTotal = addUsage(usageTotal, generated.usage, provider.pricing);
      try {
        this.#assertUsableOutput(generated, {
          context,
          kind: 'session-aggregate',
          batchIndex: null,
          stage: 'session_aggregating'
        });
      } catch (error) {
        lastError = error;
        continue;
      }
      const answer = extractJsonObject(generated.content);
      if (!answer) {
        this.#recordOutputRejected(context, {
          code: 'AUTO_INVALID_JSON',
          kind: 'session-aggregate',
          batchIndex: null,
          stage: 'session_aggregating',
          finishReason: generated.finishReason ?? null
        });
        lastError = Object.assign(new Error('AGGREGATE_INVALID_JSON'), {code: 'AUTO_INVALID_JSON'});
        continue;
      }
      const schemaErrors = schemaIssuesFor(answer, finalEnvelopeSchema(resultSchema, {
        limits: built.limits ?? FINAL_AGGREGATE_LIMITS
      }));
      if (schemaErrors.length > 0) {
        this.#recordOutputRejected(context, {
          code: schemaErrors[0].code ?? 'AUTO_SCHEMA_INVALID',
          kind: 'session-aggregate',
          batchIndex: null,
          stage: 'session_aggregating'
        });
        lastError = Object.assign(new Error('AGGREGATE_SCHEMA_INVALID'), {
          code: 'AUTO_SCHEMA_INVALID',
          errors: schemaErrors
        });
        continue;
      }
      const normalized = this.#normalizeFinalReport({
        answer,
        allBatches,
        nodes,
        entries,
        contextData,
        fallbackTime: entries[0]?.coverage?.from_at ?? null
      });
      if (!normalized.ok) {
        this.#recordOutputRejected(context, {
          code: normalized.issues[0]?.code ?? 'AGGREGATE_COVERAGE_INCOMPLETE',
          kind: 'session-aggregate',
          batchIndex: null,
          stage: 'session_aggregating'
        });
        lastError = Object.assign(new Error('AGGREGATE_COVERAGE_INCOMPLETE'), {
          code: 'AGGREGATE_COVERAGE_INCOMPLETE',
          errors: normalized.issues
        });
        continue;
      }
      envelope = normalized.envelope;
      coverageResult = normalized.coverage;
      break;
    }
    if (!envelope) {
      fallback = 'deterministic';
      const finalFallbackLimits = FINAL_AGGREGATE_LIMITS;
      const fallbackDigests = nodes.length > 0
        ? nodes.map((node) => node.digest)
        : [deterministicDigest({
          batchEntries: entries,
          groupBatches: allBatches,
          limits: finalFallbackLimits,
          fallbackTime: entries[0]?.coverage?.from_at ?? null
        })];
      envelope = deterministicFinal({
        childDigests: fallbackDigests,
        allBatches,
        batchEntries: entries,
        resultSchema,
        limits: finalFallbackLimits,
        fallbackTime: entries[0]?.coverage?.from_at ?? null
      });
      const normalized = this.#normalizeFinalReport({
        answer: envelope,
        allBatches,
        nodes,
        entries,
        contextData,
        fallbackTime: entries[0]?.coverage?.from_at ?? null
      });
      if (!normalized.ok) {
        throw Object.assign(new Error('AGGREGATE_INVALID'), {
          code: 'ANALYSIS_AGGREGATE_INVALID',
          detail: `deterministic final report failed coverage: ${(normalized.issues ?? []).map((item) => `${item.code}${item.params?.missing ? ` missing ${item.params.missing}` : ''}`).join(', ')}`,
          errors: normalized.issues,
          batches: job.batchTotal,
          splittable: false
        });
      }
      envelope = normalized.envelope;
      coverageResult = normalized.coverage;
    }
    const node = upsertAggregateNode(this.db, {
      id: `agg_${job.id}_0_0`,
      jobId: job.id,
      sessionId: job.sessionId,
      level: 0,
      nodeIndex: 0,
      sourceKind: 'final',
      sourceKeys,
      sourceHash,
      coveredBatches: allBatches,
      status: 'complete',
      digest: envelope,
      fallback,
      attempts,
      inputTokensEstimated: finalInputTokens,
      outputTokens: Number(usageTotal?.outputTokens ?? 0),
      usage: usageTotal,
      coverage: coverageResult,
      lastError: lastError
        ? {
          code: lastError.code ?? 'AGGREGATE_FINAL_INVALID',
          detail: String(lastError.detail ?? lastError.message ?? '').slice(0, 300)
        }
        : null,
      now: this.now()
    });
    this.logger?.info?.({
      event: 'ai.analysis.session.aggregate.final',
      sessionId,
      jobId: job.id,
      mode,
      batches: job.batchTotal,
      partialNodes: nodes.length,
      fallback,
      attempts,
      usage: usageTotal
    });
    try {
      await this.#importFinalEnvelope(context, job, envelope);
    } catch (error) {
      upsertAggregateNode(this.db, {
        id: node.id,
        jobId: job.id,
        sessionId: job.sessionId,
        level: 0,
        nodeIndex: 0,
        sourceKind: 'final',
        sourceKeys,
        sourceHash,
        coveredBatches: allBatches,
        status: 'failed',
        digest: envelope,
        fallback,
        attempts,
        inputTokensEstimated: finalInputTokens,
        outputTokens: Number(usageTotal?.outputTokens ?? 0),
        usage: usageTotal,
        coverage: coverageResult,
        lastError: {code: error?.code ?? 'AGGREGATE_IMPORT_FAILED'},
        now: this.now()
      });
      throw error;
    }
    this.#setRunning(sessionId, {
      sessionReportDone: true,
      stage: 'session_done',
      recovery: null,
      aggregateMode: mode,
      aggregateLevelCount: mode === 'hierarchical' ? Math.max(1, nodes[0]?.level ?? 1) : 1,
      aggregateFallback: fallback,
      lastProvider: provider.providerId,
      lastModel: provider.modelId,
      currentRequest: null
    });
    this.logger?.info?.({
      event: 'ai.analysis.session.aggregate',
      sessionId,
      jobId: job.id,
      batches: job.batchTotal,
      provider: provider.providerId,
      model: provider.modelId,
      partialNodes: nodes.length,
      fallback,
      aggregateOutputTokens: Number(usageTotal?.outputTokens ?? 0)
    });
    void node;
  }

  async #importFinalEnvelope(context, job, envelope) {
    const {sessionId} = context;
    this.#setRunning(sessionId, {stage: 'session_importing'});
    const assembled = assembleSessionAggregateAnswer({
      answer: envelope,
      manifest: this.#aggregateManifest(job)
    });
    if (!assembled.ok) {
      throw Object.assign(new Error('AGGREGATE_INVALID'), {
        code: 'ANALYSIS_AGGREGATE_INVALID',
        detail: (assembled.issues ?? []).map((item) => item.code).join(', ') || 'assembly failed',
        errors: assembled.issues
      });
    }
    const outcome = importAnalysisResult({
      db: this.db,
      text: JSON.stringify(assembled.result),
      source: 'api',
      now: this.now()
    });
    this.#setRunning(sessionId, {
      sessionReportDone: true,
      stage: 'session_done',
      recovery: null,
      currentRequest: null
    });
    return outcome;
  }

  #broadcasterGateKey(broadcasterId) {
    return String(broadcasterId ?? '__unscoped__');
  }

  /**
   * These errors mean long-term profiling cannot be created for this broadcast,
   * not that the session report failed. In a combined task the report is kept
   * and the memory half is visibly skipped with a stable reason.
   */
  #isSkippableMemoryError(error) {
    return [
      'ANALYSIS_MEMORY_NO_VIEWERS',
      'ANALYSIS_MEMORY_NO_BROADCASTER'
    ].includes(error?.code);
  }

  /** Serialize memory work per broadcaster, without imposing chronology.
   * Packages are created inside this gate. Transactions re-read live facts.
   */
  async #withBroadcasterMemoryGate(broadcasterId, sessionId, sessionStartedAt, task) {
    const key = this.#broadcasterGateKey(broadcasterId);
    const previous = this.memoryGates.get(key) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(task);
    const settled = current.catch(() => {});
    this.memoryGates.set(key, settled);
    try { return await current; }
    finally { if (this.memoryGates.get(key) === settled) this.memoryGates.delete(key); }
  }

  async runMemory(context) {
    const session = getSession(this.db, context.sessionId);
    if (!session) throw Object.assign(new Error('SESSION_NOT_FOUND'), {code: 'ANALYSIS_SESSION_NOT_FOUND'});
    return this.#withBroadcasterMemoryGate(session.broadcaster_id, context.sessionId, session.started_at,
      () => this.#runMemoryUngated(context));
  }

  async #runMemoryUngated(context) {
    const {sessionId, provider} = context;
    const entry = this.state.get(sessionId);
    const session = getSession(this.db, sessionId);
    if (!session) throw Object.assign(new Error('SESSION_NOT_FOUND'), {code: 'ANALYSIS_SESSION_NOT_FOUND'});
    const broadcasterId = session.broadcaster_id ?? session.broadcasterId ?? null;
    const sessionStartedAt = session.started_at ?? session.startedAt ?? null;
    if (!broadcasterId) {
      throw Object.assign(new Error('MEMORY_BROADCASTER_REQUIRED'), {
        code: 'ANALYSIS_MEMORY_NO_BROADCASTER',
        detail: 'session has no stable broadcaster id'
      });
    }
    const viewers = listSessionViewers(this.db, sessionId, {limit: 1000000});
    if (viewers.length === 0) {
      throw Object.assign(new Error('MEMORY_NO_VIEWERS'), {
        code: 'ANALYSIS_MEMORY_NO_VIEWERS',
        detail: 'identifiable viewers = 0'
      });
    }
    let job = entry?.memoryJobId ? getJob(this.db, entry.memoryJobId) : null;
    if (!job) {
      this.#setRunning(sessionId, {stage: 'packaging_memory'});
      const tokenBudget = resolveBatchInputTokens({
        configured: provider.batchInputTokens,
        contextLength: provider.contextLength,
        outputReserve: 6000
      });
      const created = await createViewerMemoryJob({
        db: this.db,
        sessionId,
        locale: entry?.locale ?? 'en',
        exportsDir: this.paths.exports,
        viewersPerBatch: memoryViewersPerBatch(provider),
        // Sparse audiences leave most of the configured input/output budget
        // unused at the preferred batch size; let the planner grow the batch
        // while the real limits (output budget, excerpt cap, content budget)
        // still hold.
        viewersPerBatchHard: this.memoryViewerCapHard,
        excerptCap: 600,
        providerConfigId: provider.configId ?? null,
        providerId: provider.providerId,
        regionId: provider.regionId ?? null,
        modelId: provider.modelId,
        pricingStatus: provider.pricingStatus,
        costEstimate: null,
        tokenBudget,
        contextLength: provider.contextLength,
        now: this.now()
      });
      if (!created) throw Object.assign(new Error('MEMORY_NO_VIEWERS'), {
        code: 'ANALYSIS_MEMORY_NO_VIEWERS',
        detail: 'memory job creation returned no viewers'
      });
      job = getJob(this.db, created.job.id);
      this.state.set(sessionId, {
        memoryJobId: job.id,
        batchTotal: job.batchTotal,
        batchesCompleted: 0,
        stage: 'memory_ready',
        inputBudgetTokens: created.job.inputBudgetTokens ?? tokenBudget,
        contentBudgetTokens: created.job.contentBudgetTokens ?? null,
        overheadTokens: created.job.overheadTokens ?? null,
        batchPlan: created.job.batchPlan ?? null,
        oversizedViewerCount: created.job.oversizedViewerCount ?? 0
      });
      this.logger?.info?.({
        event: 'ai.analysis.memory.packaged',
        sessionId,
        jobId: job.id,
        batches: job.batchTotal,
        viewers: created.job.memoryViewersTotal,
        inputBudgetTokens: created.job.inputBudgetTokens ?? tokenBudget,
        contentBudgetTokens: created.job.contentBudgetTokens ?? null,
        overheadTokens: created.job.overheadTokens ?? null,
        oversizedViewerCount: created.job.oversizedViewerCount ?? 0
      });
    }
    // Same rule as the session stage: the memory job's stored language wins on
    // resume. A memory job may legitimately differ from the session job.
    if (job.locale && this.state.get(sessionId)?.locale !== job.locale) {
      this.state.set(sessionId, {locale: job.locale});
    }
        const batches = listJobBatches(this.db, job.id);
        const assignedViewers = listJobMemoryViewers(this.db, job.id);
        // Pending/failed viewers are the only unit of work. The batch index is
        // the original planned batch; a saved split path further narrows it to
        // the exact child group. Successful viewers are never included, even
        // when their batch index is larger than a failed one.
        const pendingViewersByBatch = new Map();
        for (const viewer of assignedViewers) {
          if (viewer.status !== 'pending' && viewer.status !== 'failed') continue;
          const list = pendingViewersByBatch.get(viewer.batchIndex) ?? [];
          list.push(viewer);
          pendingViewersByBatch.set(viewer.batchIndex, list);
        }
        const pending = assignedViewers.length > 0
          ? batches.filter((batch) => (pendingViewersByBatch.get(batch.batchIndex)?.length ?? 0) > 0)
          : batches.filter((batch) => (
            !latestResultForScope(this.db, job.id, `batch:${batch.batchIndex}`)
          ));
        const total = job.batchTotal;
        let completed = total - pending.length;
        let active = 0;
        let outputFailureStreak = 0;
        this.#setRunning(sessionId, {
          stage: 'memory_analyzing',
          batchIndex: completed,
          batchTotal: total,
          batchesCompleted: completed,
          activeBatches: 0,
          currentSplitPath: null
        });
        await runPool(
          pending,
          Math.max(1, Math.min(provider.concurrency ?? 3, pending.length || 1)),
          async (batch, _index, workerSignal) => {
            if (workerSignal?.aborted) throw abortError();
            const pkg = getJobPackage(this.db, {
              jobId: job.id,
              stage: 'memory',
              batchIndex: batch.batchIndex
            });
            if (!pkg) throw Object.assign(new Error('PACKAGE_MISSING'), {code: 'ANALYSIS_PACKAGE_MISSING'});
            const files = readAnalysisPackage(join(this.paths.exports, pkg.file_name), MEMORY_FILES);
            const batchViewerRecords = pendingViewersByBatch.get(batch.batchIndex) ?? [];
            // With no assignment rows (legacy jobs) there is no subset to build:
            // the package itself is the whole work unit.
            const groups = batchViewerRecords.length > 0
              ? this.#memoryGroupsForBatch(batch.batchIndex, batchViewerRecords)
              : [{path: String(batch.batchIndex), depth: 0, viewerIds: null}];
            if (groups.length === 0) return;
            active += 1;
            this.#setRunning(sessionId, {
              stage: 'memory_analyzing',
              batchIndex: completed,
              batchTotal: total,
              batchesCompleted: completed,
              activeBatches: active,
              currentSplitPath: groups.some((group) => group.path.includes('.')) ? groups[0].path : null
            });
            const batchStartedAt = this.now();
            const viewerFailures = [];
            let importedCount = 0;
            const importChunk = (chunk) => {
              if (workerSignal?.aborted) throw abortError();
              // Each child answer is imported as soon as it validates. A crash
              // after a successful child must not discard paid, valid facts.
              const hasExistingResult = Boolean(latestResultForScope(
                this.db,
                job.id,
                `batch:${batch.batchIndex}`
              ));
              const outcome = importAnalysisResult({
                db: this.db,
                text: chunk.text,
                source: 'api',
                now: this.now(),
                viewerIds: chunk.viewerIds,
                createVersion: hasExistingResult,
                viewerFailures: chunk.viewerFailures ?? []
              });
              importedCount += 1;
              if (chunk.viewerFailures?.length > 0) viewerFailures.push(...chunk.viewerFailures);
              this.logger?.info?.({
                event: 'ai.analysis.memory.chunk',
                sessionId,
                jobId: job.id,
                batchIndex: batch.batchIndex,
                viewers: chunk.viewerIds?.length ?? 0,
                duplicate: outcome.duplicate,
                viewerFailures: chunk.viewerFailures?.length ?? 0
              });
            };
            try {
              for (const group of groups) {
                const prompt = buildMemoryPrompt(files, {
                  viewerIds: group.viewerIds,
                  structuredOutputs: this.#structuredOutputs(provider)
                });
                prompt.files = files;
                this.state.set(sessionId, {
                  stage: 'memory_analyzing',
                  batchIndex: completed,
                  batchTotal: total,
                  batchesCompleted: completed,
                  activeBatches: active,
                  currentSplitPath: group.path.includes('.') ? group.path : null,
                  lastProvider: provider.providerId,
                  lastModel: provider.modelId
                });
                await this.#generateMemoryGroup({
                  context: {...context, signal: workerSignal},
                  prompt,
                  batchIndex: batch.batchIndex,
                  stage: 'memory_analyzing',
                  depth: group.depth,
                  parentPath: group.path,
                  onChunk: importChunk
                });
              }
              // A planned batch only counts as complete when every viewer that
              // belongs to it is covered. Splitting therefore never inflates the
              // batch progress bar while viewers are still pending.
              const refreshed = listJobMemoryViewers(this.db, job.id, {batchIndex: batch.batchIndex});
              const batchComplete = refreshed.length > 0 && refreshed.every((viewer) => (
                !['pending', 'failed', 'missing_update'].includes(viewer.status)
              ));
              if (batchComplete) completed += 1;
              const batchMs = this.now() - batchStartedAt;
              const current = this.state.get(sessionId);
              const updated = getJob(this.db, job.id);
              this.state.set(sessionId, {
                stage: 'memory_batch_done',
                batchIndex: completed,
                batchTotal: total,
                batchesCompleted: completed,
                activeBatches: active,
                currentSplitPath: null,
                batchDurationMsTotal: Number(current?.batchDurationMsTotal ?? 0) + batchMs,
                batchSamples: Number(current?.batchSamples ?? 0) + 1,
                memoryDone: computeJobStatus(this.db, updated).complete
              });
              outputFailureStreak = 0;
              this.logger?.info?.({
                event: 'ai.analysis.memory.batch',
                sessionId,
                jobId: job.id,
                batchIndex: batch.batchIndex,
                provider: provider.providerId,
                model: provider.modelId,
                durationMs: batchMs,
                duplicate: importedCount > 1,
                chunks: importedCount,
                viewerFailures: viewerFailures.length
              });
              if (viewerFailures.length > 0) {
                const error = Object.assign(new Error('MEMORY_VIEWERS_REJECTED'), {
                  code: 'AI_IMPORT_INVALID',
                  details: {
                    errors: viewerFailures.flatMap((entry) => entry.errors)
                  },
                  viewerErrors: viewerFailures,
                  stage: 'validation',
                  jobId: job.id,
                  batchId: batch.batchId,
                  batchIndex: batch.batchIndex
                });
                throw error;
              }
            } catch (error) {
              if (isMemoryOutputFailure(error)) outputFailureStreak += 1;
              else if (!isBatchValidationFailure(error)) outputFailureStreak = 0;
              throw this.#recordBatchFailure(job, batch, 'memory_analyzing', error, sessionId);
            } finally {
              active = Math.max(0, active - 1);
              const current = this.state.get(sessionId);
              if (current?.status === 'running') {
                this.state.set(sessionId, {
                  activeBatches: active,
                  batchIndex: completed,
                  batchTotal: total,
                  batchesCompleted: completed
                });
              }
            }
          },
          context.signal,
          {
            shouldStop: (error) => {
              // A validation failure is local to its batch and must not stop
              // siblings. Output truncation/empty responses are also local, but
              // a run of them (broken provider) stops scheduling to bound cost.
              if (isBatchValidationFailure(error)) return false;
              if (isMemoryOutputFailure(error)) {
                return outputFailureStreak >= MAX_CONSECUTIVE_MEMORY_OUTPUT_FAILURES;
              }
              return true;
            }
          }
        );
        const updated = getJob(this.db, job.id);
        if (!updated || !computeJobStatus(this.db, updated).complete) {
          throw Object.assign(new Error('MEMORY_INCOMPLETE'), {
            code: 'ANALYSIS_INCOMPLETE',
            detail: 'some viewers are failed or pending; resume retries only those viewers'
          });
        }
        this.state.set(sessionId, {memoryDone: true, stage: 'memory_done'});
  }

  #memoryViewerIds(prompt) {
    if (Array.isArray(prompt?.viewerIds)) return prompt.viewerIds.map(String);
    return (prompt?.refs ?? []).map((entry) => String(entry.viewerId));
  }

  /**
   * Expected answer size from the *actual subset* in this prompt. The packaged
   * manifest value covers the planned batch, so it is only a fallback; a
   * recovery subset must be re-estimated or it would keep an oversized budget.
   */
  #memoryOutputEstimate(prompt) {
    const viewers = prompt?.memoryContext?.viewers ?? [];
    const byId = new Map(viewers.map((viewer) => [String(viewer.viewer_id), viewer]));
    let total = 0;
    for (const ref of prompt?.refs ?? []) {
      const viewer = byId.get(String(ref.viewerId));
      const existingFacts = Array.isArray(viewer?.memory?.facts) ? viewer.memory.facts.length : 0;
      const excerptCount = Array.isArray(ref.evidenceSeqs) ? ref.evidenceSeqs.length : 0;
      total += estimateMemoryViewerOutputTokens({excerptCount, existingFacts});
    }
    if (total > 0) return total;
    return Math.max(0, Number(prompt?.manifest?.batch_plan?.estimated_output_tokens) || 0);
  }

  #memoryOutputBudget(prompt, context, {bump = false} = {}) {
    return resolveMemoryOutputTokens({
      estimatedOutputTokens: this.#memoryOutputEstimate(prompt),
      inputTokens: prompt?.estimatedTokens ?? 0,
      contextLength: context?.provider?.contextLength ?? null,
      bump
    });
  }

  /**
   * The planned batch stays the unit of progress. Pending viewers may belong to
   * a persisted recovery sub-batch (`splitPath`, e.g. `12.1`); a restart must
   * reuse that exact partition instead of re-splitting or replaying siblings.
   */
  #memoryGroupsForBatch(batchIndex, viewers) {
    const list = (viewers ?? []).filter((entry) => entry?.viewerId);
    if (list.length === 0) return [];
    const hasSplit = list.some((entry) => entry.splitPath);
    if (!hasSplit) {
      return [{
        path: String(batchIndex),
        depth: 0,
        viewerIds: list.map((entry) => String(entry.viewerId))
      }];
    }
    const groups = new Map();
    for (const viewer of list) {
      const path = viewer.splitPath ? String(viewer.splitPath) : String(batchIndex);
      const group = groups.get(path) ?? [];
      group.push(String(viewer.viewerId));
      groups.set(path, group);
    }
    return [...groups.entries()]
      .sort(([left], [right]) => left.localeCompare(right, undefined, {numeric: true}))
      .map(([path, viewerIds]) => ({
        path,
        depth: Math.max(0, path.split('.').length - 1),
        viewerIds
      }));
  }

  #splitMemoryViewers(viewerIds) {
    const unique = [...new Set((viewerIds ?? []).map(String))];
    if (unique.length <= 1) return [unique, []];
    const middle = Math.ceil(unique.length / 2);
    return [unique.slice(0, middle), unique.slice(middle)];
  }

  /**
   * Generate one viewer group, with bounded recovery.
   *
   * Recovery ladder (each step changes the request, never repeats the same
   * oversized one):
   *   - empty 200 response: the request layer already retried once; if it is
   *     still empty, split the group when possible;
   *   - `length` truncation: split the group immediately (halves, max depth 2);
   *   - one remaining viewer: raise its answer budget once (capped), then stop
   *     with a precise truncation error and leave the viewer resumable.
   *
   * Successfully validated child answers are imported immediately through
   * `onChunk`, so a crash after one child never discards a paid, valid answer.
   */
  async #generateMemoryGroup({
    context,
    prompt,
    batchIndex,
    stage,
    depth = 0,
    parentPath = null,
    onChunk = null
  }) {
    const viewerIds = this.#memoryViewerIds(prompt);
    const path = parentPath ?? String(batchIndex ?? '1');
    try {
      const generated = await this.generateMemoryAnswer({
        context,
        prompt,
        batchIndex,
        stage
      });
      const chunk = {
        text: generated.text,
        viewerIds: generated.viewerIds ?? viewerIds,
        viewerFailures: generated.viewerFailures ?? [],
        finishReason: generated.finishReason ?? null,
        usage: generated.usage ?? null
      };
      if (onChunk) await onChunk(chunk);
      return {chunks: [chunk]};
    } catch (error) {
      if (context.signal?.aborted || isCanceledError(error)) throw error;
      if (!isMemoryOutputFailure(error)) throw error;
      const reason = isOutputTruncationError(error) ? 'length' : 'empty';
      this.#recordOutputRecovery(context, {
        batchIndex,
        stage,
        action: 'detected',
        reason,
        viewerCount: viewerIds.length,
        splitPath: path
      });
      if (viewerIds.length > 1 && depth < MAX_MEMORY_SPLIT_DEPTH) {
        const [left, right] = this.#splitMemoryViewers(viewerIds);
        if (left.length > 0 && right.length > 0) {
          const jobId = this.state.get(context.sessionId)?.memoryJobId ?? null;
          const leftPath = `${path}.1`;
          const rightPath = `${path}.2`;
          if (jobId) {
            // Persist before sending: a crash or a repeated Continue reuses this
            // mapping and only processes the still-pending child. Both sides are
            // written in one transaction so the mapping is never half-applied.
            setJobMemoryViewerSplits(this.db, jobId, [
              {viewerIds: left, splitPath: leftPath, reason},
              {viewerIds: right, splitPath: rightPath, reason}
            ]);
          }
          this.#recordOutputRecovery(context, {
            batchIndex,
            stage,
            action: 'split',
            reason,
            viewerCount: viewerIds.length,
            childCount: 2,
            splitPath: path
          });
          const chunks = [];
          for (const [group, childPath] of [[left, leftPath], [right, rightPath]]) {
            const childPrompt = buildMemoryPrompt(prompt.files, {
              viewerIds: group,
              structuredOutputs: prompt.structuredOutputs === true
            });
            childPrompt.files = prompt.files;
            const result = await this.#generateMemoryGroup({
              context,
              prompt: childPrompt,
              batchIndex,
              stage,
              depth: depth + 1,
              parentPath: childPath,
              onChunk
            });
            chunks.push(...result.chunks);
          }
          return {chunks};
        }
      }
      if (viewerIds.length <= 1 && isOutputTruncationError(error)) {
        // No smaller group is left. One budget bump is the only bounded change
        // that can preserve the viewer's answer; it is never repeated.
        this.#recordOutputRecovery(context, {
          batchIndex,
          stage,
          action: 'budget-bump',
          reason: 'length',
          viewerCount: viewerIds.length,
          splitPath: path
        });
        const generated = await this.generateMemoryAnswer({
          context,
          prompt,
          batchIndex,
          stage,
          outputTokens: this.#memoryOutputBudget(prompt, context, {bump: true})
        });
        const chunk = {
          text: generated.text,
          viewerIds: generated.viewerIds ?? viewerIds,
          viewerFailures: generated.viewerFailures ?? [],
          finishReason: generated.finishReason ?? null,
          usage: generated.usage ?? null
        };
        if (onChunk) await onChunk(chunk);
        return {chunks: [chunk]};
      }
      // Attach the viewer-specific context so the console and recovery object
      // can explain exactly what remains without showing any chat text.
      error.batchIndex = error.batchIndex ?? batchIndex;
      error.splitPath = path;
      error.viewerCount = viewerIds.length;
      error.outputTruncated = isOutputTruncationError(error);
      throw error;
    }
  }

  async generateMemoryAnswer({context, prompt, batchIndex = null, stage = 'memory_analyzing', outputTokens = null}) {
    const entry = this.state.get(context.sessionId);
    const jobId = entry?.memoryJobId ?? null;
    const batchId = prompt.manifest?.batch?.batch_id ?? null;
    const answerTokens = Number.isFinite(Number(outputTokens)) && Number(outputTokens) > 0
      ? Math.max(256, Number(outputTokens))
      : this.#memoryOutputBudget(prompt, context);
    const budgetFor = (sourcePrompt) => resolveOutputTokens({
      desired: answerTokens,
      inputTokens: sourcePrompt?.estimatedTokens ?? 0,
      contextLength: context.provider?.contextLength ?? null
    });
    const missingIssues = (missing) => (missing ?? []).map((ref) => ({
      path: 'viewers',
      code: 'MEMORY_VIEWER_UPDATE_MISSING',
      params: {ref}
    }));
    const invalidAnswer = (errors, message) => Object.assign(new Error(message ?? 'MEMORY_IMPORT_INVALID'), {
      code: 'AI_IMPORT_INVALID',
      details: {errors},
      stage: 'validation',
      jobId,
      batchId,
      batchIndex
    });
    /**
     * One answer is only usable after BOTH steps:
     *   1. compact refs assemble to program-owned stable ids;
     *   2. the assembled Schema 1.3.0 result passes the ordinary importer
     *      validation (schema, identity, evidence ownership, coverage, enums).
     * A complete ref list is not proof of a valid answer.
     */
    const promptViewerIds = prompt.viewerIds ?? prompt.refs.map((entry) => entry.viewerId);
    const evaluate = (content, sourcePrompt = prompt) => {
      const answer = extractJsonObject(content);
      if (!answer) {
        return {
          assembled: {ok: false, issues: [{path: '', code: 'AUTO_INVALID_JSON'}], missing: [], ignoredFields: []},
          validation: {ok: false, errors: [{path: '', code: 'AUTO_INVALID_JSON'}]}
        };
      }
      const assembled = assembleMemoryCompact({
        answer,
        manifest: sourcePrompt.manifest,
        refs: sourcePrompt.refs
      });
      if (assembled.ignoredFields?.length > 0) {
        // Field names only. This proves the model tried to contribute identity
        // data without ever logging its value or the raw answer.
        this.logger?.warn?.({
          event: 'ai.analysis.memory.identity_fields_ignored',
          sessionId: context.sessionId,
          jobId,
          batchIndex,
          fields: assembled.ignoredFields
        });
      }
      if (!assembled.ok) {
        return {
          assembled,
          validation: {
            ok: false,
            errors: [...(assembled.issues ?? []), ...missingIssues(assembled.missing)]
          }
        };
      }
      return {
        assembled,
        validation: this.validate(JSON.stringify(assembled.result), {
          viewerIds: sourcePrompt.viewerIds ?? sourcePrompt.refs.map((entry) => entry.viewerId)
        })
      };
    };

    // A target prompt only covers a subset of the original batch. Evaluating it
    // against the full ref list would always report the other viewers missing,
    // which is the P0 regression this path exists to prevent.
    const subsetPrompt = (refs) => ({
      ...prompt,
      refs,
      viewerIds: refs.map((entry) => entry.viewerId)
    });
    const updatesOf = (evaluation) => evaluation?.validation?.sanitized?.viewer_memory_updates ?? [];

    /**
     * Assemble+validate an answer against only the refs it is allowed to cover.
     *
     * If the whole subset is valid it is kept as-is. If only some viewers are
     * invalid, the same strict viewer-scoped salvage used by the ordinary
     * repair path keeps the valid ones and reports the rest. A global issue
     * (duplicate/unknown ref, protocol error) never yields a partial import.
     */
    const collectValidSubset = (content, refs) => {
      if (!Array.isArray(refs) || refs.length === 0) {
        return {updates: [], failures: [], errors: [], result: null};
      }
      const evaluation = evaluate(content, subsetPrompt(refs));
      if (evaluation.validation.ok) {
        return {
          updates: updatesOf(evaluation),
          failures: [],
          errors: [],
          result: evaluation.validation.sanitized
        };
      }
      if (evaluation.assembled?.ok) {
        const salvaged = this.#salvageMemoryViewers(evaluation.assembled, evaluation.validation);
        if (salvaged) {
          let result = null;
          try {
            result = JSON.parse(salvaged.text);
          } catch {
            result = null;
          }
          return {
            updates: salvaged.validUpdates,
            failures: salvaged.viewerFailures,
            errors: [],
            result
          };
        }
      }
      return {updates: [], failures: [], errors: evaluation.validation.errors ?? [], result: null};
    };

    const generated = await this.requestOnce({
      context,
      prompt,
      kind: 'memory',
      batchIndex,
      stage,
      outputTokens: budgetFor(prompt)
    });
    this.#assertUsableOutput(generated, {context, kind: 'memory', batchIndex, stage});
    let evaluated = evaluate(generated.content);
    if (evaluated.validation.ok) {
      return {
        ...generated,
        text: JSON.stringify(evaluated.validation.sanitized),
        viewerIds: promptViewerIds,
        viewerFailures: []
      };
    }
    this.#recordOutputRejected(context, {
      code: (evaluated.validation.errors ?? [])[0]?.code ?? 'AI_IMPORT_INVALID',
      kind: 'memory',
      batchIndex,
      stage,
      finishReason: generated.finishReason ?? null
    });

    // Exactly one bounded repair request, whether the first answer had missing
    // refs, unknown fields, illegal enums or invalid evidence. If it still
    // fails, the batch stops and stays resumable; nothing invalid is imported.
    const outputBudget = budgetFor(prompt);
    const repairLimit = this.#maxRequestInputTokens(context.provider, outputBudget);
    const errorsForRepair = evaluated.validation.errors ?? [];
    const onlyMissingRefs = !evaluated.assembled.ok
      && (evaluated.assembled.issues ?? []).length === 0
      && (evaluated.assembled.missing ?? []).length > 0;
    let repairPrompt;
    if (onlyMissingRefs) {
      // Targeted supplement: only the missing viewers and their excerpts, not a
      // copy of the whole batch.
      repairPrompt = buildTargetedMemoryPrompt({
        prompt,
        missingRefs: evaluated.assembled.missing
      });
    } else {
      const repair = buildRepairMessages({
        prompt,
        previousText: generated.content,
        errors: errorsForRepair,
        locale: prompt.locale,
        maxInputTokens: repairLimit
      });
      if (repair.truncated) {
        this.logger?.warn?.({
          event: 'ai.repair.truncated',
          sessionId: context.sessionId,
          kind: 'memory-repair',
          batchIndex,
          previousChars: repair.previousChars,
          inputLimit: repairLimit
        });
      }
      if (repair.estimatedInputTokens > repairLimit) {
        throw Object.assign(new Error('REPAIR_TOO_LARGE'), {
          code: 'ANALYSIS_REPAIR_TOO_LARGE',
          detail: `estimated ${repair.estimatedInputTokens} input tokens, limit ${repairLimit}`,
          estimatedTokens: repair.estimatedInputTokens,
          limit: repairLimit,
          stage: 'validation',
          jobId,
          batchId,
          batchIndex
        });
      }
      repairPrompt = {
        ...prompt,
        messages: repair.messages,
        estimatedTokens: repair.estimatedInputTokens
      };
    }
    this.logger?.info?.({
      event: 'ai.analysis.memory.repair',
      sessionId: context.sessionId,
      jobId,
      batchIndex,
      targeted: onlyMissingRefs,
      errorCodes: errorsForRepair.slice(0, 8).map((item) => item.code)
    });

    if (onlyMissingRefs) {
      const missingRefs = [...new Set((evaluated.assembled.missing ?? []).map(Number))]
        .filter((ref) => Number.isInteger(ref))
        .sort((left, right) => left - right);
      const missingEntries = prompt.refs.filter((entry) => missingRefs.includes(entry.ref));
      const supplementErrors = [];
      let supplementResponse = null;
      let supplementFailure = null;
      let outputUsable = false;
      if (repairPrompt.estimatedTokens > repairLimit) {
        // The missing subset now includes its excerpts. Never send a request
        // larger than the same bounded input limit used for the original batch;
        // keep the first answer and leave the missing viewers resumable.
        supplementFailure = Object.assign(new Error('SUPPLEMENT_TOO_LARGE'), {
          code: 'ANALYSIS_REPAIR_TOO_LARGE',
          detail: `estimated ${repairPrompt.estimatedTokens} input tokens, limit ${repairLimit}`,
          stage: 'validation',
          jobId,
          batchId,
          batchIndex
        });
        this.logger?.warn?.({
          event: 'ai.analysis.memory.supplement.too_large',
          sessionId: context.sessionId,
          jobId,
          batchIndex,
          estimatedTokens: repairPrompt.estimatedTokens,
          limit: repairLimit
        });
      }
      try {
        if (!supplementFailure) {
          supplementResponse = await this.requestOnce({
            context,
            prompt: repairPrompt,
            kind: 'memory-repair',
            batchIndex,
            stage,
            outputTokens: Math.min(3000, budgetFor(repairPrompt))
          });
          outputUsable = true;
          this.#assertUsableOutput(supplementResponse, {context, kind: 'memory-repair', batchIndex, stage});
        }
      } catch (error) {
        if (context.signal?.aborted || isCanceledError(error)) throw error;
        supplementFailure = error;
        // `#assertUsableOutput` records its own rejection; a response that
        // never reached it (empty/truncated at the adapter) is recorded here so
        // the console still shows an output failure rather than a silent one.
        if (!outputUsable && isMemoryOutputFailure(error)) {
          this.#recordOutputRejected(context, {
            code: error?.code ?? 'AI_IMPORT_INVALID',
            kind: 'memory-repair',
            batchIndex,
            stage,
            finishReason: error?.finishReason ?? null
          });
        }
        this.logger?.warn?.({
          event: 'ai.analysis.memory.supplement.failed',
          sessionId: context.sessionId,
          jobId,
          batchIndex,
          code: error?.code ?? 'UNKNOWN'
        });
      }

      let supplementEvaluation = null;
      if (supplementResponse) {
        // The supplement schema only permits the missing refs. Validate it
        // against that same subset; the first answer is merged afterwards.
        supplementEvaluation = evaluate(supplementResponse.content, subsetPrompt(missingEntries));
        if (!supplementEvaluation.validation.ok) {
          supplementErrors.push(...(supplementEvaluation.validation.errors ?? []));
          this.#recordOutputRejected(context, {
            code: supplementErrors[0]?.code ?? 'AI_IMPORT_INVALID',
            kind: 'memory-repair',
            batchIndex,
            stage,
            finishReason: supplementResponse.finishReason ?? null
          });
        }
      }

      // Fast path, and the exact case the audit reproduced: first answer is
      // valid except for missing refs, supplement covers every missing ref.
      // Merge the two raw compact answers before the ordinary full validation,
      // never evaluate the supplement as a standalone full-batch answer.
      if (supplementResponse && supplementEvaluation?.validation.ok) {
        const firstAnswer = extractJsonObject(generated.content);
        const supplementAnswer = extractJsonObject(supplementResponse.content);
        if (firstAnswer && supplementAnswer) {
          const merged = mergeMemorySupplement({
            answer: firstAnswer,
            supplement: supplementAnswer,
            refs: prompt.refs,
            missingRefs
          });
          if (merged.ok) {
            const mergedEvaluation = evaluate(JSON.stringify(merged.answer), prompt);
            if (mergedEvaluation.validation.ok) {
              this.logger?.info?.({
                event: 'ai.analysis.memory.supplement.merged',
                sessionId: context.sessionId,
                jobId,
                batchIndex,
                viewers: promptViewerIds.length
              });
              return {
                ...supplementResponse,
                text: JSON.stringify(mergedEvaluation.validation.sanitized),
                viewerIds: promptViewerIds,
                viewerFailures: []
              };
            }
            supplementErrors.push(...(mergedEvaluation.validation.errors ?? []));
          } else {
            supplementErrors.push(...(merged.issues ?? []));
          }
        }
      }

      // Bounded fallback: keep every viewer that is individually valid in
      // either answer. A failed/partial/foreign supplement must never discard
      // the valid part of the first answer that was already paid for.
      const firstRefs = prompt.refs.filter((entry) => !missingRefs.includes(entry.ref));
      const firstPart = collectValidSubset(generated.content, firstRefs);
      const supplementAnswer = supplementResponse ? extractJsonObject(supplementResponse.content) : null;
      const reportedRefs = new Set((supplementAnswer?.viewers ?? []).map((entry) => Number(entry?.ref)));
      const supplementRefs = missingEntries.filter((entry) => reportedRefs.has(entry.ref));
      const supplementPart = collectValidSubset(supplementResponse?.content, supplementRefs);
      const mergedUpdates = new Map();
      for (const update of firstPart.updates) {
        if (update?.viewer_id) mergedUpdates.set(String(update.viewer_id), update);
      }
      for (const update of supplementPart.updates) {
        if (update?.viewer_id && !mergedUpdates.has(String(update.viewer_id))) {
          mergedUpdates.set(String(update.viewer_id), update);
        }
      }
      const coveredIds = promptViewerIds.filter((viewerId) => mergedUpdates.has(String(viewerId)));
      const baseResult = firstPart.result ?? supplementPart.result;
      if (baseResult && coveredIds.length > 0) {
        const combined = {
          ...baseResult,
          viewer_memory_updates: coveredIds.map((viewerId) => mergedUpdates.get(String(viewerId)))
        };
        const combinedValidation = this.validate(JSON.stringify(combined), {viewerIds: coveredIds});
        if (combinedValidation.ok) {
          const knownFailures = [...firstPart.failures, ...supplementPart.failures];
          const supplementCode = supplementFailure?.code ?? supplementErrors[0]?.code ?? null;
          const viewerFailures = prompt.refs
            .filter((entry) => !mergedUpdates.has(String(entry.viewerId)))
            .map((entry) => {
              const known = knownFailures.find((item) => String(item.viewerId) === String(entry.viewerId));
              const errors = Array.isArray(known?.errors) && known.errors.length > 0
                ? [...known.errors]
                : [];
              if (!errors.some((item) => item.code === 'MEMORY_VIEWER_UPDATE_MISSING')) {
                errors.push({path: 'viewers', code: 'MEMORY_VIEWER_UPDATE_MISSING', params: {ref: entry.ref}});
              }
              if (supplementCode && !errors.some((item) => item.code === supplementCode)) {
                errors.push({path: 'supplement', code: supplementCode, params: null});
              }
              return {viewerId: entry.viewerId, errors};
            });
          this.logger?.warn?.({
            event: 'ai.analysis.memory.supplement.partial',
            sessionId: context.sessionId,
            jobId,
            batchIndex,
            validViewers: coveredIds.length,
            failedViewers: viewerFailures.length,
            supplementCode: supplementFailure?.code ?? null,
            errorCodes: supplementErrors.slice(0, 8).map((item) => item.code)
          });
          return {
            ...(supplementResponse ?? generated),
            text: JSON.stringify(combinedValidation.sanitized),
            viewerIds: coveredIds,
            viewerFailures
          };
        }
        supplementErrors.push(...(combinedValidation.errors ?? []));
      }

      // Nothing from either answer can be imported safely. A provider failure
      // is rethrown unchanged so its real recovery action is preserved; an
      // invalid/partial supplement keeps the ordinary memory failure semantics
      // (and may still be split by the caller).
      if (supplementFailure) throw supplementFailure;
      throw invalidAnswer(
        supplementErrors.length > 0 ? supplementErrors : (evaluated.validation.errors ?? []),
        'memory supplement did not produce a complete compact answer'
      );
    }

    const repaired = await this.requestOnce({
      context,
      prompt: repairPrompt,
      kind: 'memory-repair',
      batchIndex,
      stage,
      outputTokens: onlyMissingRefs
        ? Math.min(3000, budgetFor(repairPrompt))
        : outputBudget
    });
    this.#assertUsableOutput(repaired, {context, kind: 'memory-repair', batchIndex, stage});
    evaluated = evaluate(repaired.content);
    if (!evaluated.assembled.ok) {
      this.#recordOutputRejected(context, {
        code: (evaluated.validation.errors ?? [])[0]?.code ?? 'AI_IMPORT_INVALID',
        kind: 'memory-repair',
        batchIndex,
        stage,
        finishReason: repaired.finishReason ?? null
      });
      throw invalidAnswer(
        evaluated.validation.errors,
        'memory repair did not produce a complete compact answer'
      );
    }
    if (!evaluated.validation.ok) {
      this.#recordOutputRejected(context, {
        code: (evaluated.validation.errors ?? [])[0]?.code ?? 'AI_IMPORT_INVALID',
        kind: 'memory-repair',
        batchIndex,
        stage,
        finishReason: repaired.finishReason ?? null
      });
      // One repair is spent. Instead of discarding the whole batch, salvage the
      // viewers whose updates are complete and valid, and keep only the truly
      // invalid viewers for a later targeted resume.
      const salvaged = this.#salvageMemoryViewers(evaluated.assembled, evaluated.validation);
      if (salvaged) {
        this.logger?.warn?.({
          event: 'ai.analysis.memory.partial',
          sessionId: context.sessionId,
          jobId,
          batchIndex,
          validViewers: salvaged.viewerIds.length,
          failedViewers: salvaged.viewerFailures.length,
          errorCodes: salvaged.viewerFailures
            .flatMap((entry) => entry.errors)
            .slice(0, 8)
            .map((item) => item.code)
        });
        // One bounded viewer-scoped repair: only the rejected viewers and their
        // own evidence are sent. If it fails, the already validated viewers are
        // still imported and the rejected ones remain resumable.
        if (prompt.files && salvaged.viewerFailures.length > 0) {
          const failedIds = salvaged.viewerFailures.map((entry) => entry.viewerId);
          try {
            const targetedPrompt = buildMemoryPrompt(prompt.files, {
              viewerIds: failedIds,
              structuredOutputs: prompt.structuredOutputs === true
            });
            const targeted = await this.requestOnce({
              context,
              prompt: targetedPrompt,
              kind: 'memory-viewer-repair',
              batchIndex,
              stage,
              outputTokens: Math.min(4000, budgetFor(targetedPrompt))
            });
            this.#assertUsableOutput(targeted);
            const targetedEvaluation = evaluate(targeted.content, targetedPrompt);
            if (targetedEvaluation.validation.ok) {
              const recovered = targetedEvaluation.validation.sanitized.viewer_memory_updates ?? [];
              const merged = {
                ...evaluated.assembled.result,
                viewer_memory_updates: [...salvaged.validUpdates, ...recovered]
              };
              const mergedValidation = this.validate(JSON.stringify(merged), {
                viewerIds: promptViewerIds
              });
              if (mergedValidation.ok) {
                this.logger?.info?.({
                  event: 'ai.analysis.memory.viewer_repair',
                  sessionId: context.sessionId,
                  jobId,
                  batchIndex,
                  recoveredViewers: recovered.length
                });
                return {
                  ...targeted,
                  text: JSON.stringify(mergedValidation.sanitized),
                  viewerIds: promptViewerIds,
                  viewerFailures: []
                };
              }
            }
            this.logger?.warn?.({
              event: 'ai.analysis.memory.viewer_repair',
              sessionId: context.sessionId,
              jobId,
              batchIndex,
              recoveredViewers: 0,
              errorCodes: (targetedEvaluation.validation.errors ?? [])
                .slice(0, 8)
                .map((item) => item.code)
            });
          } catch (error) {
            if (context.signal?.aborted || isCanceledError(error)) throw error;
            this.logger?.warn?.({
              event: 'ai.analysis.memory.viewer_repair.failed',
              sessionId: context.sessionId,
              jobId,
              batchIndex,
              code: error?.code ?? 'UNKNOWN'
            });
          }
        }
        return {...repaired, ...salvaged};
      }
      throw invalidAnswer(evaluated.validation.errors, 'memory repair failed validation');
    }
    return {
      ...repaired,
      text: JSON.stringify(evaluated.validation.sanitized),
      viewerIds: promptViewerIds,
      viewerFailures: []
    };
  }

  /**
   * Split a repaired answer into valid and invalid viewers.
   *
   * This is deliberately strict: it only runs when every reported error is
   * scoped to one `viewer_memory_updates[i]` entry, the remaining subset passes
   * the same full validator again, and at least one viewer remains. Global
   * protocol/schema/coverage errors never fall back to partial import.
   */
  #salvageMemoryViewers(assembled, validation) {
    const updates = Array.isArray(assembled?.result?.viewer_memory_updates)
      ? assembled.result.viewer_memory_updates
      : [];
    const errors = Array.isArray(validation?.errors) ? validation.errors : [];
    if (updates.length === 0 || errors.length === 0) return null;
    const byIndex = new Map();
    for (const error of errors) {
      const match = /^viewer_memory_updates\[(\d+)\]/.exec(String(error?.path ?? ''));
      if (!match) return null; // global error: do not create a partial batch
      const index = Number(match[1]);
      if (!Number.isInteger(index) || index < 0 || index >= updates.length) return null;
      const list = byIndex.get(index) ?? [];
      list.push(error);
      byIndex.set(index, list);
    }
    const validUpdates = updates.filter((_entry, index) => !byIndex.has(index));
    if (validUpdates.length === 0 || byIndex.size === 0) return null;
    const validViewerIds = validUpdates.map((entry) => entry.viewer_id).filter(Boolean);
    if (validViewerIds.length !== validUpdates.length) return null;
    const subset = {...assembled.result, viewer_memory_updates: validUpdates};
    const subsetValidation = this.validate(JSON.stringify(subset), {viewerIds: validViewerIds});
    if (!subsetValidation.ok) return null;
    const viewerFailures = [...byIndex.entries()].map(([index, viewerErrors]) => ({
      viewerId: updates[index]?.viewer_id ?? null,
      errors: viewerErrors.map((error) => ({
        path: error.path,
        code: error.code,
        params: error.params ?? null
      }))
    })).filter((entry) => entry.viewerId);
    if (viewerFailures.length === 0) return null;
    return {
      text: JSON.stringify(subsetValidation.sanitized),
      viewerIds: validViewerIds,
      viewerFailures,
      validUpdates
    };
  }

  #assertUsableOutput(generated, {context = null, kind = null, batchIndex = null, stage = null} = {}) {
    if (generated?.finishReason === 'length') {
      const error = Object.assign(new Error('OUTPUT_TRUNCATED'), {
        code: 'AUTO_OUTPUT_TRUNCATED',
        detail: 'finish-reason-length',
        kind: ERROR_KIND.INVALID_RESPONSE,
        finishReason: 'length'
      });
      if (context) {
        this.#recordOutputRejected(context, {
          code: error.code,
          kind,
          batchIndex,
          stage,
          finishReason: 'length'
        });
      }
      throw error;
    }
    if (looksDegenerate(generated?.content)) {
      const error = Object.assign(new Error('OUTPUT_DEGENERATED'), {
        code: 'AUTO_OUTPUT_DEGENERATED',
        detail: 'repeated-structure',
        kind: ERROR_KIND.INVALID_RESPONSE,
        finishReason: generated?.finishReason ?? null
      });
      if (context) {
        this.#recordOutputRejected(context, {
          code: error.code,
          kind,
          batchIndex,
          stage,
          finishReason: generated?.finishReason ?? null
        });
      }
      throw error;
    }
  }

  async requestWithRepair({
    context,
    prompt,
    kind,
    batchIndex = null,
    stage = null,
    outputTokens = 8000,
    evaluate = null
  }) {
    const evaluateAnswer = evaluate ?? ((text, sourcePrompt) => this.evaluateSessionAnswer(text, sourcePrompt));
    const budget = {used: 0};
    let generated = await this.requestOnce({context, prompt, kind, batchIndex, stage, outputTokens, budget});
    // A length-truncated or degenerate answer must not trigger a second copy of
    // the same large request: that was the original 3脳 timeout/cost failure.
    this.#assertUsableOutput(generated, {context, kind, batchIndex, stage});
    let evaluation = evaluateAnswer(generated.content, prompt);
    if (evaluation.ok) return {...generated, text: JSON.stringify(evaluation.sanitized)};
    this.#recordOutputRejected(context, {
      code: (evaluation.errors ?? [])[0]?.code ?? 'AUTO_SCHEMA_INVALID',
      kind,
      batchIndex,
      stage,
      finishReason: generated.finishReason ?? null
    });
    const repairLimit = this.#maxRequestInputTokens(context.provider, outputTokens);
    const repair = buildRepairMessages({
      prompt,
      previousText: generated.content,
      errors: evaluation.errors,
      locale: prompt.locale,
      maxInputTokens: repairLimit
    });
    if (repair.truncated) {
      this.logger?.warn?.({
        event: 'ai.repair.truncated',
        sessionId: context.sessionId,
        kind,
        batchIndex,
        previousChars: repair.previousChars,
        inputLimit: repairLimit
      });
    }
    if (repair.estimatedInputTokens > repairLimit) {
      throw Object.assign(new Error('REPAIR_TOO_LARGE'), {
        code: 'ANALYSIS_REPAIR_TOO_LARGE',
        detail: `estimated ${repair.estimatedInputTokens} input tokens, limit ${repairLimit}`,
        estimatedTokens: repair.estimatedInputTokens,
        limit: repairLimit
      });
    }
    generated = await this.requestOnce({
      context,
      prompt: {...prompt, messages: repair.messages, estimatedTokens: repair.estimatedInputTokens},
      kind: `${kind}-repair`,
      batchIndex,
      stage,
      outputTokens,
      budget
    });
    this.#assertUsableOutput(generated, {context, kind, batchIndex, stage});
    evaluation = evaluateAnswer(generated.content, prompt);
    if (!evaluation.ok) {
      this.#recordOutputRejected(context, {
        code: (evaluation.errors ?? [])[0]?.code ?? 'AUTO_SCHEMA_INVALID',
        kind,
        batchIndex,
        stage,
        finishReason: generated.finishReason ?? null
      });
      throw Object.assign(new Error('SCHEMA_INVALID'), {
        code: 'AUTO_SCHEMA_INVALID',
        detail: (evaluation.errors ?? []).slice(0, 3)
          .map((error) => `${error.path || '(root)'}:${error.code}`)
          .join(', ') || 'validation failed',
        finishReason: generated.finishReason ?? null
      });
    }
    return {...generated, text: JSON.stringify(evaluation.sanitized)};
  }

  /**
   * Session answers must go through the local assembler before the Schema 1.3
   * validator. Models frequently omit protocol/job/task/session IDs; those are
   * not semantic output and must never be required from the model.
   */
  evaluateSessionAnswer(text, prompt) {
    const object = extractJsonObject(text);
    if (!object) {
      return {
        ok: false,
        errors: [{path: '', code: 'AUTO_INVALID_JSON'}]
      };
    }
    const assembled = assembleSessionAnswer({answer: object, manifest: prompt.manifest});
    if (!assembled.ok) {
      return {ok: false, errors: assembled.issues};
    }
    const validation = this.validate(JSON.stringify(assembled.result));
    if (!validation.ok) {
      return {ok: false, errors: validation.errors ?? []};
    }
    return {
      ok: true,
      sanitized: validation.sanitized,
      errors: []
    };
  }

  evaluateSessionAggregateAnswer(text, prompt) {
    const object = extractJsonObject(text);
    if (!object) {
      return {ok: false, errors: [{path: '', code: 'AUTO_INVALID_JSON'}]};
    }
    const assembled = assembleSessionAggregateAnswer({answer: object, manifest: prompt.manifest});
    if (!assembled.ok) return {ok: false, errors: assembled.issues};
    const validation = this.validate(JSON.stringify(assembled.result));
    if (!validation.ok) return {ok: false, errors: validation.errors ?? []};
    return {ok: true, sanitized: validation.sanitized, errors: []};
  }

  validate(text, options = {}) {
    try {
      return validateAnalysisImport({db: this.db, text, source: 'api', now: this.now(), ...options});
    } catch (error) {
      return {ok: false, errors: [{path: '', code: error?.code ?? 'VALIDATION_FAILED'}]};
    }
  }

  #isStreamUnsupported(error) {
    if (!error || error.kind !== ERROR_KIND.CLIENT) return false;
    if (![400, 404, 415, 422].includes(Number(error.status))) return false;
    return /stream|sse|chunk|stream_options/i.test(String(error.detail ?? ''));
  }

  /**
   * A provider rejected the requested JSON output format (or the schema itself)
   * on a real analysis request. This is a compatibility condition, not a task
   * failure: the same answer contract can be delivered through the prompt. Only
   * 400/422 responses whose provider message points at `response_format` /
   * `json_schema` / `structured outputs` qualify, so an unrelated parameter
   * error (or a generic "schema" message) is not silently retried.
   */
  #isResponseFormatUnsupported(error) {
    if (!error || error.kind !== ERROR_KIND.CLIENT) return false;
    if (![400, 422].includes(Number(error.status))) return false;
    return /response_?format|json_schema|json_object|structured_?outputs?/i
      .test(String(error.detail ?? ''));
  }

  #retryingStage(kind, fallback) {
    if (kind === 'session-aggregate' || String(kind).startsWith('session-aggregate-l')) {
      return 'session_aggregating';
    }
    if (kind.startsWith('memory')) return 'memory_analyzing';
    if (kind.startsWith('session')) return 'session_analyzing';
    return fallback ?? 'running';
  }

  async requestOnce({
    context,
    prompt,
    kind,
    batchIndex = null,
    stage = null,
    outputTokens = 8000,
    budget = {used: 0}
  }) {
    const {provider, signal} = context;
    const scheduler = this.#schedulerFor(provider);
    await this.#ensureSafeProviderUrl(provider);
    // One stable provider conversation id per child job. The job row survives
    // pause, restart and Resume, so batches, aggregate merges, repairs and
    // automatic retries of the same task reuse one id, while different tasks
    // (session report vs. long-term profiles, or another broadcast) stay apart.
    const stateEntry = this.state.get(context.sessionId);
    const jobId = jobIdForRequestKind(stateEntry, kind);
    const providerSession = jobId
      ? providerSessionId('job', jobId)
      : providerSessionId('task', context.sessionId, kind);
    const answerTokens = Math.max(256, Number(outputTokens) || 8000);
    const estimatedInputTokens = Math.max(0, Number(prompt?.estimatedTokens) || 0);
    const maxCompletionTokens = resolveMaxCompletionTokens({
      providerId: provider.providerId,
      modelId: provider.modelId,
      answerTokens,
      estimatedInputTokens,
      contextLength: provider.contextLength
    });

    const sessionRequest = kind.startsWith('session');
    const maxAttempts = Math.min(sessionRequest ? 6 : 3, budget.used + this.maxRetries + 1);
    let attempt = budget.used;
    let lastError = null;
    let fallbackUsed = false;
    // Response-format negotiation. `json_schema` is only used after the
    // capability test verified it, but a provider route can still reject the
    // large LiveMemory schema. A bounded downgrade keeps the job alive: the
    // schema moves back into the prompt and the request is retried once.
    const unstructuredFormat = provider.providerId === 'plamo' ? 'none' : 'json_object';
    let responseFormat = prompt.answerSchema
      ? (provider.supportsStructuredOutputs ? 'json_schema' : unstructuredFormat)
      : 'none';
    let requestMessages = prompt.messages;
    if (attempt >= maxAttempts) throw Object.assign(new Error('AUTO_SCHEMA_INVALID'), {code: 'AUTO_SCHEMA_INVALID'});
    for (; attempt < maxAttempts; attempt++) {
      budget.used = attempt + 1;
      if (signal.aborted) throw abortError();
      // The task deadline never shortens an attempt that has already started.
      // A single request is bounded only by its own header/idle timeout, so an
      // active stream can finish and be saved.
      const effectiveTimeout = provider.timeoutMs;
      const idleTimeout = Math.max(10000, Math.min(this.idleTimeoutMs, effectiveTimeout));
      const streaming = provider.responseMode !== 'non_streaming';
      const mode = streaming ? 'streaming' : 'non_streaming';
      const startedAt = this.now();
      this.#beginRequest(context, {
        kind,
        batchIndex,
        attempt: attempt + 1,
        maxAttempts,
        mode,
        timeoutMs: effectiveTimeout,
        idleTimeoutMs: idleTimeout,
        stage: stage ?? this.#retryingStage(kind),
        model: provider.modelId,
        maxTokens: answerTokens,
        maxCompletionTokens,
        estimatedInputTokens
      });
      try {
        const reportProgress = (patch) => {
          if (!patch) return;
          const stateEntry = this.state.get(context.sessionId);
          const current = stateEntry?.currentRequest;
          if (!current || current.attempt !== attempt + 1) return;
          const next = {...current};
          let changed = false;
          if (patch.receivedHeaders === true && current.receivedHeaders !== true) {
            next.receivedHeaders = true;
            next.headersAt = patch.headersAt ?? this.now();
            changed = true;
          }
          if (patch.receivedOutput === true && current.receivedOutput !== true) {
            next.receivedOutput = true;
            next.firstTokenAt = patch.firstTokenAt ?? this.now();
            changed = true;
          }
          if (changed) {
            this.#setRunning(context.sessionId, {
              stage: stateEntry.stage,
              currentRequest: next
            });
          }
        };
        const result = await scheduler.run(() => callProvider(provider, {
          apiKey: provider.configId ? this.configStore.secret(provider.configId) : null,
          messages: requestMessages,
          maxTokens: answerTokens,
          maxCompletionTokens,
          responseSchema: prompt.answerSchema ?? null,
          responseFormat,
          fetchImpl: this.fetchImpl,
          signal,
          timeoutMs: effectiveTimeout,
          idleTimeoutMs: idleTimeout,
          streaming,
          now: this.now,
          sessionId: providerSession,
          onProgress: reportProgress
        }), {signal});
        const usage = result.usage ?? null;
        // Attribute this request to the child job that actually owns it. The
        // previous code wrote the cumulative task total into the memory job as
        // soon as it existed, so session and memory both displayed a request
        // count and token total that included the other half.
        //
        // A successful response with no usage block is still a billable request:
        // it is counted as an attempt with unknown tokens, never as zero tokens,
        // and never dropped.
        this.#attributeRequestUsage({
          context,
          kind,
          usage,
          provider,
          lastProvider: result.providerId,
          lastModel: result.model,
          lastRoutedProvider: result.routedProvider ?? null,
          responseMode: result.responseMode ?? mode
        });
        // A provider that ignores `stream` and returns JSON is handled by the
        // adapter, but remember the verified mode so the next batch does not
        // repeat the probe.
        if (streaming && result.responseMode !== 'streaming' && provider.configId) {
          provider.responseMode = 'non_streaming';
          this.state.setProviderMode(provider.configId, 'non_streaming', {reason: 'provider-returned-json'});
        } else if (streaming && result.responseMode === 'streaming' && provider.configId) {
          this.state.setProviderMode(provider.configId, 'streaming');
        }
        const durationMs = this.now() - startedAt;
        this.#recordAttempt(context, attemptRecord({
          kind,
          batchIndex,
          attempt,
          maxAttempts,
          mode: result.responseMode ?? mode,
          outcome: 'succeeded',
          elapsedMs: durationMs,
          timeoutMs: effectiveTimeout,
          receivedHeaders: true,
          receivedOutput: true,
          usageKnown: Boolean(usage),
          usage,
          metrics: result.metrics,
          model: result.model ?? provider.modelId,
          maxTokens: answerTokens,
          maxCompletionTokens,
          estimatedInputTokens,
          requestBytes: result.requestBytes ?? null,
          reasoningChars: result.reasoningChars ?? 0,
          reasoningTokens: usage?.reasoningTokens ?? null,
          finishReason: result.finishReason ?? null
        }));
        this.state.set(context.sessionId, {
          currentRequest: null,
          receivedOutput: true
        });
        return {
          content: result.text,
          text: result.text,
          providerId: result.providerId,
          model: result.model,
          usage,
          finishReason: result.finishReason,
          responseMode: result.responseMode ?? mode,
          metrics: result.metrics ?? null,
          durationMs
        };
      } catch (error) {
        lastError = error;
        const canceled = isCanceledError(error) || signal.aborted;
        const outcome = canceled ? 'canceled' : (error?.kind === ERROR_KIND.TIMEOUT ? 'timeout' : 'failed');
        const durationMs = this.now() - startedAt;
        const failedAttempt = attempt;
        // A failed response can still carry provider usage (for example a
        // reasoning-only `length` answer). Counting it keeps the token/cost
        // statistics truthful; the old code reported such an attempt as
        // "usage unknown" even though the provider had billed it. A failure with
        // no usage block is still one billable attempt and is counted as such.
        // Canceled requests are excluded on purpose: the user stopped them, they
        // have no remote result, and counting them would inflate retry cost.
        if (!canceled) {
          this.#attributeRequestUsage({
            context,
            kind,
            usage: error?.usage ?? null,
            provider
          });
        }
        const recordFailure = (extra = {}) => this.#recordAttempt(context, attemptRecord({
          kind,
          batchIndex,
          attempt: failedAttempt,
          maxAttempts,
          mode,
          outcome,
          error,
          elapsedMs: durationMs,
          timeoutMs: effectiveTimeout,
          receivedHeaders: error?.receivedHeaders === true,
          receivedOutput: error?.receivedOutput === true,
          usage: error?.usage ?? null,
          metrics: error?.metrics ?? null,
          model: provider.modelId,
          maxTokens: answerTokens,
          maxCompletionTokens,
          estimatedInputTokens,
          requestBytes: error?.requestBytes ?? null,
          reasoningChars: error?.reasoningChars ?? 0,
          finishReason: error?.finishReason ?? null,
          ...extra
        }));
        if (canceled) {
          recordFailure();
          throw abortError();
        }
        // One bounded format downgrade: json_schema -> json_object -> prompt-only.
        // This is not a blind retry of the same request: the schema is appended
        // to the prompt so the model still receives the full output contract.
        if (attempt + 1 < maxAttempts && responseFormat !== 'none'
          && prompt.answerSchema
          && this.#isResponseFormatUnsupported(error)) {
          const previousFormat = responseFormat;
          responseFormat = previousFormat === 'json_schema' ? unstructuredFormat : 'none';
          if (previousFormat === 'json_schema') {
            provider.supportsStructuredOutputs = false;
            if (provider.configId) {
              try {
                this.configStore.downgradeStructuredOutputs?.(provider.configId);
              } catch {
                // Persisting the downgrade is an optimization; the in-memory
                // flag already protects the rest of this task.
              }
            }
          }
          requestMessages = withSchemaFallbackMessages(prompt.messages, prompt.answerSchema);
          recordFailure({retry: true});
          this.logger?.warn?.({
            event: 'ai.response_format.fallback',
            sessionId: context.sessionId,
            kind,
            from: previousFormat,
            to: responseFormat,
            httpStatus: error?.status ?? null,
            reason: String(error?.detail ?? '').slice(0, 160)
          });
          continue;
        }
        const retry = shouldRetryAttempt(error, {
          attempt,
          maxRetries: maxAttempts - 1,
          transientAttempts: sessionRequest ? 6 : 3,
          random: this.random
        });
        // One verified non-streaming fallback when the provider rejects the
        // streaming transport itself. This is not a general retry: it happens
        // once per task, and only for a clear stream-transport rejection.
        if (attempt + 1 < maxAttempts && !fallbackUsed && mode === 'streaming' && this.#isStreamUnsupported(error)) {
          recordFailure({retry: true});
          fallbackUsed = true;
          context.streamFallbackUsed = true;
          provider.responseMode = 'non_streaming';
          if (provider.configId) {
            this.state.setProviderMode(provider.configId, 'non_streaming', {reason: 'streaming-rejected'});
          }
          this.logger?.warn?.({
            event: 'ai.stream.fallback',
            sessionId: context.sessionId,
            kind,
            httpStatus: error?.status ?? null,
            reason: 'streaming-rejected'
          });
          continue;
        }
        if (!retry || attempt + 1 >= maxAttempts || error.retryAfterMs > 300000) {
          recordFailure();
          throw this.#normalizeProviderError(error);
        }
        const retryAfter = error.retryAfterMs ?? 1500;
        const delay = error.kind === ERROR_KIND.RATE_LIMIT
          ? Math.max(0, retryAfter)
          : retryDelayMs(attempt, {
            baseMs: 1000,
            maxMs: 30000,
            random: this.random,
            retryAfterMs: error.retryAfterMs
          });
        const nextRetryAt = this.now() + delay;
        this.#markRetrying(context, {
          error,
          attempt: attempt + 2,
          maxAttempts,
          nextRetryAt,
          stage: stage ?? this.#retryingStage(kind)
        });
        recordFailure({retry: true, nextRetryAt});
        await sleepWithSignal(delay, signal);
        // The repeat attempt starts now; its own beginRequest replaces the
        // "retrying" marker.
      }
    }
    throw this.#normalizeProviderError(lastError);
  }


  #normalizeProviderError(error) {
    if (!error) {
      return Object.assign(new Error('PROVIDER_FAILED'), {code: 'PROVIDER_FAILED', kind: ERROR_KIND.NETWORK});
    }
    if (error instanceof AnalysisPermissionError) return error;
    if (isCanceledError(error)) return abortError();
    const normalized = Object.assign(new Error(error?.code ?? 'PROVIDER_FAILED'), {
      code: error?.code ?? 'PROVIDER_FAILED',
      detail: error?.detail ?? error?.message,
      status: error?.status ?? null,
      retryAfterMs: error?.retryAfterMs ?? null,
      kind: error?.kind ?? null,
      receivedHeaders: error?.receivedHeaders === true,
      receivedOutput: error?.receivedOutput === true,
      elapsedMs: error?.elapsedMs ?? null,
      timeoutMs: error?.timeoutMs ?? null,
      finishReason: error?.finishReason ?? null,
      reasoningChars: error?.reasoningChars ?? 0,
      usage: error?.usage ?? null,
      metrics: error?.metrics ?? null
    });
    return normalized;
  }

  pause(sessionId) {
    const active = this.active.get(sessionId);
    if (!active) return this.getStatus(sessionId);
    active.context.paused = true;
    active.controller.abort();
    return this.getStatus(sessionId);
  }

  cancel(sessionId) {
    const active = this.active.get(sessionId);
    if (!active) {
      this.state.set(sessionId, {status: 'canceled', stage: 'canceled', error: null, currentRequest: null});
      return this.getStatus(sessionId);
    }
    active.context.paused = false;
    active.controller.abort();
    return this.getStatus(sessionId);
  }

  async resume(sessionId, {consent = false} = {}) {
    const entry = this.state.get(sessionId);
    if (!entry || !(entry.sessionJobId || entry.memoryJobId)) {
      throw new AnalysisPermissionError('NOTHING_TO_RESUME');
    }
    // Idempotent: a repeated Continue after the aggregate was saved must not
    // launch another task or create a second final result.
    if (this.getStatus(sessionId).status === 'complete') {
      return this.getStatus(sessionId);
    }
    if (this.active.has(sessionId)) throw new AnalysisPermissionError('ALREADY_RUNNING');
    if (consent !== true) throw new AnalysisPermissionError('CONSENT_REQUIRED');
    const config = entry.configId ? this.configStore.get(entry.configId) : null;
    if (!config) throw new AnalysisPermissionError('PROVIDER_CONFIG_NOT_FOUND');
    const changed = entry.providerId
      && (config.providerId !== entry.providerId
        || config.modelId !== entry.modelId
        || (entry.regionId && config.regionId !== entry.regionId));
    if (changed) {
      throw new AnalysisPermissionError('CONFIG_CHANGED', {
        previousModelId: entry.modelId ?? null,
        currentModelId: config.modelId ?? null
      });
    }
    if (entry.mode !== ANALYSIS_MODE.SESSION && config.capabilities?.memory !== true) {
      throw new AnalysisPermissionError('MEMORY_CAPABILITY_REQUIRED');
    }
    const provider = providerFromConfig(config, {
      responseMode: this.state.getProviderMode(config.id)
    });
    this.state.set(sessionId, {status: 'running', stage: 'resuming', error: null});
    return this.launch({sessionId, provider, mode: entry.mode, resume: true});
  }

  async shutdown() {
    for (const active of this.active.values()) active.controller.abort();
    if (this.active.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.active.values()].map((item) => item.promise)),
        new Promise((resolve) => {
          const timer = setTimeout(resolve, 4000);
          timer.unref?.();
        })
      ]);
    }
    for (const [sessionId, entry] of Object.entries(this.state.all())) {
      if (entry?.status === 'running') {
        this.state.set(sessionId, {
          status: 'interrupted',
          stage: 'interrupted',
          error: {code: 'ANALYSIS_INTERRUPTED'},
          currentRequest: null
        });
      }
    }
  }
}
