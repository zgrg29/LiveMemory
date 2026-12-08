import {readFileSync} from 'node:fs';
import {callProvider, listProviderModels, ProviderHttpError, PROVIDER_ERROR} from './adapters.mjs';
import {PRICING_STATUS} from './catalog.mjs';
import {providerSessionId} from './session.mjs';
import {addUsage, estimateTokensFromText} from './pricing.mjs';
import {assertSafeResolvedUrl} from './url-safety.mjs';
import {resolveMaxCompletionTokens} from '../batching/tokens.mjs';
import {assembleSessionAnswer, assembleMemoryCompact, buildMemoryRefs} from '../api/compact.mjs';
import {validateAgainstSchema} from '../import/schema-validator.mjs';

const RESULT_SCHEMA_V13 = JSON.parse(readFileSync(
  new URL('../schemas/analysis-result-v1.3.schema.json', import.meta.url),
  'utf8'
));

/**
 * Capability verification.
 *
 * HTTP 200 is not "the model works". Each stage is separate:
 *   network -> auth -> text -> json -> session -> memory
 *
 * The memory probe is a synthetic LiveMemory-style task: three viewers, mixed
 * languages, one viewer with no semantic evidence, explicit evidence seqs. A
 * model only gets `capabilities.memory=true` if it returns all three refs and
 * legal evidence. The result is tied to provider + region + model + time and is
 * invalidated when any of those change.
 */

const SYSTEM = 'You are a JSON-only test responder for LiveMemory. Follow the requested JSON shape exactly. Do not add prose.';

function extractJson(text) {
  const source = String(text ?? '').trim().replace(/^```[A-Za-z0-9_-]*\s*/, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(source);
  } catch {
    const start = source.indexOf('{');
    const end = source.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(source.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function stageError(error) {
  if (error instanceof ProviderHttpError) {
    // Do not call this field `status`: stage objects also use `status` for their
    // passed/failed state. Spreading an HTTP `status` over it previously turned
    // a hard 403 into a numeric stage status and made the whole test look
    // "partial" instead of "failed".
    return {code: error.code, httpStatus: error.status, detail: error.detail};
  }
  return {code: 'PROVIDER_TEST_FAILED', detail: String(error?.message ?? error?.name ?? 'unknown').slice(0, 200)};
}

const JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ok'],
  properties: {ok: {type: 'boolean'}}
};

const SESSION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['session_topics'],
  properties: {
    session_topics: RESULT_SCHEMA_V13.properties.session_topics
  }
};

const MEMORY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['viewers'],
  properties: {
    viewers: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['ref', 'memory'],
        properties: {
          ref: {type: 'integer', minimum: 1, maximum: 3},
          memory: {
            type: 'object',
            additionalProperties: false,
            required: ['no_new_information', 'operations'],
            properties: {
              no_new_information: {type: 'boolean'},
              operations: {
                type: 'array',
                maxItems: 4,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['op', 'kind', 'topic', 'statement', 'certainty', 'evidence'],
                  properties: {
                    op: {enum: ['add', 'confirm']},
                    kind: {enum: ['interest', 'topic']},
                    topic: {type: 'string'},
                    statement: {type: 'string'},
                    certainty: {enum: ['stated']},
                    evidence: {type: 'array', items: {type: 'integer'}, minItems: 1, maxItems: 2}
                  }
                }
              }
            }
          }
        }
      }
    }
  }
};

function memoryProbeMessages() {
  return [
    {role: 'system', content: SYSTEM},
    {
      role: 'user',
      content: [
        'Synthetic LiveMemory memory test. Three viewers, each assigned a ref:',
        'ref 1: viewer "A" / seq 1: "I started learning guitar last month."',
        'ref 2: viewer "B" / seq 2: "最近は絵を描くのが楽しいです。"',
        'ref 3: viewer "C" has no chat excerpt (gift only).',
        'Return exactly one JSON object:',
        '{"viewers":[{"ref":1,"memory":{"no_new_information":false,"operations":[{"op":"add","kind":"interest","topic":"guitar","statement":"started learning guitar","certainty":"stated","evidence":[1]}]}},{"ref":2,"memory":{"no_new_information":false,"operations":[{"op":"add","kind":"interest","topic":"drawing","statement":"enjoys drawing","certainty":"stated","evidence":[2]}]}},{"ref":3,"memory":{"no_new_information":true,"operations":[]}}]}',
        'Rules: cover refs 1, 2 and 3 exactly once. Never invent a ref. Only use evidence seq 1 for ref 1 and seq 2 for ref 2; ref 3 has no evidence and must be no_new_information. Write the natural-language values in English and keep JSON keys, enum values and ids unchanged. JSON only.'
      ].join('\n')
    }
  ];
}

function validateMemoryProbe(object) {
  const viewers = Array.isArray(object?.viewers) ? object.viewers : null;
  if (!viewers || viewers.length !== 3) return {ok: false, code: 'MEMORY_COVERAGE'};
  const byRef = new Map();
  for (const viewer of viewers) {
    const ref = Number(viewer?.ref);
    if (![1, 2, 3].includes(ref) || byRef.has(ref)) return {ok: false, code: 'MEMORY_REF'};
    // The provider contract is compact: {ref, memory:{...}}. Accept the older
    // flat shape only as a capability-probe compatibility path.
    byRef.set(ref, viewer.memory && typeof viewer.memory === 'object'
      ? {ref, ...viewer.memory}
      : viewer);
  }
  if (byRef.size !== 3) return {ok: false, code: 'MEMORY_COVERAGE'};
  for (const ref of [1, 2]) {
    const viewer = byRef.get(ref);
    if (viewer.no_new_information === true || !Array.isArray(viewer.operations) || viewer.operations.length === 0) {
      return {ok: false, code: 'MEMORY_SEMANTIC_MISSING'};
    }
    for (const operation of viewer.operations) {
      if (!Array.isArray(operation.evidence) || operation.evidence.length === 0) {
        return {ok: false, code: 'MEMORY_EVIDENCE_MISSING'};
      }
      if (!operation.evidence.every((seq) => Number(seq) === ref)) {
        return {ok: false, code: 'MEMORY_EVIDENCE_OTHER_VIEWER'};
      }
    }
  }
  const noSemantic = byRef.get(3);
  if (noSemantic.no_new_information !== true || (Array.isArray(noSemantic.operations) && noSemantic.operations.length > 0)) {
    return {ok: false, code: 'MEMORY_ZERO_EXCERPT'};
  }
  return {ok: true, code: null};
}

function wasStructured(result) {
  return result?.responseFormat === 'json_schema';
}

/**
 * A provider rejected the requested output format rather than the task.
 * Falling back to prompt-guided JSON keeps the model usable; every other 400/422
 * stays a hard failure so a real configuration error is not masked. The match is
 * deliberately narrow: a generic 400 that merely contains the word "schema" is
 * not assumed to be about `response_format`.
 */
function isResponseFormatRejection(error) {
  if (!(error instanceof ProviderHttpError)) return false;
  const status = Number(error.status);
  if (status !== 400 && status !== 422) return false;
  return /response_?format|json_schema|json_object|structured_?outputs?/i
    .test(String(error.detail ?? ''));
}

/**
 * Run all capability stages. The caller must have already obtained explicit
 * spend confirmation for paid/unknown models.
 */
export async function verifyProviderConfig({
  config,
  apiKey = null,
  fetchImpl = globalThis.fetch,
  signal = null,
  now = Date.now,
  timeoutMs = 120000,
  stages: requestedStages = null,
  multiline = false
} = {}) {
  const startedAt = now();
  // A capability test is its own short conversation: every probe stage shares
  // one id, and a new test run gets a new one. It never leaks into a real
  // analysis job.
  const probeSessionId = providerSessionId(
    'verify',
    config.id ?? config.providerId,
    config.regionId ?? '',
    config.modelId ?? '',
    config.baseUrl ?? '',
    startedAt
  );
  const stages = {};
  try {
    await assertSafeResolvedUrl(config.baseUrl, {
      allowLocalNetwork: config.allowLocalNetwork === true
    });
  } catch (error) {
    stages.network = {status: 'failed', code: error?.code ?? 'URL_BLOCKED', detail: 'base-url-rejected'};
    return {
      status: 'failed',
      startedAt,
      at: new Date(now()).toISOString(),
      durationMs: now() - startedAt,
      providerId: config.providerId,
      regionId: config.regionId,
      modelId: config.modelId,
      capabilities: {
        network: false, auth: false, text: false, json: false, structuredOutputs: false,
        session: false, memory: false, multilingual: false,
        testedAt: new Date(now()).toISOString(), model: config.modelId,
        providerId: config.providerId, regionId: config.regionId
      },
      stages,
      error: error?.code ?? 'URL_BLOCKED'
    };
  }
  const capabilities = {
    network: false,
    auth: false,
    text: false,
    json: false,
    structuredOutputs: false,
    session: false,
    memory: false,
    multilingual: false,
    testedAt: null,
    model: config.modelId,
    providerId: config.providerId,
    regionId: config.regionId
  };
  const want = (stage) => !requestedStages || requestedStages.includes(stage);
  let fatal = null;

  const setStage = (name, status, extra = {}) => {
    stages[name] = {status, ...extra};
  };

  // 1. Network / authentication via the model catalogue where available.
  if (want('network') || want('auth')) {
    const started = now();
    try {
      if (config.supportsModelList && apiKey) {
        await listProviderModels({config, apiKey, fetchImpl, signal, timeoutMs, sessionId: probeSessionId});
        capabilities.network = true;
        capabilities.auth = true;
        setStage('network', 'passed', {durationMs: now() - started});
        setStage('auth', 'passed', {durationMs: now() - started});
      } else {
        // No catalogue endpoint (or no key for a custom local server): the text
        // probe is the first real network/auth test.
        setStage('network', 'skipped', {reason: 'no-model-list-endpoint'});
        setStage('auth', 'skipped', {reason: 'deferred-to-text'});
      }
    } catch (error) {
      const info = stageError(error);
      if (info.code === PROVIDER_ERROR.AUTH && error.status === 401) {
        capabilities.network = true;
        setStage('network', 'passed', {durationMs: now() - started});
        setStage('auth', 'failed', {durationMs: now() - started, ...info});
        fatal = info;
      } else {
        setStage('network', 'failed', {durationMs: now() - started, ...info});
        // A catalog permission, outage, or unsupported GET does not establish
        // that the separately authorized generation endpoint is unavailable.
        setStage('auth', 'skipped', {reason: 'deferred-to-text'});
      }
    }
  }

  // A provider that declares structured-output support is probed once with
  // `response_format: json_schema`. Models (or aggregator routes) that reject
  // the format must not fail the whole capability test: one bounded downgrade to
  // `json_object` keeps the prompt-side schema contract and still proves the
  // model can answer JSON. `capabilities.structuredOutputs` is only reported
  // true after a non-trivial schema (the session shape) was accepted.
  const unstructuredFormat = config.providerId === 'plamo' ? 'none' : 'json_object';
  let structuredAllowed = config.supportsStructuredOutputs === true;
  let formatFallbacks = 0;

  const call = async (stage, messages, maxTokens, schema = null, options = {}) => {
    if (fatal) return null;
    const started = now();
    const format = schema
      ? (options.format ?? (structuredAllowed ? 'json_schema' : unstructuredFormat))
      : 'none';
    // Reasoning models need headroom for hidden reasoning inside the total
    // output cap; without it the 64-token JSON probe can be consumed by thinking
    // and look like an empty answer.
    const maxCompletionTokens = resolveMaxCompletionTokens({
      providerId: config.providerId,
      modelId: config.modelId,
      answerTokens: maxTokens
    });
    try {
      const result = await callProvider(config, {
        apiKey,
        messages,
        maxTokens,
        ...(maxCompletionTokens ? {maxCompletionTokens} : {}),
        responseSchema: schema,
        responseFormat: format,
        fetchImpl,
        signal,
        timeoutMs,
        sessionId: probeSessionId
      });
      capabilities.network = true;
      capabilities.auth = true;
      const stageUsage = result.usage ? {
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        reasoningTokens: result.usage.reasoningTokens,
        cachedInputTokens: result.usage.cachedInputTokens,
        cacheWriteInputTokens: result.usage.cacheWriteInputTokens,
        providerReportedCost: result.usage.providerReportedCost
      } : null;
      setStage(stage, 'passed', {
        durationMs: now() - started,
        finishReason: result.finishReason,
        format: result.responseFormat,
        usage: stageUsage
      });
      return result;
    } catch (error) {
      const info = stageError(error);
      setStage(stage, 'failed', {durationMs: now() - started, ...info});
      if (info.code === PROVIDER_ERROR.AUTH) capabilities.auth = false;
      call.lastError = error;
      fatal = info;
      return null;
    }
  };
  call.lastError = null;

  /**
   * Fall back from a rejected response format. Returns the retried result, or
   * null when no retry was applicable. Only a 400/422 whose message points at
   * the output format or the schema is treated this way; every other client
   * error stays fatal.
   */
  const fallBackFromFormat = async (stage, messages, maxTokens, schema) => {
    const error = call.lastError;
    if (!structuredAllowed || formatFallbacks >= 1 || !isResponseFormatRejection(error)) return null;
    formatFallbacks += 1;
    structuredAllowed = false;
    fatal = null;
    const result = await call(stage, messages, maxTokens, schema, {format: unstructuredFormat});
    if (result && stages[stage]?.status === 'passed') {
      stages[stage] = {
        ...stages[stage],
        formatFallbackFrom: 'json_schema',
        formatFallbackReason: String(error?.detail ?? 'response-format-rejected').slice(0, 160)
      };
    }
    return result ?? null;
  };

  // 2. Text.
  if (want('text') && !fatal) {
    const result = await call('text', [
      {role: 'system', content: SYSTEM},
      {role: 'user', content: 'Reply with exactly: OK'}
    ], 32);
    if (result && result.text.trim().toUpperCase().includes('OK')) capabilities.text = true;
  }

  // 3. JSON.
  if (want('json') && !fatal) {
    const messages = [
      {role: 'system', content: SYSTEM},
      {role: 'user', content: 'Return only {"ok":true}.'}
    ];
    let result = await call('json', messages, 64, JSON_SCHEMA);
    if (!result) result = await fallBackFromFormat('json', messages, 64, JSON_SCHEMA);
    if (result) {
      const object = extractJson(result.text);
      capabilities.json = object?.ok === true;
    }
  }

  // 4. Session analysis shape. A *non-trivial* schema is accepted here, which is
  // what proves structured output for real analysis (the tiny {"ok":true} probe
  // alone would not).
  if (want('session') && !fatal) {
    const messages = [
      {role: 'system', content: SYSTEM},
      {
        role: 'user',
        content: 'Synthetic livestream chat: A says "hello"; B says "the guitar part was great". Return only {"session_topics":{"summary":"short summary","topics":[{"title":"music","started_at":"2026-01-01T00:00:00Z","ended_at":"2026-01-01T00:01:00Z","summary":"chat discussed the guitar","key_points":["guitar"],"confidence":0.7,"evidence":"observed"}],"sentiment":[],"disputes":[],"highlights":[]}}.'
      }
    ];
    let result = await call('session', messages, 300, SESSION_SCHEMA);
    if (!result) result = await fallBackFromFormat('session', messages, 300, SESSION_SCHEMA);
    if (result) {
      const object = extractJson(result.text);
      const assembled = assembleSessionAnswer({
        answer: object,
        manifest: {
          job_id: 'aij_capability',
          batch: {batch_id: 'aij_capability-b01'},
          broadcaster_id: null,
          tasks: [{task_id: 'ses_capability-analysis'}],
          session_id: 'ses_capability',
          locale: 'en'
        }
      });
      const schemaErrors = assembled.ok
        ? validateAgainstSchema(RESULT_SCHEMA_V13, assembled.result)
        : [];
      capabilities.session = Boolean(
        assembled.ok
        && schemaErrors.length === 0
        && object?.session_topics
        && Array.isArray(object.session_topics.topics)
        && object.session_topics.topics.length >= 1
      );
      // Only a schema that passed the real session assembly counts as verified
      // structured-output support. A fallback leaves this false.
      capabilities.structuredOutputs = capabilities.session && wasStructured(result);
      if (!capabilities.session) {
        stages.session = {
          ...(stages.session ?? {}),
          status: 'failed',
          code: 'SESSION_ASSEMBLY_INVALID',
          detail: assembled.issues?.[0]?.code
            ?? schemaErrors[0]?.code
            ?? 'session probe failed local assembly/schema validation'
        };
      }
    }
  }

  // 5. Memory shape: coverage, identity refs, evidence ownership, zero excerpt.
  if (want('memory') && !fatal) {
    const messages = memoryProbeMessages();
    let result = await call('memory', messages, 900, MEMORY_SCHEMA);
    if (!result) result = await fallBackFromFormat('memory', messages, 900, MEMORY_SCHEMA);
    if (result) {
      const object = extractJson(result.text);
      const checked = validateMemoryProbe(object);
      const refs = buildMemoryRefs({
        viewers: [
          {viewer_id: 'youtube:capability_1', nickname: 'A', evidence_seqs: [1]},
          {viewer_id: 'youtube:capability_2', nickname: 'B', evidence_seqs: [2]},
          {viewer_id: 'youtube:capability_3', nickname: 'C', evidence_seqs: []}
        ]
      });
      const assembled = assembleMemoryCompact({
        answer: object,
        manifest: {
          job_id: 'aij_capability',
          batch: {batch_id: 'aij_capability-b01'},
          broadcaster_id: 'youtube:capability_broadcaster',
          tasks: [{task_id: 'ses_capability-memory'}],
          session_id: 'ses_capability',
          locale: 'en'
        },
        refs
      });
      const schemaErrors = assembled.ok
        ? validateAgainstSchema(RESULT_SCHEMA_V13, assembled.result)
        : [];
      capabilities.memory = checked.ok && assembled.ok && schemaErrors.length === 0;
      capabilities.multilingual = capabilities.memory;
      if (!capabilities.memory) {
        stages.memory = {
          ...(stages.memory ?? {}),
          status: 'failed',
          code: 'MEMORY_ASSEMBLY_INVALID',
          detail: checked.code
            ?? assembled.issues?.[0]?.code
            ?? schemaErrors[0]?.code
            ?? 'memory probe failed local assembly/schema validation'
        };
      }
    }
  }

  capabilities.testedAt = new Date(now()).toISOString();
  const relevant = requestedStages ?? ['network', 'auth', 'text', 'json', 'session', 'memory'];
  const failed = relevant.filter((stage) => stages[stage]?.status === 'failed');
  const status = failed.length === 0
    ? (capabilities.memory ? 'passed' : 'partial')
    : (capabilities.text || capabilities.session ? 'partial' : 'failed');
  // The capability test performs real, billable requests. Their usage was
  // previously only visible per stage and never summed or priced, so a user
  // pressing "Test" several times paid for calls the console never showed.
  // Sum every stage that reported usage; stages without usage stay unknown.
  let usageTotal = null;
  let usageComplete = true;
  let requestsWithUsage = 0;
  let stagesWithoutUsage = 0;
  for (const stage of Object.values(stages)) {
    if (!stage || stage.status === 'skipped') continue;
    if (!stage.usage) {
      // A failed stage may legitimately have no usage (the provider rejected the
      // request). Count it, never zero-fill it.
      if (stage.status === 'passed') usageComplete = false;
      stagesWithoutUsage += 1;
      continue;
    }
    requestsWithUsage += 1;
    usageTotal = addUsage(usageTotal, stage.usage, config.pricing ?? null);
  }
  const estimate = {
    inputTokens: estimateTokensFromText(memoryProbeMessages().map((message) => message.content).join('\n')),
    requests: Object.keys(stages).filter((key) => stages[key].status !== 'skipped').length
  };
  return {
    status,
    startedAt,
    at: new Date(now()).toISOString(),
    durationMs: now() - startedAt,
    providerId: config.providerId,
    regionId: config.regionId,
    modelId: config.modelId,
    capabilities,
    stages,
    error: failed.length > 0 ? stages[failed[0]]?.code ?? 'PROVIDER_TEST_FAILED' : null,
    usage: usageTotal,
    usageKnown: Boolean(usageTotal) && usageComplete,
    usageRequests: requestsWithUsage,
    usageUnknownStages: stagesWithoutUsage,
    estimate
  };
}

export const __internal = {extractJson, validateMemoryProbe, memoryProbeMessages, SESSION_SCHEMA, MEMORY_SCHEMA};
