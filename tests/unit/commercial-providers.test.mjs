import test from 'node:test';
import assert from 'node:assert/strict';
import {getProvider} from '../../src/ai/providers/catalog.mjs';
import {callOpenAICompatible, normalizeUsage, PROVIDER_ERROR} from '../../src/ai/providers/adapters.mjs';
import {estimateCost} from '../../src/ai/providers/pricing.mjs';
import {translationResponseOptions} from '../../src/ai/translation/protocol.mjs';

const expected = [
  ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-3.1-flash-lite'],
  ['plamo', 'https://api.platform.preferredai.jp/v1', 'plamo-3.1-prime'],
  ['sakana', 'https://api.sakana.ai/v1', 'sakana-namazu-v1.0'],
  ['xai', 'https://api.x.ai/v1', 'grok-4.20-0309-non-reasoning'],
  ['mistral', 'https://api.mistral.ai/v1', 'mistral-small-2603']
];
const schema = {type: 'object', properties: {summary: {type: 'string'}}, required: ['summary']};
const messages = [{role: 'user', content: 'こんばんは！ 今天打得真好。 Great stream!'}];
const usage = {prompt_tokens: 100, completion_tokens: 20,
  prompt_tokens_details: {cached_tokens: 25}, completion_tokens_details: {reasoning_tokens: 5},
  total_tokens: 120};

for (const [providerId, baseUrl, modelId] of expected) {
  test(`${providerId} sends multilingual text and structured output without tools`, async () => {
    const provider = getProvider(providerId);
    assert.equal(provider.regions[0].baseUrl, baseUrl);
    assert.equal(provider.presets[0].id, modelId);
    const config = {providerId, baseUrl, modelId, protocol: provider.protocol};
    const result = await callOpenAICompatible({
      config, apiKey: 'test-only', messages, responseSchema: schema, maxTokens: 32000,
      fetchImpl: async (url, options) => {
        assert.equal(url, baseUrl + '/chat/completions');
        assert.equal(options.headers.authorization, 'Bearer test-only');
        const body = JSON.parse(options.body);
        assert.equal(body.model, modelId);
        assert.deepEqual(body.messages, messages);
        assert.equal(body.response_format.type, 'json_schema');
        assert.deepEqual(body.response_format.json_schema.schema, schema);
        assert.equal(body.tools, undefined);
        assert.equal(body.web_search_options, undefined);
        assert.equal(body.max_tokens, providerId === 'plamo' ? 20480 : 32000);
        if (providerId === 'gemini') assert.equal(body.reasoning_effort, 'low');
        if (providerId === 'sakana') assert.deepEqual(body.chat_template_kwargs, {thinking: false});
        return Response.json({choices: [{message: {content: '{"summary":"ありがとう"}'}, finish_reason: 'stop'}], usage});
      }
    });
    assert.deepEqual(JSON.parse(result.text), {summary: 'ありがとう'});
    assert.equal(result.usage.reasoningTokens, 5);
    assert.equal(result.usage.outputTokens, 20);
    assert.equal(result.usage.cachedInputTokens, 25);
    assert.equal(translationResponseOptions(config).responseFormat, providerId === 'plamo' ? 'json_schema' : 'json_object');
  });
}

test('Japanese yen and cached USD rates use their own currencies', () => {
  const estimate = (id) => estimateCost({pricing: getProvider(id).presets[0].pricing,
    inputTokens: 1_000_000, cachedInputTokens: 500_000, outputTokens: 1_000_000});
  assert.equal(estimate('plamo').amount, 310);
  assert.equal(estimate('plamo').currency, 'JPY');
  assert.equal(estimate('sakana').amount, 4.55);
  assert.equal(estimate('sakana').currency, 'USD');
});

test('reasoning billed separately is counted once when confirmed by the total', () => {
  const payload = {usage: {...usage, total_tokens: 125}};
  for (const id of ['gemini', 'xai']) {
    assert.equal(normalizeUsage(payload, id).outputTokens, 25);
    assert.equal(normalizeUsage({usage}, id).outputTokens, 20);
  }
  assert.equal(normalizeUsage(payload, 'openai').outputTokens, 20);
});

test('HTTP failures, malformed JSON, and reasoning-only truncation remain structured', async () => {
  const config = {providerId: 'gemini', modelId: 'gemini-3.1-flash-lite',
    baseUrl: getProvider('gemini').regions[0].baseUrl};
  const call = (fetchImpl) => callOpenAICompatible({config, apiKey: 'test-only', messages, fetchImpl});
  for (const status of [401, 403, 429, 500, 503]) {
    await assert.rejects(call(async () => Response.json({error: {message: 'simulated'}}, {status})), {status});
  }
  await assert.rejects(call(async () => new Response('not json')), {code: PROVIDER_ERROR.FORMAT});
  await assert.rejects(call(async () => Response.json({choices: [
    {message: {content: null, reasoning_content: 'internal'}, finish_reason: 'length'}
  ], usage})), (error) => error.finishReason === 'length' && error.usage.reasoningTokens === 5);
});

test('a stalled provider is aborted at the configured header timeout', async () => {
  const config = {providerId: 'mistral', modelId: 'mistral-small-2603',
    baseUrl: getProvider('mistral').regions[0].baseUrl};
  await assert.rejects(callOpenAICompatible({
    config, messages, timeoutMs: 20,
    fetchImpl: async (_url, {signal}) => new Promise((resolve, reject) => {
      const keepAlive = setTimeout(resolve, 1000);
      signal.addEventListener('abort', () => {
        clearTimeout(keepAlive);
        reject(signal.reason);
      }, {once: true});
    })
  }), {code: PROVIDER_ERROR.TIMEOUT});
});
