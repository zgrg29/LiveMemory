import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {listProviderModels} from '../../src/ai/providers/adapters.mjs';
import {PROVIDER_CATALOG} from '../../src/ai/providers/catalog.mjs';
import {discoverModels, recommendModels} from '../../src/ai/providers/discovery.mjs';
import {createTempDir} from '../helpers/temp-dir.mjs';

function config(providerId, regionId) {
  const provider = PROVIDER_CATALOG.find((item) => item.id === providerId);
  const region = provider.regions.find((item) => item.id === regionId) ?? provider.regions[0];
  return {providerId, protocol: provider.protocol, regionId: region.id, baseUrl: region.baseUrl};
}

for (const provider of PROVIDER_CATALOG) {
  for (const region of provider.regions) {
    test(`model discovery request and response for ${provider.id}/${region.id}`, async () => {
      const settings = config(provider.id, region.id);
      let calls = 0;
      if (provider.id === 'minimax') {
        const result = await discoverModels({config: settings, apiKey: 'fixture', fetchImpl: () => { calls += 1; }});
        assert.equal(result.state, 'unsupported');
        assert.equal(calls, 0);
        return;
      }
      if (provider.id === 'dashscope') settings.discoveryWorkspace = 'test-workspace';
      if (provider.id === 'custom') {
        settings.baseUrl = 'http://127.0.0.1:8050/v1';
        settings.allowLocalNetwork = true;
      }
      const key = 'fixture';
      const models = await listProviderModels({
        config: settings, apiKey: key,
        fetchImpl: async (url, options) => {
          calls += 1;
          assert.equal(options.redirect, 'error');
          assert.equal(options.method, 'GET');
          if (provider.id === 'anthropic') {
            assert.equal(url, region.baseUrl + '/models');
            assert.equal(options.headers['x-api-key'], key);
            assert.equal(options.headers['anthropic-version'], '2023-06-01');
            return Response.json({data: [{id: 'fixture-model', display_name: 'Claude fixture'}], has_more: false});
          }
          if (provider.id === 'gemini') {
            assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models');
            assert.equal(options.headers['x-goog-api-key'], key);
            return Response.json({models: [{name: 'models/fixture-model', supportedGenerationMethods: ['generateContent']}]});
          }
          assert.equal(options.headers.authorization, 'Bearer ' + key);
          if (provider.id === 'dashscope') {
            const regionName = {'cn-beijing': 'cn-beijing', singapore: 'ap-southeast-1', us: 'us-east-1', hongkong: 'cn-hongkong'}[region.id];
            assert.equal(url, `https://test-workspace.${regionName}.maas.aliyuncs.com/api/v1/models?page_no=1&page_size=20`);
            return Response.json({success: true, output: {total: 1, models: [{model: 'fixture-model', capabilities: ['TG']}]}});
          }
          assert.equal(url, region.modelsUrl ?? settings.baseUrl + '/models');
          return Response.json({data: [{id: 'fixture-model'}]});
        }
      });
      assert.equal(calls, 1);
      assert.equal(models[0].id, 'fixture-model');
    });
  }
}

for (const [providerId, param, morePage, lastPage] of [
  ['anthropic', 'after_id', {data: [{id: 'a'}], has_more: true, last_id: 'a&b'}, {data: [{id: 'b'}]}],
  ['gemini', 'pageToken', {models: [{name: 'models/a'}], nextPageToken: 'a&b'}, {models: [{name: 'models/b'}]}]
]) {
  test(`${providerId} discovery follows a bounded same-origin cursor`, async () => {
    let calls = 0;
    const items = await listProviderModels({
      config: config(providerId), apiKey: 'fixture',
      fetchImpl: async (url) => {
        assert.equal(new URL(url).searchParams.get(param), calls === 0 ? null : 'a&b');
        return Response.json(calls++ === 0 ? morePage : lastPage);
      }
    });
    assert.deepEqual(items.map((item) => item.id), ['a', 'b']);
  });
}

test('discovery coalesces calls, stores sanitized catalog data, and backs off to stale cache', async (t) => {
  const tmp = createTempDir('model-discovery-');
  t.after(tmp.cleanup);
  let now = 1000;
  let calls = 0;
  let status = 200;
  const settings = {...config('deepseek'), id: 'account-one', credentialReference: 'reference'};
  const input = {
    config: settings, directory: tmp.dir, apiKey: 'fixture-secret', now: () => now,
    fetchImpl: async () => {
      calls += 1;
      return status === 200 ? Response.json({data: [
        {id: 'deepseek-flash', display_name: 'fixture-secret', description: 'fixture-secret'},
        {id: 'fixture-secret'}, {id: 'new-model'}, {id: 'text-embedding-4'}
      ]}) : new Response(null, {status, headers: {'retry-after': '180'}});
    }
  };
  const [fresh, same] = await Promise.all([discoverModels(input), discoverModels(input)]);
  assert.deepEqual(fresh, same);
  assert.equal(calls, 1);
  assert.equal(fresh.recommendations.balanced, 'deepseek-flash');
  assert.equal(fresh.models.find((item) => item.id === 'new-model').text, null);
  assert.equal(fresh.models.find((item) => item.id === 'text-embedding-4').text, false);
  const [cacheFile] = await readdir(tmp.dir);
  assert.doesNotMatch(await readFile(join(tmp.dir, cacheFile), 'utf8'), /fixture-secret/);
  now += 20_000;
  assert.equal((await discoverModels(input)).cached, true);
  assert.equal(calls, 1);
  status = 429;
  now += 86_400_000;
  const stale = await discoverModels(input);
  assert.equal(stale.state, 'stale');
  assert.equal(stale.updatedAt, fresh.updatedAt);
  assert.equal(stale.status, 429);
  now += 160_000;
  await discoverModels({...input, force: true});
  assert.equal(calls, 2);
  const isolated = await discoverModels({...input, config: {...settings, discoveryRevision: 'next'}});
  assert.equal(isolated.state, 'failed');
  assert.equal(isolated.updatedAt, null);
  assert.equal(calls, 3);
});

for (const status of [401, 403, 404, 429, 503]) {
  test(`discovery safely reports HTTP ${status} without a usable cache`, async () => {
    const result = await discoverModels({
      config: config('openai'), apiKey: `fixture-${status}`,
      fetchImpl: async () => new Response('synthetic response', {status})
    });
    assert.equal(result.status, status);
    assert.equal(result.state, status === 404 ? 'unsupported' : 'failed');
    assert.deepEqual(result.models, []);
  });
}

test('missing prices remain unknown and tiers are excluded from flat pricing', async () => {
  const xai = await listProviderModels({
    config: config('xai'),
    fetchImpl: async () => Response.json({data: [
      {id: 'flat', prompt_text_token_price: 12500, completion_text_token_price: 25000},
      {id: 'tiered', prompt_text_token_price: 12500, completion_text_token_price: 25000, long_context_threshold: 128000}
    ]})
  });
  assert.equal(xai[0].pricing.inputPerMillion, 1.25);
  assert.equal(xai[0].pricing.cachedInputPerMillion, null);
  assert.equal(xai[1].pricing, null);
  assert.equal(xai[1].tieredPricing, true);
  for (const [providerId, modelId, currency] of [
    ['plamo', 'plamo-3.1-prime', 'JPY'], ['dashscope', 'qwen-plus', 'CNY']
  ]) {
    const [model] = await listProviderModels({
      config: config(providerId),
      fetchImpl: async () => Response.json({data: [{id: modelId}]})
    });
    assert.equal(model.pricing?.currency, currency);
    assert.equal(model.pricingSource, 'reference');
  }
});

test('recommendations rank known workload options and exclude deprecated or non-text models', () => {
  const models = [
    {id: 'gpt-4.1-mini', text: null}, {id: 'gpt-4.1', text: null}, {id: 'gpt-4.1-nano', text: null},
    {id: 'gpt-999-preview', text: true, provisional: true}, {id: 'new-model', text: null}
  ];
  assert.deepEqual(recommendModels('openai', models),
    {balanced: 'gpt-4.1-mini', quality: 'gpt-4.1', cost: 'gpt-4.1-nano'});
  models[0].deprecated = true;
  assert.equal(recommendModels('openai', models).balanced, null);
});

test('native Alibaba catalog traverses pages and keeps flat preset rates off tiered models', async () => {
  const settings = {...config('dashscope'), discoveryWorkspace: 'test-workspace'};
  const pages = [];
  const entries = await listProviderModels({
    config: settings, apiKey: 'fixture',
    fetchImpl: async (url) => {
      const page = new URL(url).searchParams.get('page_no');
      pages.push(page);
      return Response.json({success: true, output: {
        total: 21,
        models: page === '1' ? [{model: 'qwen-plus', capabilities: ['TG'],
          prices: [{range_name: '0-32k'}, {range_name: '32k-128k'}]}]
          : [{model: 'qwen-next', inference_metadata: {response_modality: ['Text'], request_modality: ['Text']},
            model_info: {context_window: 65_536, max_output_tokens: 8192}}]
      }});
    }
  });
  assert.deepEqual(pages, ['1', '2']);
  assert.equal(entries[0].pricing, null);
  assert.equal(entries[0].tieredPricing, true);
  assert.equal(entries[1].contextLength, 65_536);
  assert.equal(entries[1].maxOutputTokens, 8192);
});

test('an HTML response and a missing cursor cannot masquerade as empty or complete catalogs', async () => {
  const settings = config('anthropic');
  for (const fetchImpl of [
    async () => new Response('<html>unexpected</html>'),
    async () => Response.json({data: [{id: 'partial'}], has_more: true})
  ]) {
    await assert.rejects(listProviderModels({config: settings, fetchImpl}));
  }
});

test('the model-list request stops waiting after its time budget', async () => {
  const settings = {...config('custom'), baseUrl: 'http://127.0.0.1:8050/v1', allowLocalNetwork: true};
  await assert.rejects(listProviderModels({
    config: settings, timeoutMs: 20,
    fetchImpl: (_url, {signal}) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(Response.json({data: []})), 2000);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(signal.reason);
      }, {once: true});
    })
  }), {code: 'PROVIDER_TIMEOUT'});
});
