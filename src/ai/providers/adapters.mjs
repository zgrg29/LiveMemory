import {joinUrl, assertSafeResolvedUrl} from './url-safety.mjs';
import {getProvider, getRegion, isReasoningModelId} from './catalog.mjs';
import {pricingFromOpenCodeModel, pricingFromOpenRouterModel, pricingFromXaiModel} from './pricing.mjs';
import {providerSessionId} from './session.mjs';
import {APP_VERSION} from '../../shared/app-info.mjs';
import {parseRetryAfter} from '../runtime/json.mjs';
import {consumeEventStream, createStreamAccumulator, StreamIdleTimeoutError} from '../runtime/stream.mjs';
import {ERROR_KIND, ATTEMPT_PHASE} from '../runtime/attempt.mjs';

/**
 * Low-level provider transport.
 *
 * One adapter interface, two protocol families:
 *   - OpenAI Chat Completions (OpenAI, DeepSeek, MiniMax, DashScope, OpenRouter,
 *     custom OpenAI-compatible);
 *   - Anthropic Messages.
 *
 * Streaming is chosen automatically by the caller. When a provider supports SSE
 * the answer is buffered here and returned as finished text; if the provider
 * ignores `stream` and returns JSON, that JSON is accepted as a normal answer
 * instead of being treated as an error. Nothing is written to the database by
 * this module.
 *
 * Timeouts are split into:
 *   - header timeout: no response headers within `timeoutMs`;
 *   - idle timeout: streaming started but no bytes for `idleTimeoutMs`.
 * A timeout is never reported as a generic network failure, and an external
 * abort (pause/cancel/shutdown) is never reported as a timeout.
 */

export class ProviderHttpError extends Error {
  constructor(code, {
    status = null,
    detail = null,
    retryable = false,
    providerId = null,
    cause = null,
    retryAfterMs = null,
    kind = null,
    phase = null,
    receivedHeaders = false,
    receivedOutput = false,
    elapsedMs = null,
    timeoutMs = null,
    metrics = null,
    finishReason = null,
    reasoningChars = 0,
    usage = null
  } = {}) {
    super(code);
    this.name = 'ProviderHttpError';
    this.code = code;
    this.status = status;
    this.detail = detail;
    this.retryable = retryable;
    this.providerId = providerId;
    this.cause = cause;
    this.retryAfterMs = retryAfterMs;
    this.kind = kind;
    this.phase = phase;
    this.receivedHeaders = receivedHeaders === true;
    this.receivedOutput = receivedOutput === true;
    this.elapsedMs = elapsedMs;
    this.timeoutMs = timeoutMs;
    this.metrics = metrics;
    // A response can be unusable *because of how it ended*. Losing the finish
    // reason here used to turn an explicit `length` truncation into a generic
    // "empty content" error, which the UI could not distinguish from a broken
    // provider payload and the retry policy treated as a permanent failure.
    this.finishReason = typeof finishReason === 'string' ? finishReason.slice(0, 40) : null;
    this.reasoningChars = Math.max(0, Math.round(Number(reasoningChars) || 0));
    this.usage = usage ?? null;
  }
}

export const PROVIDER_ERROR = Object.freeze({
  AUTH: 'PROVIDER_AUTH_FAILED',
  NETWORK: 'PROVIDER_NETWORK_FAILED',
  TIMEOUT: 'PROVIDER_TIMEOUT',
  RATE_LIMIT: 'PROVIDER_RATE_LIMITED',
  NOT_FOUND: 'PROVIDER_ENDPOINT_NOT_FOUND',
  HTTP: 'PROVIDER_HTTP_ERROR',
  FORMAT: 'PROVIDER_RESPONSE_INVALID',
  EMPTY: 'PROVIDER_RESPONSE_EMPTY',
  STREAM_INTERRUPTED: 'PROVIDER_STREAM_INTERRUPTED',
  STREAM_ERROR: 'PROVIDER_STREAM_ERROR',
  CONFIG: 'PROVIDER_CONFIG_INVALID',
  CANCELED: 'ANALYSIS_CANCELED'
});

function contentFromOpenAI(payload) {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join('');
  }
  return '';
}

function finishFromOpenAI(payload) {
  const reason = payload?.choices?.[0]?.finish_reason ?? null;
  return reason === 'max_tokens' ? 'length' : reason;
}

/**
 * Count (never store) reasoning text. DashScope returns thinking in
 * `reasoning_content`; keeping only the length makes the default thinking mode
 * observable in the attempt log without ever persisting model reasoning.
 */
export function reasoningCharsFromPayload(payload) {
  const message = payload?.choices?.[0]?.message;
  const reasoning = message?.reasoning_content ?? message?.reasoning;
  return typeof reasoning === 'string' ? reasoning.length : 0;
}

/**
 * Normalize the `usage` block of any supported provider into one shape.
 *
 * Three families disagree about what "input tokens" means:
 *   - OpenAI-compatible: `prompt_tokens` already includes cached tokens, and
 *     `prompt_tokens_details.cached_tokens` is the cached *subset*;
 *   - DeepSeek: `prompt_tokens` includes the cached part, reported separately as
 *     `prompt_cache_hit_tokens` / `prompt_cache_miss_tokens`;
 *   - Anthropic: `input_tokens` EXCLUDES both `cache_read_input_tokens` and
 *     `cache_creation_input_tokens`, so a cache hit is billed separately and must
 *     be added to get the real input size.
 *
 * The earlier version dropped all cache information. That made cached input
 * indistinguishable from fresh input, so the console overstated cost for
 * providers with prompt caching and could not report the "cached tokens" metric
 * at all. Cache counts are recorded, but they never replace the provider's own
 * numbers: a missing field stays 0 with `cacheReported: false`.
 */
export function normalizeUsage(payload, providerId = null) {
  const usage = payload?.usage ?? {};
  const promptDetails = usage.prompt_tokens_details ?? usage.input_tokens_details ?? {};
  const outputDetails = usage.completion_tokens_details ?? usage.output_tokens_details ?? {};
  const rawInput = usage.input_tokens ?? usage.prompt_tokens;
  const rawOutput = usage.output_tokens ?? usage.completion_tokens;
  const input = Number(rawInput);
  const output = Number(rawOutput);
  if (!Number.isFinite(input) && !Number.isFinite(output)) return null;
  const baseInput = Number.isFinite(input) ? input : 0;
  const baseOutput = Number.isFinite(output) ? output : 0;

  const anthropicCache = usage.cache_read_input_tokens !== undefined
    || usage.cache_creation_input_tokens !== undefined;
  const cacheReadRaw = anthropicCache
    ? Number(usage.cache_read_input_tokens ?? 0)
    : Number(promptDetails.cached_tokens
      ?? usage.prompt_cache_hit_tokens
      ?? usage.cached_tokens
      ?? 0);
  const cacheWriteRaw = anthropicCache
    ? Number(usage.cache_creation_input_tokens ?? 0)
    // OpenAI reports cache writes on `prompt_tokens_details.cache_write_tokens`;
    // `prompt_cache_write_tokens` / `cache_creation_tokens` are kept for
    // compatible servers that copied one of the older field names.
    : Number(
      promptDetails.cache_write_tokens
      ?? usage.prompt_cache_write_tokens
      ?? promptDetails.cache_creation_tokens
      ?? 0
    );
  const cachedInput = Number.isFinite(cacheReadRaw) ? Math.max(0, cacheReadRaw) : 0;
  const cacheWriteInput = Number.isFinite(cacheWriteRaw) ? Math.max(0, cacheWriteRaw) : 0;
  // Anthropic excludes cache tokens from `input_tokens`; every other family
  // includes them. Normalize to "total input tokens billed", then clamp the
  // cached subset so it can never exceed the total.
  const inputTokens = anthropicCache
    ? baseInput + cachedInput + cacheWriteInput
    : baseInput;
  const cachedClamped = Math.min(cachedInput, inputTokens);

  const reasoning = Number(
    outputDetails.reasoning_tokens
    ?? usage.completion_tokens_details?.reasoning_tokens
    ?? usage.output_tokens_details?.reasoning_tokens
    ?? usage.reasoning_tokens
    ?? 0
  );
  const reasoningTokens = Number.isFinite(reasoning) ? Math.max(0, reasoning) : 0;
  // Some compatible responses report visible completion tokens separately.
  // Only add the reasoning subset when the vendor total confirms that shape.
  const total = Number(usage.total_tokens);
  const reasoningIsSeparate = (providerId === 'xai' || providerId === 'gemini')
    && total === inputTokens + baseOutput + reasoningTokens;
  const outputTokens = baseOutput + (reasoningIsSeparate ? reasoningTokens : 0);
  const cacheReported = anthropicCache
    || usage.prompt_cache_hit_tokens !== undefined
    || promptDetails.cached_tokens !== undefined
    || usage.cached_tokens !== undefined;
  // OpenRouter reports the actual charge (in credits, pegged to USD) on
  // `usage.cost`. It is kept separately from the locally estimated cost so the
  // two can be cross-checked; it never replaces the estimate or the bill.
  const rawCost = Number(usage.cost);
  const providerReportedCost = Number.isFinite(rawCost) && rawCost >= 0 ? rawCost : null;
  return {
    inputTokens,
    outputTokens,
    reasoningTokens,
    cachedInputTokens: cachedClamped,
    cacheWriteInputTokens: cacheWriteInput === 0 ? 0 : Math.min(cacheWriteInput, inputTokens),
    cacheReported,
    providerReportedCost,
    totalTokens: Number(usage.total_tokens ?? (inputTokens + outputTokens)) || 0,
    raw: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      reasoning_tokens: reasoningTokens,
      cached_input_tokens: cachedClamped,
      cache_write_input_tokens: cacheWriteInput === 0 ? 0 : cacheWriteInput,
      // The provider's own field names, kept so a future audit can tell which
      // family produced this usage without guessing.
      source: anthropicCache
        ? 'anthropic-cache-fields'
        : (usage.prompt_cache_hit_tokens !== undefined ? 'deepseek-cache-fields' : 'openai-usage')
    }
  };
}

async function safeJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function errorFromResponse(response, payload, providerId) {
  const status = response.status;
  const type = payload?.error?.type ?? payload?.error?.code ?? payload?.type ?? null;
  const detail = String(payload?.error?.message ?? payload?.message ?? '').slice(0, 300) || null;
  const retryAfterMs = parseRetryAfter(response.headers?.get?.('retry-after'));
  const base = {
    status,
    detail,
    providerId,
    retryAfterMs,
    receivedHeaders: true,
    phase: ATTEMPT_PHASE.HEADERS
  };
  if (status === 401 || status === 403) {
    return new ProviderHttpError(PROVIDER_ERROR.AUTH, {...base, kind: ERROR_KIND.CLIENT});
  }
  // OpenCode Console rejects a request that lacks its session header with HTTP
  // 400 and error type `MissingSessionID`, before it even checks the key. It is a
  // client configuration problem, not a credential or rate-limit failure, so it
  // maps to PROVIDER_CONFIG_INVALID while the provider's own message stays in
  // the technical detail shown by the UI.
  if (String(type ?? '').toLowerCase() === 'missingsessionid') {
    return new ProviderHttpError(PROVIDER_ERROR.CONFIG, {
      ...base,
      detail: (detail ?? 'session-header-required').slice(0, 300),
      kind: ERROR_KIND.CONFIG
    });
  }
  if (status === 404) {
    return new ProviderHttpError(PROVIDER_ERROR.NOT_FOUND, {...base, kind: ERROR_KIND.CLIENT});
  }
  if (status === 402 || (status === 429 && /^(?:insufficient_quota|insufficient_balance|billing_hard_limit_reached|billing_not_active)$/i.test(String(type)))) {
    return new ProviderHttpError(PROVIDER_ERROR.HTTP, {...base, kind: ERROR_KIND.CLIENT});
  }
  if (status === 429) {
    return new ProviderHttpError(PROVIDER_ERROR.RATE_LIMIT, {
      ...base,
      kind: ERROR_KIND.RATE_LIMIT,
      retryable: true
    });
  }
  return new ProviderHttpError(PROVIDER_ERROR.HTTP, {
    ...base,
    detail: type && detail ? `${type}: ${detail}` : detail,
    kind: status >= 500 || status === 408 || status === 425
      ? ERROR_KIND.SERVER
      : ERROR_KIND.CLIENT,
    retryable: status >= 500 || status === 408 || status === 425
  });
}

function cancelError(providerId, extra = {}) {
  return new ProviderHttpError(PROVIDER_ERROR.CANCELED, {
    detail: 'request-canceled',
    providerId,
    kind: ERROR_KIND.CANCELED,
    retryable: false,
    ...extra
  });
}

/**
 * Provider-specific request headers.
 *
 * Only facts declared by the provider catalogue are applied here; every other
 * OpenAI-compatible service keeps the previous minimal header set. Two headers
 * exist for OpenCode Console:
 *
 *   - `user-agent`: Console asks harnesses to identify themselves instead of
 *     presenting themselves as a generic SDK or HTTP library;
 *   - `x-opencode-session`: one stable conversation id per analysis job so
 *     Console can route the conversation and reuse its prompt cache. The Go
 *     endpoint requires it (verified: HTTP 400 `MissingSessionID` otherwise).
 *
 * The function never logs and never receives the API key, so a session id or a
 * credential can not leak through it. A required-but-missing session id raises
 * a configuration error *before* any network request is sent.
 */
function isOpenCodeEndpoint(baseUrl) {
  try {
    const host = new URL(String(baseUrl ?? '')).hostname.toLowerCase();
    return host === 'opencode.ai' || host.endsWith('.opencode.ai');
  } catch {
    return false;
  }
}

function providerRequestHeaders(config, {sessionId = null} = {}) {
  const provider = getProvider(config.providerId);
  // A user may still configure OpenCode through "Custom OpenAI-compatible".
  // The Console requires its session header there as well; without it Go returns
  // HTTP 400 `MissingSessionID` before authentication. Only the official
  // OpenCode host receives this header, never an arbitrary custom endpoint.
  const customOpenCode = !provider?.sessionHeader && isOpenCodeEndpoint(config.baseUrl);
  const headers = {};
  const userAgent = provider?.userAgent ?? (customOpenCode ? 'LiveMemory' : null);
  if (userAgent) headers['user-agent'] = `${userAgent}/${APP_VERSION}`;
  const sessionHeader = provider?.sessionHeader ?? (customOpenCode ? 'x-opencode-session' : null);
  if (sessionHeader) {
    const region = provider ? getRegion(provider.id, config.regionId) : null;
    const required = customOpenCode
      || provider?.requiresSession === true
      || region?.requiresSession === true;
    if (sessionId) {
      headers[sessionHeader] = String(sessionId).slice(0, 200);
    } else if (required) {
      throw new ProviderHttpError(PROVIDER_ERROR.CONFIG, {
        detail: `${sessionHeader}-required`,
        providerId: config.providerId,
        kind: ERROR_KIND.CONFIG
      });
    }
  }
  return headers;
}

/** Model catalogue URL: per-region when declared, otherwise `baseUrl/models`. */
function modelsUrlFor(config) {
  if (config.providerId === 'gemini') {
    return joinUrl(config.baseUrl.replace(/\/openai\/?$/, ''), '/models');
  }
  if (config.providerId === 'dashscope' && config.discoveryWorkspace) {
    const region = { 'cn-beijing': 'cn-beijing', singapore: 'ap-southeast-1',
      us: 'us-east-1', hongkong: 'cn-hongkong' }[config.regionId];
    if (!region || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(config.discoveryWorkspace)) {
      throw new Error('Invalid discovery workspace');
    }
    return `https://${config.discoveryWorkspace}.${region}.maas.aliyuncs.com/api/v1/models`;
  }
  const region = config.regionId ? getRegion(config.providerId, config.regionId) : null;
  const provider = getProvider(config.providerId);
  return config.modelsUrl
    ?? region?.modelsUrl
    ?? provider?.modelsUrl
    ?? joinUrl(config.baseUrl, '/models');
}

/**
 * Compose an abort controller from the caller's signal plus timers. The flags
 * are essential: an `AbortError` may mean "the user canceled", "no headers in
 * time" or "the task budget ran out", and those must never share one error code.
 */
function createRequestControl({
  externalSignal = null,
  headerTimeoutMs = 180000
}) {
  const controller = new AbortController();
  const flags = {
    externalAborted: false,
    headerTimedOut: false,
    headersReceived: false
  };
  const onExternalAbort = () => {
    flags.externalAborted = true;
    controller.abort();
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      flags.externalAborted = true;
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, {once: true});
    }
  }
  const headerTimer = setTimeout(() => {
    if (flags.headersReceived) return;
    flags.headerTimedOut = true;
    controller.abort();
  }, Math.max(1000, Number(headerTimeoutMs) || 180000));
  headerTimer.unref?.();
  return {
    controller,
    flags,
    signal: controller.signal,
    markHeaders() {
      flags.headersReceived = true;
      clearTimeout(headerTimer);
    },
    cleanup() {
      clearTimeout(headerTimer);
      externalSignal?.removeEventListener?.('abort', onExternalAbort);
    }
  };
}

function transportError(error, {
  providerId,
  control,
  startedAt,
  now,
  timeoutMs,
  metrics = null
}) {
  const elapsedMs = Math.max(0, now() - startedAt);
  const phase = control.flags.headersReceived ? ATTEMPT_PHASE.BODY : ATTEMPT_PHASE.HEADERS;
  if (control.flags.externalAborted) {
    return cancelError(providerId, {elapsedMs, metrics});
  }
  if (control.flags.headerTimedOut || error?.name === 'TimeoutError') {
    return new ProviderHttpError(PROVIDER_ERROR.TIMEOUT, {
      detail: 'response-timeout',
      retryable: false,
      providerId,
      cause: error,
      kind: ERROR_KIND.TIMEOUT,
      phase: control.flags.headersReceived ? ATTEMPT_PHASE.STREAM : ATTEMPT_PHASE.HEADERS,
      receivedHeaders: control.flags.headersReceived,
      elapsedMs,
      timeoutMs,
      metrics
    });
  }
  const causeCode = String(error?.cause?.code ?? error?.code ?? error?.name ?? 'network-error').slice(0, 120);
  // A connection that never opened is safe to retry once. A connection reset
  // after the request was written may already have executed on the server, so it
  // is reported without automatic resend.
  const safeToRetry = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']
    .includes(causeCode);
  return new ProviderHttpError(PROVIDER_ERROR.NETWORK, {
    detail: causeCode,
    retryable: safeToRetry,
    providerId,
    cause: error,
    kind: ERROR_KIND.NETWORK,
    phase,
    receivedHeaders: control.flags.headersReceived,
    elapsedMs,
    timeoutMs,
    metrics
  });
}

function streamErrorMessage(providerId, message, metrics) {
  return new ProviderHttpError(PROVIDER_ERROR.STREAM_ERROR, {
    detail: String(message ?? 'stream-error').slice(0, 300),
    providerId,
    kind: ERROR_KIND.INVALID_RESPONSE,
    retryable: false,
    receivedHeaders: true,
    receivedOutput: true,
    phase: ATTEMPT_PHASE.STREAM,
    metrics
  });
}

function streamInterruptedError(providerId, detail, metrics) {
  return new ProviderHttpError(PROVIDER_ERROR.STREAM_INTERRUPTED, {
    detail,
    providerId,
    kind: ERROR_KIND.STREAM_INTERRUPTED,
    retryable: false,
    receivedHeaders: true,
    receivedOutput: true,
    phase: ATTEMPT_PHASE.STREAM,
    metrics
  });
}

function timeoutFromIdle(error, {providerId, control, startedAt, now, timeoutMs, metrics}) {
  if (control.flags.externalAborted) return cancelError(providerId, {metrics});
  return new ProviderHttpError(PROVIDER_ERROR.TIMEOUT, {
    detail: 'stream-idle-timeout',
    retryable: false,
    providerId,
    cause: error,
    kind: ERROR_KIND.TIMEOUT,
    phase: ATTEMPT_PHASE.STREAM,
    receivedHeaders: true,
    receivedOutput: true,
    elapsedMs: Math.max(0, now() - startedAt),
    timeoutMs,
    metrics
  });
}

/**
 * The provider answered HTTP 200 but produced no assistant text.
 *
 * There are two materially different cases:
 *   - `finish_reason=length`: the model consumed the answer budget (often on
 *     hidden reasoning) and was cut off. This is an output truncation and must
 *     be recovered by reducing the batch or, for a single viewer, raising the
 *     answer budget once. It is not a malformed response.
 *   - no finish reason / `stop`: a genuinely empty response. It is usually
 *     transient, so one bounded retry is safe and cheap (there is no answer to
 *     pay for); after that it stays a precise, resumable provider error.
 */
function emptyContentError({
  providerId,
  response,
  finishReason = null,
  reasoningChars = 0,
  usage = null,
  metrics = null,
  elapsedMs = null,
  streaming = false
}) {
  const truncated = finishReason === 'length';
  return new ProviderHttpError(truncated ? 'AUTO_OUTPUT_TRUNCATED' : PROVIDER_ERROR.EMPTY, {
    status: response?.status ?? null,
    detail: truncated ? 'finish-reason-length-empty-content' : 'empty-content',
    providerId,
    kind: ERROR_KIND.INVALID_RESPONSE,
    retryable: !truncated,
    receivedHeaders: true,
    receivedOutput: Boolean(finishReason) || Number(metrics?.events ?? 0) > 0,
    phase: streaming ? ATTEMPT_PHASE.STREAM : ATTEMPT_PHASE.BODY,
    elapsedMs,
    metrics,
    finishReason,
    reasoningChars,
    usage
  });
}

/* -------------------------------------------------------------- OpenAI family */

const STREAM_USAGE_PROVIDERS = new Set(['openai', 'deepseek', 'openrouter', 'dashscope', 'opencode', 'plamo', 'sakana']);

function openAiStreamOptions(config) {
  // `stream_options` is an OpenAI extension. Sending it to an unknown
  // OpenAI-compatible server can turn a working stream into a 400, so it is
  // only added for providers known to accept it. Without it, usage may be
  // absent — the caller then reports "usage unknown", never zero cost.
  return STREAM_USAGE_PROVIDERS.has(config.providerId)
    ? {include_usage: true}
    : null;
}

/**
 * OpenAI-compatible request.
 * `responseFormat` values: 'json_schema' | 'json_object' | 'none'.
 * `streaming` is chosen by the runner; `false` keeps the legacy JSON path.
 */
export async function callOpenAICompatible({
  config,
  apiKey,
  messages,
  maxTokens = 4096,
  maxCompletionTokens = null,
  responseSchema = null,
  responseFormat = 'json_schema',
  fetchImpl = globalThis.fetch,
  signal = null,
  timeoutMs = 180000,
  idleTimeoutMs = 60000,
  streaming = false,
  now = Date.now,
  onProgress = null,
  sessionId = null,
  headers = {}
}) {
  const provider = getProvider(config.providerId);
  if (!provider && config.protocol !== 'openai') {
    throw new ProviderHttpError(PROVIDER_ERROR.CONFIG, {
      providerId: config.providerId,
      kind: ERROR_KIND.CONFIG
    });
  }
  const auth = apiKey ? {authorization: `Bearer ${apiKey}`} : {};
  // Throws before any request when the selected region requires a conversation
  // id and the caller did not supply one.
  const providerHeaders = providerRequestHeaders(config, {sessionId});
  const answerTokens = Math.max(64, Math.min(Number(maxTokens) || 4096, 32000));
  const completionLimit = Number(maxCompletionTokens);
  const reasoningModel = config.providerId === 'openai' && isReasoningModelId(config.modelId);
  // OpenAI's o-series and GPT-5+ models replaced the `system` role with
  // `developer`. Sending `system` can be rejected; the instruction content is
  // identical, only the role name changes.
  const outgoingMessages = reasoningModel
    ? messages.map((message) => (message?.role === 'system' ? {...message, role: 'developer'} : message))
    : messages;
  const body = {
    model: config.modelId,
    messages: outgoingMessages
  };
  if (config.providerId === 'openai') {
    // OpenAI deprecated `max_tokens` and rejects it for o-series reasoning
    // models; `max_completion_tokens` bounds answer + hidden reasoning and is
    // accepted by the current chat models. The runner adds the reasoning
    // reserve, so the two values agree (see resolveMaxCompletionTokens).
    body.max_completion_tokens = Number.isFinite(completionLimit) && completionLimit > 0
      ? Math.max(answerTokens, Math.min(Math.floor(completionLimit), 96000))
      : answerTokens;
  } else {
    body.max_tokens = answerTokens;
  }
  // Reasoning models accept only the default temperature and return HTTP 400
  // for `temperature: 0`; every other supported family accepts 0, which keeps
  // the extraction task deterministic.
  if (!reasoningModel) body.temperature = 0;
  if (config.providerId === 'deepseek') {
    // DeepSeek V4 enables thinking mode by default with effort "high". In that
    // mode `max_tokens` bounds the whole generation, so a small text/JSON probe
    // can be consumed by hidden chain-of-thought and return
    // `finish_reason=length` with empty content — observed on the first real
    // capability test (2 requests, 140 input / 8 output tokens). LiveMemory
    // needs a deterministic JSON answer, not chain-of-thought, so thinking is
    // disabled explicitly with the provider's documented parameter. This also
    // keeps the 6,000-token memory budget available for the answer itself.
    body.thinking = {type: 'disabled'};
  }
  // DashScope models that support thinking treat `max_tokens` as the answer
  // limit only; Chain-of-Thought is billed separately and its default can be
  // very large. `max_completion_tokens` bounds the whole output. It is sent only
  // where the provider documents support, so other OpenAI-compatible endpoints
  // never receive an unknown parameter.
  if (Number.isFinite(completionLimit) && completionLimit > 0 && config.providerId === 'dashscope') {
    body.max_completion_tokens = Math.max(
      body.max_tokens,
      Math.min(Math.floor(completionLimit), 96000)
    );
  }
  if (config.providerId === 'gemini' && /^gemini-[34]\./.test(config.modelId)) {
    body.reasoning_effort = 'low';
    // Gemini 3+ still thinks at low effort. Keep small capability probes
    // from exhausting the entire generation limit before producing JSON.
    body.max_tokens = Math.min(answerTokens + 4096, 32000);
    delete body.temperature;
  } else if (config.providerId === 'gemini' && /^gemini-2\.5-flash/.test(config.modelId)) {
    body.reasoning_effort = 'none';
  }
  if (config.providerId === 'plamo' && /^plamo-3\.[01]-prime$/.test(config.modelId)) {
    body.max_tokens = Math.min(answerTokens, 20480);
  }
  if (config.providerId === 'sakana' && /^sakana-namazu(?:$|-)/.test(config.modelId)) {
    body.chat_template_kwargs = {thinking: false};
  }

  const structured = responseSchema && responseFormat !== 'none';
  if (structured && responseFormat === 'json_schema') {
    body.response_format = {
      type: 'json_schema',
      json_schema: {name: 'livememory_result', schema: responseSchema, strict: false}
    };
  } else if (structured) {
    body.response_format = {type: 'json_object'};
  }
  if (streaming) {
    body.stream = true;
    const streamOptions = openAiStreamOptions(config);
    if (streamOptions) body.stream_options = streamOptions;
  }
  // OpenRouter recommends attribution headers; they contain no local path or key.
  if (config.providerId === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/zgrg29/LiveMemory';
    headers['X-Title'] = 'LiveMemory';
  }

  const startedAt = now();
  const bodyText = JSON.stringify(body);
  const requestBytes = Buffer.byteLength(bodyText, 'utf8');
  const control = createRequestControl({externalSignal: signal, headerTimeoutMs: timeoutMs});
  let response;
  try {
    response = await fetchImpl(joinUrl(config.baseUrl, '/chat/completions'), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: streaming ? 'text/event-stream, application/json' : 'application/json',
        ...auth,
        ...headers,
        ...providerHeaders
      },
      body: bodyText,
      signal: control.signal
    });
  } catch (error) {
    control.cleanup();
    const failure = transportError(error, {
      providerId: config.providerId,
      control,
      startedAt,
      now,
      timeoutMs
    });
    failure.requestBytes = requestBytes;
    throw failure;
  }
  const headersAt = now();
  control.markHeaders();
  onProgress?.({receivedHeaders: true, headersAt});
  const contentType = String(response.headers?.get?.('content-type') ?? '').toLowerCase();
  const isEventStream = contentType.includes('text/event-stream');

  if (!response.ok) {
    const payload = await safeJson(response);
    control.cleanup();
    const failure = errorFromResponse(response, payload, config.providerId);
    failure.elapsedMs = now() - startedAt;
    failure.requestBytes = requestBytes;
    throw failure;
  }

  if (streaming && isEventStream) {
    const accumulator = createStreamAccumulator({protocol: 'openai'});
    let reportedOutput = false;
    const reportOutput = () => {
      if (reportedOutput || accumulator.state.text.length === 0) return;
      reportedOutput = true;
      onProgress?.({receivedOutput: true, firstTokenAt: now()});
    };
    let streamMetrics;
    try {
      streamMetrics = await consumeEventStream(response, {
        signal,
        idleTimeoutMs,
        now,
        abort: () => control.controller.abort(),
        onEvent: (event, data) => {
          accumulator.add(event, data);
          reportOutput();
        }
      });
    } catch (error) {
      control.cleanup();
      const partial = error?.name === 'StreamIdleTimeoutError';
      if (partial) {
        throw timeoutFromIdle(error, {
          providerId: config.providerId,
          control,
          startedAt,
          now,
          timeoutMs,
          metrics: {mode: 'streaming', startedAt, headersAt}
        });
      }
      if (control.flags.externalAborted) throw cancelError(config.providerId);
      if (error instanceof StreamIdleTimeoutError) {
        throw timeoutFromIdle(error, {
          providerId: config.providerId,
          control,
          startedAt,
          now,
          timeoutMs,
          metrics: {mode: 'streaming', startedAt, headersAt}
        });
      }
      throw new ProviderHttpError(PROVIDER_ERROR.STREAM_INTERRUPTED, {
        detail: String(error?.code ?? error?.name ?? 'stream-read-failed').slice(0, 120),
        retryable: false,
        providerId: config.providerId,
        cause: error,
        kind: ERROR_KIND.STREAM_INTERRUPTED,
        phase: ATTEMPT_PHASE.STREAM,
        receivedHeaders: true,
        receivedOutput: true,
        elapsedMs: now() - startedAt,
        metrics: {mode: 'streaming', startedAt, headersAt}
      });
    }
    control.cleanup();
    const result = accumulator.result();
    const finishedAt = now();
    const metrics = {
      ...streamMetrics,
      mode: 'streaming',
      startedAt,
      headersAt,
      finishedAt,
      timeToHeadersMs: headersAt - startedAt,
      timeToFirstTokenMs: streamMetrics.firstEventAt === null
        ? null
        : streamMetrics.firstEventAt - startedAt,
      receivedHeaders: true
    };
    if (result.error) {
      throw streamErrorMessage(
        config.providerId,
        result.error.message ?? result.error.type ?? result.error.code,
        metrics
      );
    }
    if (!result.finishReason && !result.done) {
      throw streamInterruptedError(config.providerId, 'stream-ended-without-finish', metrics);
    }
    const text = result.text;
    if (!text) {
      throw emptyContentError({
        providerId: config.providerId,
        response,
        finishReason: result.finishReason,
        reasoningChars: result.reasoningChars,
        usage: normalizeUsage({usage: result.usage}, config.providerId),
        metrics,
        elapsedMs: finishedAt - startedAt,
        streaming: true
      });
    }
    return {
      text,
      providerId: config.providerId,
      model: result.model ?? config.modelId,
      usage: normalizeUsage({usage: result.usage}, config.providerId),
      finishReason: result.finishReason,
      responseFormat,
      responseMode: 'streaming',
      routedProvider: result.routedProvider ?? null,
      rawCost: result.usage?.cost ?? null,
      reasoningChars: result.reasoningChars ?? 0,
      requestBytes,
      metrics,
      raw: null
    };
  }

  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    control.cleanup();
    if (control.flags.externalAborted) throw cancelError(config.providerId);
    throw new ProviderHttpError(PROVIDER_ERROR.FORMAT, {
      status: response.status,
      detail: 'invalid-json-body',
      providerId: config.providerId,
      cause: error,
      kind: ERROR_KIND.INVALID_RESPONSE,
      receivedHeaders: true,
      phase: ATTEMPT_PHASE.BODY,
      elapsedMs: now() - startedAt,
      metrics: {mode: streaming ? 'streaming-ignored' : 'non_streaming', startedAt, headersAt}
    });
  }
  control.cleanup();
  const finishedAt = now();
  const metrics = {
    mode: streaming ? 'non_streaming_fallback' : 'non_streaming',
    startedAt,
    headersAt,
    finishedAt,
    timeToHeadersMs: headersAt - startedAt,
    timeToFirstByteMs: headersAt - startedAt,
    streamDurationMs: finishedAt - headersAt,
    totalMs: finishedAt - startedAt,
    receivedHeaders: true
  };
  const text = contentFromOpenAI(payload).trim();
  if (!text) {
    throw emptyContentError({
      providerId: config.providerId,
      response,
      finishReason: finishFromOpenAI(payload),
      reasoningChars: reasoningCharsFromPayload(payload),
      usage: normalizeUsage(payload, config.providerId),
      metrics,
      elapsedMs: finishedAt - startedAt,
      streaming: false
    });
  }
  onProgress?.({receivedOutput: true, firstTokenAt: finishedAt});
  return {
    text,
    providerId: config.providerId,
    model: payload?.model ?? config.modelId,
    usage: normalizeUsage(payload, config.providerId),
    finishReason: finishFromOpenAI(payload),
    responseFormat,
    responseMode: 'non_streaming',
    routedProvider: payload?.provider ?? null,
    rawCost: payload?.usage?.cost ?? null,
    reasoningChars: reasoningCharsFromPayload(payload),
    requestBytes,
    metrics,
    raw: null
  };
}

/* ------------------------------------------------------------ Anthropic family */

export async function callAnthropic({
  config,
  apiKey,
  messages,
  maxTokens = 4096,
  responseSchema = null,
  fetchImpl = globalThis.fetch,
  signal = null,
  timeoutMs = 180000,
  idleTimeoutMs = 60000,
  streaming = false,
  now = Date.now,
  onProgress = null,
  sessionId = null
}) {
  if (!apiKey) {
    throw new ProviderHttpError(PROVIDER_ERROR.CONFIG, {
      detail: 'api-key-required',
      providerId: config.providerId,
      kind: ERROR_KIND.CONFIG
    });
  }
  const providerHeaders = providerRequestHeaders(config, {sessionId});
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => String(message.content ?? ''))
    .join('\n\n');
  const turns = messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: String(message.content ?? '')
    }));
  const body = {
    model: config.modelId,
    max_tokens: Math.max(64, Math.min(Number(maxTokens) || 4096, 32000)),
    temperature: 0,
    system,
    messages: turns.length > 0 ? turns : [{role: 'user', content: 'Return a JSON object.'}]
  };
  if (streaming) body.stream = true;
  // Anthropic Messages has no portable json_schema parameter across models;
  // the prompt builder includes the schema and asks for JSON only.
  const startedAt = now();
  const bodyText = JSON.stringify(body);
  const requestBytes = Buffer.byteLength(bodyText, 'utf8');
  const control = createRequestControl({externalSignal: signal, headerTimeoutMs: timeoutMs});
  let response;
  try {
    response = await fetchImpl(joinUrl(config.baseUrl, '/messages'), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: streaming ? 'text/event-stream, application/json' : 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': getProvider('anthropic')?.anthropicVersion ?? '2023-06-01',
        ...providerHeaders
      },
      body: bodyText,
      signal: control.signal
    });
  } catch (error) {
    control.cleanup();
    const failure = transportError(error, {
      providerId: config.providerId,
      control,
      startedAt,
      now,
      timeoutMs
    });
    failure.requestBytes = requestBytes;
    throw failure;
  }
  const headersAt = now();
  control.markHeaders();
  onProgress?.({receivedHeaders: true, headersAt});
  const contentType = String(response.headers?.get?.('content-type') ?? '').toLowerCase();
  const isEventStream = contentType.includes('text/event-stream');

  if (!response.ok) {
    const payload = await safeJson(response);
    control.cleanup();
    const failure = errorFromResponse(response, payload, config.providerId);
    failure.elapsedMs = now() - startedAt;
    failure.requestBytes = requestBytes;
    throw failure;
  }

  if (streaming && isEventStream) {
    const accumulator = createStreamAccumulator({protocol: 'anthropic'});
    let reportedOutput = false;
    const reportOutput = () => {
      if (reportedOutput || accumulator.state.text.length === 0) return;
      reportedOutput = true;
      onProgress?.({receivedOutput: true, firstTokenAt: now()});
    };
    let streamMetrics;
    try {
      streamMetrics = await consumeEventStream(response, {
        signal,
        idleTimeoutMs,
        now,
        abort: () => control.controller.abort(),
        onEvent: (event, data) => {
          accumulator.add(event, data);
          reportOutput();
        }
      });
    } catch (error) {
      control.cleanup();
      if (error instanceof StreamIdleTimeoutError) {
        throw timeoutFromIdle(error, {
          providerId: config.providerId,
          control,
          startedAt,
          now,
          timeoutMs,
          metrics: {mode: 'streaming', startedAt, headersAt}
        });
      }
      if (control.flags.externalAborted) throw cancelError(config.providerId);
      throw new ProviderHttpError(PROVIDER_ERROR.STREAM_INTERRUPTED, {
        detail: String(error?.code ?? error?.name ?? 'stream-read-failed').slice(0, 120),
        retryable: false,
        providerId: config.providerId,
        cause: error,
        kind: ERROR_KIND.STREAM_INTERRUPTED,
        phase: ATTEMPT_PHASE.STREAM,
        receivedHeaders: true,
        receivedOutput: true,
        elapsedMs: now() - startedAt,
        metrics: {mode: 'streaming', startedAt, headersAt}
      });
    }
    control.cleanup();
    const result = accumulator.result();
    const finishedAt = now();
    const metrics = {
      ...streamMetrics,
      mode: 'streaming',
      startedAt,
      headersAt,
      finishedAt,
      timeToHeadersMs: headersAt - startedAt,
      timeToFirstTokenMs: streamMetrics.firstEventAt === null
        ? null
        : streamMetrics.firstEventAt - startedAt,
      receivedHeaders: true
    };
    if (result.error) {
      throw streamErrorMessage(
        config.providerId,
        result.error.message ?? result.error.type ?? result.error.code,
        metrics
      );
    }
    if (!result.finishReason && !result.done) {
      throw streamInterruptedError(config.providerId, 'stream-ended-without-finish', metrics);
    }
    if (!result.text) {
      throw emptyContentError({
        providerId: config.providerId,
        response,
        finishReason: result.finishReason,
        reasoningChars: 0,
        usage: normalizeUsage({usage: result.usage}),
        metrics,
        elapsedMs: finishedAt - startedAt,
        streaming: true
      });
    }
    return {
      text: result.text,
      providerId: config.providerId,
      model: result.model ?? config.modelId,
      usage: normalizeUsage({usage: result.usage}),
      finishReason: result.finishReason,
      responseFormat: 'prompt',
      responseMode: 'streaming',
      routedProvider: null,
      rawCost: null,
      reasoningChars: result.reasoningChars ?? 0,
      requestBytes,
      metrics,
      raw: null
    };
  }

  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    control.cleanup();
    if (control.flags.externalAborted) throw cancelError(config.providerId);
    throw new ProviderHttpError(PROVIDER_ERROR.FORMAT, {
      status: response.status,
      detail: 'invalid-json-body',
      providerId: config.providerId,
      cause: error,
      kind: ERROR_KIND.INVALID_RESPONSE,
      receivedHeaders: true,
      phase: ATTEMPT_PHASE.BODY,
      elapsedMs: now() - startedAt,
      metrics: {mode: streaming ? 'streaming-ignored' : 'non_streaming', startedAt, headersAt}
    });
  }
  control.cleanup();
  const finishedAt = now();
  const metrics = {
    mode: streaming ? 'non_streaming_fallback' : 'non_streaming',
    startedAt,
    headersAt,
    finishedAt,
    timeToHeadersMs: headersAt - startedAt,
    timeToFirstByteMs: headersAt - startedAt,
    streamDurationMs: finishedAt - headersAt,
    totalMs: finishedAt - startedAt,
    receivedHeaders: true
  };
  const text = Array.isArray(payload?.content)
    ? payload.content.filter((part) => part?.type === 'text').map((part) => part.text).join('').trim()
    : '';
  if (!text) {
    throw emptyContentError({
      providerId: config.providerId,
      response,
      finishReason: payload?.stop_reason === 'max_tokens' ? 'length' : (payload?.stop_reason ?? null),
      reasoningChars: 0,
      usage: normalizeUsage(payload),
      metrics,
      elapsedMs: finishedAt - startedAt,
      streaming: false
    });
  }
  const usage = normalizeUsage(payload);
  onProgress?.({receivedOutput: true, firstTokenAt: finishedAt});
  return {
    text,
    providerId: config.providerId,
    model: payload?.model ?? config.modelId,
    usage,
    finishReason: payload?.stop_reason === 'max_tokens' ? 'length' : (payload?.stop_reason ?? null),
    responseFormat: 'prompt',
    responseMode: 'non_streaming',
    routedProvider: null,
    rawCost: null,
    reasoningChars: 0,
    requestBytes,
    metrics,
    raw: null
  };
}

export async function callProvider(config, options) {
  if (config.protocol === 'anthropic') return callAnthropic({config, ...options});
  return callOpenAICompatible({config, ...options});
}

async function readModelCatalog(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Missing catalog response');
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8 * 1024 * 1024) {
        await reader.cancel();
        throw new Error('Catalog response too large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
}

/** Best-effort provider model listing, used by the settings UI. */
export async function listProviderModels({
  config,
  apiKey,
  fetchImpl = globalThis.fetch,
  signal = null,
  timeoutMs = 30000,
  now = Date.now,
  sessionId = null,
  includeAll = false
}) {
  const url = modelsUrlFor(config);
  await assertSafeResolvedUrl(url, {
    allowLocalNetwork: config.allowLocalNetwork === true
  });
  const headers = {
    accept: 'application/json',
    ...providerRequestHeaders(config, {
      // A catalogue request is not a conversation, but Console asks clients to
      // send a session id on every request. A stable per-provider/region id is
      // enough; it never mixes two providers or plans.
      sessionId: sessionId ?? providerSessionId(
        'models', config.providerId, config.regionId ?? '', config.baseUrl ?? ''
      )
    })
  };
  if (apiKey) {
    if (config.protocol === 'anthropic') {
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = getProvider('anthropic')?.anthropicVersion ?? '2023-06-01';
    } else if (config.providerId === 'gemini') {
      headers['x-goog-api-key'] = apiKey;
    } else {
      headers.authorization = `Bearer ${apiKey}`;
    }
  }
  const control = createRequestControl({externalSignal: signal, headerTimeoutMs: timeoutMs});
  const startedAt = now();
  const requestUrl = new URL(url);
  const seen = new Set();
  const models = new Map();
  try {
    for (let page = 1; page <= 50; page += 1) {
      if (config.providerId === 'dashscope' && config.discoveryWorkspace) {
        requestUrl.searchParams.set('page_no', String(page));
        requestUrl.searchParams.set('page_size', '20');
      }
      const response = await fetchImpl(requestUrl.href, {
        method: 'GET', headers, signal: control.signal, redirect: 'error'
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw errorFromResponse(response, null, config.providerId);
      }
      const payload = await readModelCatalog(response);
      const list = payload?.data ?? payload?.models ?? payload?.output?.models ?? payload;
      if (!Array.isArray(list) || payload?.success === false) throw new Error('Invalid catalog');
      for (const entry of list) {
        if (models.size >= 5000) throw new Error('Catalog model limit');
        const model = normalizeModelEntry(entry, config);
        if (model.id && (includeAll || config.providerId !== 'opencode' || !entry.type || entry.type === 'chat')) {
          models.set(model.id, model);
        }
      }
      let cursor;
      let param;
      if (config.providerId === 'anthropic' && payload.has_more) {
        cursor = payload.last_id;
        param = 'after_id';
      } else if (config.providerId === 'gemini' && payload.nextPageToken) {
        cursor = payload.nextPageToken;
        param = 'pageToken';
      } else if (config.providerId === 'dashscope' && page * 20 < payload.output?.total) {
        continue;
      } else {
        return [...models.values()];
      }
      if (typeof cursor !== 'string' || !cursor || seen.has(cursor)) throw new Error('Invalid catalog cursor');
      seen.add(cursor);
      requestUrl.searchParams.set(param, cursor);
    }
    throw new Error('Catalog page limit');
  } catch (error) {
    if (error instanceof ProviderHttpError) throw error;
    throw transportError(error, {
      providerId: config.providerId, control, startedAt, now, timeoutMs
    });
  } finally {
    control.cleanup();
  }
}

function modelLimit(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function normalizeModelEntry(entry, config) {
  const provider = config.providerId;
  const nativeId = entry?.id ?? entry?.model ?? entry?.name;
  const id = typeof nativeId === 'string' && nativeId.length <= 200
    ? (provider === 'gemini' ? nativeId.replace(/^models\//, '') : nativeId).trim()
    : '';
  const name = String(entry?.displayName ?? entry?.display_name ?? entry?.name ?? id).slice(0, 200);
  const capability = entry?.capabilities;
  const supported = Array.isArray(entry?.supported_parameters) ? entry.supported_parameters : [];
  const modalities = (value) => Array.isArray(value)
    ? value.filter((item) => typeof item === 'string').map((item) => item.toLowerCase()) : null;
  const input = modalities(entry?.architecture?.input_modalities ?? entry?.input_modalities
    ?? entry?.modalities?.input ?? entry?.inference_metadata?.request_modality);
  const output = modalities(entry?.architecture?.output_modalities ?? entry?.output_modalities
    ?? entry?.modalities?.output ?? entry?.inference_metadata?.response_modality);
  const preset = getProvider(provider)?.presets?.find((item) =>
    item.id === id && (!item.regionIds?.length || item.regionIds.includes(config.regionId)));
  const explicitChat = {
    anthropic: true,
    gemini: Array.isArray(entry?.supportedGenerationMethods)
      ? entry.supportedGenerationMethods.includes('generateContent') : null,
    mistral: capability?.completion_chat,
    opencode: entry?.type ? entry.type === 'chat' : null,
    dashscope: Array.isArray(capability) ? capability.some((item) => item === 'TG' || item === 'Reasoning') : null,
    xai: typeof entry?.completion_text_token_price === 'number' ? true : null
  }[provider];
  const nonTextId = /(?:^|[-/:])(?:embeddings?|moderation|whisper|tts|transcrib[^-]*|realtime|dall-e|image|audio|imagen[^-]*|veo[^-]*)(?:$|[-.])/i.test(id);
  const text = explicitChat === false || nonTextId
    || (Array.isArray(input) && !input.includes('text'))
    || (Array.isArray(output) && !output.includes('text'))
    ? false : (explicitChat === true || Boolean(preset) || (input?.includes?.('text') && output?.includes?.('text')) ? true : null);
  const parsed = provider === 'openrouter' ? pricingFromOpenRouterModel(entry)
    : (provider === 'opencode' && config.regionId !== 'go' ? pricingFromOpenCodeModel(entry)
      : (provider === 'xai' && entry ? pricingFromXaiModel(entry) : null));
  const tieredPricing = provider === 'xai' ? entry?.long_context_threshold > 0
    : (provider === 'dashscope' && Array.isArray(entry?.prices)
      && entry.prices.some((tier) => tier?.range_name !== 'Default'));
  const pricing = tieredPricing ? null : (parsed?.pricing ?? preset?.pricing ?? null);
  const pricingStatus = pricing ? (parsed?.pricing ? parsed.pricingStatus : preset?.pricingStatus) : (parsed?.pricingStatus ?? null);
  return {
    id, name, providerId: provider, text,
    unavailable: entry?.available === false || entry?.archived === true
      || ['disabled', 'unavailable', 'retired'].includes(entry?.status ?? entry?.lifecycle),
    deprecated: Boolean(entry?.deprecated || entry?.deprecation || entry?.retires_at || entry?.expiration_date || Object.keys(entry?.inference_offline_info ?? {}).length
      || ['deprecated', 'retiring'].includes(entry?.status ?? entry?.lifecycle)
      || (provider === 'plamo' && id === 'plamo-3.0-prime')),
    provisional: /(?:^|[-/:])(?:preview|experimental|exp|beta|trial|free)(?:$|[-.:])/i.test(id)
      || entry?.type === 'fine-tuned' || id.startsWith('ft:'),
    contextLength: modelLimit(entry?.context_length ?? entry?.max_context_length ?? entry?.context_window
      ?? entry?.model_info?.context_window ?? entry?.max_model_len ?? entry?.max_input_tokens ?? entry?.inputTokenLimit ?? entry?.limit?.context
      ?? entry?.top_provider?.context_length) ?? (id === 'plamo-3.1-prime' && provider === 'plamo' ? 262144 : null),
    maxOutputTokens: modelLimit(entry?.outputTokenLimit ?? entry?.model_info?.max_output_tokens ?? entry?.max_output_tokens ?? entry?.max_tokens
      ?? entry?.limit?.output ?? entry?.top_provider?.max_completion_tokens)
      ?? (id === 'plamo-3.1-prime' && provider === 'plamo' ? 20480 : null),
    pricingStatus, pricing,
    pricingSource: pricing ? (parsed?.pricing ? 'live' : 'reference') : 'unknown',
    tieredPricing,
    reasoning: Array.isArray(capability?.reasoning_effort) ? true : typeof capability?.reasoning === 'boolean' ? capability.reasoning
      : (typeof entry?.thinking === 'boolean' ? entry.thinking : null),
    structuredOutputs: supported.includes('structured_outputs') || entry?.features?.includes?.('structured-outputs') ? true
      : (supported.includes('response_format') ? 'response_format'
        : (typeof capability?.structured_output === 'boolean' ? capability.structured_output : null)),
    description: typeof entry?.description === 'string' ? entry.description.slice(0, 500) : null,
    free: pricingStatus === 'api_free',
    raw: entry
  };
}
