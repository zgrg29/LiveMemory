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

export async function structuredResponse({provider, request, validate, progress, recordAttempt}) {
  const input = request.messages.at(-1);
  let messages = request.messages;
  let maxTokens = request.maxTokens ?? 1800;
  let repaired = false;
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
      const result = validate(speech ? normalizeSpeech(parsed) : parsed);
      recordAttempt(attempt, answer);
      progress.retrying = false;
      progress.retry = null;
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
      const repair = finishReason !== 'content_filter' && (format || truncated);
      const usage = answer?.usage ?? error.usage;
      error.diagnostic = {
        ...(FINISH_REASONS.has(finishReason) ? {finishReason} : {}),
        ...(Number.isInteger(error.status) || answer ? {httpStatus: error.status ?? 200} : {}),
        ...(usage ? {usage: {input: usage.inputTokens, output: usage.outputTokens}} : {}),
        ...(error.validation ? {validation: error.validation} : {}),
        inputBytes: Buffer.byteLength(input.content),
        ...(answer ? {outputBytes: Buffer.byteLength(answer.text)} : {})
      };
      recordAttempt(attempt, answer ?? error, error);
      if (attempt === MAX_NODE_RETRIES || progress.retries >= MAX_SPEECH_RETRIES ||
          (!temporary && (!repair || repaired)) || error.retryAfterMs > MAX_WAIT_MS) throw error;
      const delay = temporary ? retryDelayMs(attempt, {
        baseMs: 1000, maxMs: MAX_WAIT_MS, retryAfterMs: error.retryAfterMs
      }) : 0;
      progress.retrying = true;
      progress.retry = {n: attempt + 1, total: MAX_NODE_RETRIES, at: Date.now() + delay};
      if (temporary) {
        retriedTimeout ||= timeout;
        await sleepWithSignal(delay, request.signal);
        continue;
      }
      repaired = true;
      if (request.retryMaxTokens) maxTokens = request.retryMaxTokens;
      else if (truncated && (provider.providerId === 'deepseek' || provider.contextLength >= 16000)) maxTokens = 2400;
      const issue = error.validation ? ` (${error.validation.code} ${error.validation.path})` : '';
      const instruction = `Correct the previous response: ${truncated ? 'output truncated' : error.code}${issue}. ` +
        'Keep the same evidence and claims that are supported. Remove unsupported claims. ' +
        'Return only the corrected JSON and keep the response concise.';
      const exact = `${instruction} JSON schema: ${JSON.stringify(request.responseSchema)}`;
      const full = [...request.messages, {role: 'assistant', content: answer?.text ?? ''}, {role: 'user', content: exact}];
      const fits = Buffer.byteLength(JSON.stringify(full)) + maxTokens + 128 < (provider.contextLength ?? 8192);
      messages = !request.compactRepair && answer?.text && fits ? full : [
        {...request.messages[0], content: `${request.messages[0].content} ${instruction}`}, input
      ];
    }
  }
}
