import {createHash, createHmac, randomBytes} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {basename, join} from 'node:path';
import {listProviderModels} from './adapters.mjs';
import {getProvider} from './catalog.mjs';

const DAY = 24 * 60 * 60 * 1000;
const REFRESH_INTERVAL = 15_000;
const processSecret = randomBytes(32);
const pending = new Map();
const recent = new Map();

// Exact IDs from provider model documentation or LiveMemory compatibility evidence.
// List visibility confirms availability in the catalog, not inference entitlement.
const documented = {
  openai: {balanced: ['gpt-4.1-mini', 'gpt-5-mini'], quality: ['gpt-4.1', 'gpt-5'], cost: ['gpt-4.1-nano']},
  anthropic: {balanced: ['claude-sonnet-4-6'], quality: ['claude-opus-4-6'], cost: ['claude-haiku-4-5-20251001']},
  deepseek: {balanced: ['deepseek-flash'], quality: ['deepseek-v4-pro'], cost: ['deepseek-flash']},
  dashscope: {balanced: ['qwen-plus'], quality: ['qwen3.8-max', 'qwen-max']},
  gemini: {balanced: ['gemini-3.1-flash-lite'], quality: ['gemini-3.6-flash'], cost: ['gemini-3.1-flash-lite']},
  plamo: {balanced: ['plamo-3.1-prime']},
  sakana: {balanced: ['sakana-namazu-v1.0'], quality: ['fugu-ultra-v2.0']},
  xai: {balanced: ['grok-4.20-0309-non-reasoning'], quality: ['grok-4.20-0309-reasoning']},
  mistral: {balanced: ['mistral-small-2603'], quality: ['mistral-large-4-0'], cost: ['mistral-small-2603']}
};

export function recommendModels(providerId, models) {
  const policy = documented[providerId] ?? {};
  const known = new Set(Object.values(policy).flat());
  const eligible = models.filter((model) => !model.unavailable && !model.deprecated
    && !model.provisional && !model.free && model.text !== false);
  const find = (category) => policy[category]?.find((id) => eligible.some((model) => model.id === id));
  const structured = eligible.filter((model) => model.text === true && model.structuredOutputs === true
    && model.contextLength >= 32_000 && model.maxOutputTokens >= 4_000);
  // The workload weighting is illustrative: input-heavy batches followed by
  // smaller structured reports. Compare only positive rates in one currency.
  const priced = structured.filter(({pricing}) => pricing?.inputPerMillion > 0 && pricing?.outputPerMillion > 0);
  const currencies = new Set(priced.map(({pricing}) => pricing.currency));
  const cost = currencies.size === 1 ? priced.toSorted((a, b) =>
    (a.pricing.inputPerMillion - b.pricing.inputPerMillion) * 4
    + a.pricing.outputPerMillion - b.pricing.outputPerMillion)[0]?.id : null;
  for (const model of models) {
    if (model.text === null && known.has(model.id)) model.text = true;
  }
  return {
    balanced: find('balanced') ?? (structured.length === 1 ? structured[0].id : null),
    quality: find('quality') ?? null,
    cost: find('cost') ?? cost ?? null
  };
}

export async function discoverModels({config, apiKey, directory, fetchImpl, force = false, now = Date.now}) {
  const provider = getProvider(config.providerId);
  const fallback = (state, status = null) => ({
    state, status, source: 'reference', updatedAt: null, models: [],
    recommendations: {}, cached: false
  });
  if (!provider?.supportsModelList && !provider?.discoveryCatalog) return fallback('unsupported');
  if (provider.id === 'dashscope' && !config.discoveryWorkspace) return fallback('workspace');
  if (!apiKey && !provider.custom && provider.id !== 'openrouter') return fallback('credential');

  const identity = JSON.stringify([directory, provider.id, config.regionId, config.baseUrl,
    config.discoveryWorkspace, config.allowLocalNetwork, config.id, config.credentialReference, config.discoveryRevision, Boolean(apiKey)]);
  const diskKey = createHash('sha256').update(identity).digest('hex');
  const file = config.id && join(directory, createHash('sha256').update(config.id).digest('hex') + '.json');
  const key = createHmac('sha256', processSecret).update(identity).update('\0').update(apiKey ?? '').digest('hex');
  const load = async () => {
    const previous = recent.get(key);
    let saved;
    if (file) {
      try {
        const data = JSON.parse(await readFile(file, 'utf8'));
        if (data.identity === diskKey && data.result?.version === 1
          && Array.isArray(data.result.models) && Number.isFinite(data.result.updatedAt)) saved = data.result;
      } catch {
        // A missing or unreadable cache never prevents discovery.
      }
    }
    const last = previous?.result?.updatedAt ? previous.result : saved;
    if (previous && now() < previous.retryAt) return {...previous.result, cached: Boolean(previous.result.updatedAt)};
    if (last?.state === 'ready' && !force && now() - last.updatedAt < DAY) return {...last, cached: true};
    let result;
    let wait = REFRESH_INTERVAL;
    try {
      const entries = await listProviderModels({config, apiKey, fetchImpl, includeAll: true, timeoutMs: 12_000});
      const models = entries.filter((item) => !apiKey || !item.id.includes(apiKey))
        .map(({raw, name, description, ...item}) => ({
          ...item,
          name: apiKey && name.includes(apiKey) ? item.id : name,
          description: apiKey && description?.includes(apiKey) ? null : description
        }));
      const recommendations = recommendModels(provider.id, models);
      result = {version: 1, state: 'ready', status: null, source: 'live', updatedAt: now(), cached: false, models, recommendations};
      if (file) {
        try {
          await mkdir(directory, {recursive: true});
          const temp = join(directory, basename(file) + '.' + randomBytes(6).toString('hex') + '.tmp');
          await writeFile(temp, JSON.stringify({identity: diskKey, result}), 'utf8');
          await rename(temp, file);
        } catch {
          // In-memory results remain usable if the cache directory is read-only.
        }
      }
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : null;
      wait = status === 429 || status >= 500 ? 120_000 : 30_000;
      if (Number.isFinite(error?.retryAfterMs)) wait = Math.max(wait, Math.min(DAY, error.retryAfterMs));
      result = last ? {...last, state: 'stale', status, cached: true}
        : fallback(status === 404 || status === 405 ? 'unsupported' : 'failed', status);
    }
    recent.delete(key);
    if (recent.size >= 48) recent.delete(recent.keys().next().value);
    recent.set(key, {result, retryAt: now() + wait});
    return result;
  };
  if (!pending.has(key)) pending.set(key, load().finally(() => pending.delete(key)));
  return pending.get(key);
}
