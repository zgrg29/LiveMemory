import {callProvider, ProviderHttpError, PROVIDER_ERROR} from '../ai/providers/adapters.mjs';
import {extractJsonObject, sleepWithSignal} from '../ai/runtime/json.mjs';
import {normalizeSpeech, speechExtractionSchema, speechSchema} from './knowledge.mjs';
import {retryDelayMs} from '../ai/runtime/scheduler.mjs';
import {ERROR_KIND} from '../ai/runtime/attempt.mjs';
import {transcriptError} from './store.mjs';

const MAX_SPEECH_RETRIES = 32;
const MAX_NODE_RETRIES = 5;
const MAX_WAIT_MS = 30_000;
const FINISH_REASONS = new Set(['stop', 'length', 'content_filter', 'tool_calls', 'end_turn', 'max_tokens']);

function describeIssue(validation) {
  if (!validation) return '';
  const {code, path, actual, max, min} = validation;
  const field = path ? ` ${path}` : '';
  if (code === 'SCHEMA_MAX_LENGTH') return `${code}${field}: actual ${actual} characters, maximum ${max}`;
  if (code === 'SCHEMA_MAX_ITEMS') return `${code}${field}: actual ${actual} items, maximum ${max}`;
  if (code === 'SCHEMA_MIN_LENGTH') return `${code}${field}: actual ${actual} characters, minimum ${min}`;
  return `${code}${field}`;
}

function specificRepairInstruction(error, responseSchema) {
  const issue = error.validation ?? {};
  if (issue.code === 'SCHEMA_MAX_LENGTH') {
    return `Shorten only the text field at "${issue.path}" from ${issue.actual} to at most ${issue.max} characters. ` +
      'Preserve every fact, name, date, number and attribution; do not add new content. Keep all other fields unchanged.';
  }
  if (issue.code === 'SCHEMA_MAX_ITEMS') {
    return `Reduce only the array at "${issue.path}" from ${issue.actual} to at most ${issue.max} items. ` +
      'Merge duplicate items first; keep the most important evidence-backed items; do not invent replacements.';
  }
  if (issue.code === 'SCHEMA_REQUIRED') {
    return `Add the missing required field at "${issue.path}" using only supplied evidence.`;
  }
  return `Correct the previous response: ${issue.code ?? error.code}${issue.path ? ` at ${issue.path}` : ''}.`;
}

export async function structuredResponse({provider, request, validate, progress, recordAttempt,
  normalize = null, repair = null}) {
  const input = request.messages.at(-1);
  let messages = request.messages;
  let maxTokens = request.maxTokens ?? 1800;
  let formatRepairs = 0;
  let targetedRepairs = 0;
  let retriedTimeout = false;
  for (let attempt = 0; attempt <= MAX_NODE_RETRIES; attempt++) {
    request.signal.throwIfAborted();
    if (progress.retry) progress.retry.at = null;
    recordAttempt(attempt);
    let answer;
    try {
      answer = await callProvider(provider, {...request, messages, maxTokens});
      request.signal.throwIfAborted();
      if (answer.finishReason === 'length') {
        throw new ProviderHttpError(PROVIDER_ERROR.FORMAT, {finishReason: 'length'});
      }
      const parsed = extractJsonObject(answer.text);
      if (!parsed) throw transcriptError('AUTO_INVALID_JSON');
      const speech = request.responseSchema === speechSchema || request.responseSchema === speechExtractionSchema;
      const candidate = speech ? normalizeSpeech(parsed) : parsed;
      const normalized = speech && normalize ? normalize(candidate) : candidate;
      const result = validate(normalized);
      recordAttempt(attempt, answer);
      progress.retrying = false;
      progress.retry = null;
      progress.strategy = null;
      progress.repairing = null;
      return result;
    } catch (error) {
      if (request.signal.aborted) {
        recordAttempt(attempt, answer ?? error);
        request.signal.throwIfAborted();
      }
      const finishReason = answer?.finishReason ?? error.finishReason;
      const truncated = finishReason === 'length';
      const format = ['AUTO_INVALID_JSON', 'AUTO_SCHEMA_INVALID', 'ANALYSIS_AGGREGATE_TOO_LARGE',
        PROVIDER_ERROR.EMPTY, PROVIDER_ERROR.FORMAT].includes(error.code);
      const timeout = error.kind === ERROR_KIND.TIMEOUT && !error.receivedOutput && !retriedTimeout;
      const temporary = error instanceof ProviderHttpError && (error.retryable || timeout) && !format;
      const repairAllowed = finishReason !== 'content_filter' && (format || truncated);
      const usage = answer?.usage ?? error.usage;
      error.diagnostic = {
        ...(FINISH_REASONS.has(finishReason) ? {finishReason} : {}),
        ...(Number.isInteger(error.status) || answer ? {httpStatus: error.status ?? 200} : {}),
        ...(usage ? {usage: {input: usage.inputTokens, output: usage.outputTokens}} : {}),
        ...(error.validation ? {validation: error.validation} : {}),
        inputBytes: Buffer.byteLength(input.content),
        ...(answer ? {outputBytes: Buffer.byteLength(answer.text)} : {})
      };
      // Keep the parsed value only for in-process repair; it is never logged or
      // written to the job diagnostics.
      if (answer && !error.rawText) error.rawText = answer.text;
      recordAttempt(attempt, answer ?? error, error);
      // Repeated identical schema failures must change strategy, not repeat the
      // same request. Truncation is a different signal and keeps its existing
      // bounded output-budget recovery / TRANSCRIPT_OUTPUT_LIMIT diagnostic.
      if (attempt === MAX_NODE_RETRIES || progress.retries >= (progress.maxRetries ?? MAX_SPEECH_RETRIES) ||
          (!temporary && !repairAllowed) ||
          error.retryAfterMs > MAX_WAIT_MS) throw error;
      const delay = temporary ? retryDelayMs(attempt, {
        baseMs: 1000, maxMs: MAX_WAIT_MS, retryAfterMs: error.retryAfterMs
      }) : 0;
      if (temporary) {
        progress.retrying = true;
        progress.retry = {n: attempt + 1, total: MAX_NODE_RETRIES, at: Date.now() + delay};
        retriedTimeout ||= timeout;
        await sleepWithSignal(delay, request.signal);
        continue;
      }
      // First try the field-aware repair supplied by the caller. It may issue one
      // targeted compression request, so it must run before the generic prompt.
      if (repair && error.validation && targetedRepairs < 1) {
        targetedRepairs++;
        progress.strategy = 'targeted-repair';
        try {
          const repaired = await repair({
            value: answer ? extractJsonObject(answer.text) : null,
            error,
            attempt: attempt + 1,
            provider,
            request,
            recordAttempt,
            progress
          });
          if (repaired != null) {
            const result = validate(repaired);
            progress.retrying = false;
            progress.retry = null;
            progress.strategy = null;
            progress.repairing = null;
            return result;
          }
        } catch (repairError) {
          // A failed compression is a real output failure: keep its diagnostic
          // and let the bounded loop decide whether another strategy is allowed.
          if (repairError.validation) {
            error.validation = {...error.validation, ...repairError.validation};
            error.diagnostic.validation = error.validation;
          }
          repairError.validation ??= error.validation;
          repairError.diagnostic = {...error.diagnostic, ...(repairError.diagnostic ?? {}),
            validation: repairError.validation};
          repairError.finishReason ??= error.finishReason;
          if (!(repairError instanceof ProviderHttpError)) repairError.repeatLimit = true;
          throw repairError;
        }
      }
      if (error.validation?.code === 'SCHEMA_MAX_LENGTH' || error.validation?.code === 'SCHEMA_MAX_BYTES' ||
          (progress.sameErrorCount >= 3 && !truncated)) {
        error.repeatLimit = true;
        error.diagnostic = {...error.diagnostic, repeatLimit: true};
        throw error;
      }
      if (formatRepairs >= 1) throw error;
      formatRepairs++;
      if (request.retryMaxTokens) maxTokens = request.retryMaxTokens;
      else if (truncated && (provider.providerId === 'deepseek' || provider.contextLength >= 16000)) maxTokens = 2400;
      const issue = error.validation ? describeIssue(error.validation) : error.code;
      const instruction = `${specificRepairInstruction(error, request.responseSchema)} ` +
        `Violation: ${issue}. Keep the same evidence and claims that are supported. Remove unsupported claims. ` +
        'Return only the corrected JSON and keep the response concise.';
      progress.retrying = true;
      progress.retry = {n: attempt + 1, total: MAX_NODE_RETRIES, at: Date.now()};
      progress.strategy = 'schema-repair';
      const exact = `${instruction} JSON schema: ${JSON.stringify(request.responseSchema)}`;
      const full = [...request.messages, {role: 'assistant', content: answer?.text ?? ''}, {role: 'user', content: exact}];
      const fits = Buffer.byteLength(JSON.stringify(full)) + maxTokens + 128 < (provider.contextLength ?? 8192);
      messages = !request.compactRepair && answer?.text && fits ? full : [
        {...request.messages[0], content: `${request.messages[0].content} ${instruction}`}, input
      ];
    }
  }
}
