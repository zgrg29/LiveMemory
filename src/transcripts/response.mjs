import {callProvider, ProviderHttpError, PROVIDER_ERROR} from '../ai/providers/adapters.mjs';
import {extractJsonObject, sleepWithSignal} from '../ai/runtime/json.mjs';
import {normalizeSpeech, speechSchema} from './knowledge.mjs';
import {transcriptError} from './store.mjs';

const MAX_SPEECH_RETRIES = 32;
const FINISH_REASONS = new Set(['stop', 'length', 'content_filter', 'tool_calls', 'end_turn', 'max_tokens']);

export async function structuredResponse({provider, request, validate, progress, recordAttempt}) {
  const input = request.messages.at(-1);
  let messages = request.messages;
  let maxTokens = request.maxTokens ?? 1800;
  for (let attempt = 0; attempt < 2; attempt++) {
    request.signal.throwIfAborted();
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
      const result = validate(request.responseSchema === speechSchema ? normalizeSpeech(parsed) : parsed);
      recordAttempt(attempt, answer);
      progress.retrying = false;
      return result;
    } catch (error) {
      request.signal.throwIfAborted();
      const finishReason = answer?.finishReason ?? error.finishReason;
      const truncated = finishReason === 'length';
      const format = ['AUTO_INVALID_JSON', 'AUTO_SCHEMA_INVALID', 'ANALYSIS_AGGREGATE_TOO_LARGE',
        PROVIDER_ERROR.EMPTY, PROVIDER_ERROR.FORMAT].includes(error.code);
      const temporary = error instanceof ProviderHttpError && error.retryable && !format;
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
      if (attempt || progress.retries >= MAX_SPEECH_RETRIES || (!temporary && !repair)) throw error;
      progress.retrying = true;
      if (temporary) {
        if (error.retryAfterMs > 10000) throw error;
        await sleepWithSignal(Math.max(750, error.retryAfterMs ?? 0), request.signal);
        continue;
      }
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
