/**
 * Provider catalogue for user-supplied AI APIs.
 *
 * The catalogue records protocol families, official endpoints and documented
 * model presets. Preset prices are editable reference rates. Model lists are
 * loaded where supported, and every provider accepts a manually entered ID.
 *
 * Region separation is deliberate. MiniMax and Alibaba Cloud Model Studio run
 * separate platforms with separate keys, quotas and occasionally separate
 * model names. A credential is therefore bound to one config (and one region),
 * never shared through the provider name.
 */

export const PROVIDER_PROTOCOL = Object.freeze({
  OPENAI: 'openai',
  ANTHROPIC: 'anthropic'
});

export const PRICING_STATUS = Object.freeze({
  API_FREE: 'api_free',
  PAID: 'paid',
  UNKNOWN: 'unknown'
});

export const PRICING_STATUSES = Object.freeze(Object.values(PRICING_STATUS));

function commercialProvider({id, label, docsUrl, baseUrl, currency = 'USD',
  priceUrl, models}) {
  return Object.freeze({
    id, label, docsUrl, keyHint: 'API key',
    protocol: PROVIDER_PROTOCOL.OPENAI,
    supportsModelList: true,
    supportsStructuredOutputs: true,
    regions: Object.freeze([Object.freeze({id: 'global', label: 'Global', baseUrl, currency})]),
    presets: Object.freeze(models.map(([id, inputPerMillion, outputPerMillion, cachedInputPerMillion]) =>
      Object.freeze({
        id,
        label: id,
        pricingStatus: inputPerMillion === undefined ? PRICING_STATUS.UNKNOWN : PRICING_STATUS.PAID,
        pricing: inputPerMillion === undefined ? null : Object.freeze({
          currency, inputPerMillion, outputPerMillion, cachedInputPerMillion,
          sourceUrl: priceUrl,
          confirmedAt: '2026-12-08'
        })
      })))
  });
}

/** Provider definitions. `regions[0]` is the default region. */
export const PROVIDER_CATALOG = Object.freeze([
  Object.freeze({
    id: 'openai',
    label: 'OpenAI',
    protocol: PROVIDER_PROTOCOL.OPENAI,
    docsUrl: 'https://platform.openai.com/docs/api-reference',
    keyHint: 'sk-…',
    supportsModelList: true,
    supportsStructuredOutputs: true,
    regions: Object.freeze([
      Object.freeze({id: 'global', label: 'Global', baseUrl: 'https://api.openai.com/v1', currency: 'USD'})
    ])
  }),
  Object.freeze({
    id: 'anthropic',
    label: 'Anthropic Claude',
    protocol: PROVIDER_PROTOCOL.ANTHROPIC,
    docsUrl: 'https://docs.anthropic.com/en/api/messages',
    keyHint: 'sk-ant-…',
    supportsModelList: true,
    supportsStructuredOutputs: false,
    anthropicVersion: '2023-06-01',
    regions: Object.freeze([
      Object.freeze({id: 'global', label: 'Global', baseUrl: 'https://api.anthropic.com/v1', currency: 'USD'})
    ])
  }),
  Object.freeze({
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: PROVIDER_PROTOCOL.OPENAI,
    docsUrl: 'https://api-docs.deepseek.com/',
    keyHint: 'sk-…',
    supportsModelList: true,
    supportsStructuredOutputs: false,
    regions: Object.freeze([
      Object.freeze({id: 'global', label: 'Global', baseUrl: 'https://api.deepseek.com', currency: 'USD'})
    ])
  }),
  Object.freeze({
    id: 'minimax',
    label: 'MiniMax',
    protocol: PROVIDER_PROTOCOL.OPENAI,
    docsUrl: 'https://platform.minimaxi.com/docs/guides/text-generation',
    keyHint: 'API key',
    supportsModelList: false,
    supportsStructuredOutputs: false,
    regions: Object.freeze([
      Object.freeze({
        id: 'cn',
        label: '中国大陆版',
        baseUrl: 'https://api.minimaxi.com/v1',
        currency: 'CNY',
        docsUrl: 'https://platform.minimaxi.com/docs/guides/text-generation'
      }),
      Object.freeze({
        id: 'intl',
        label: 'International',
        baseUrl: 'https://api.minimax.io/v1',
        currency: 'USD',
        docsUrl: 'https://platform.minimax.io/docs/api-reference/text-openai-api'
      })
    ])
  }),
  Object.freeze({
    id: 'dashscope',
    label: '阿里云百炼 / 通义千问',
    protocol: PROVIDER_PROTOCOL.OPENAI,
    docsUrl: 'https://www.alibabacloud.com/help/en/model-studio/base-url',
    keyHint: 'sk-…',
    supportsModelList: false,
    discoveryCatalog: true,
    supportsStructuredOutputs: false,
    // Optional convenience presets. Prices are reference prices from the
    // official Chinese pricing page, for the Beijing region only. They are
    // never presented as a live quote; the user can still type any Model ID.
    presets: Object.freeze([
      Object.freeze({
        id: 'qwen-plus',
        label: 'Qwen Plus（推荐）',
        regionIds: Object.freeze(['cn-beijing']),
        pricingStatus: 'paid',
        pricing: Object.freeze({
          currency: 'CNY',
          inputPerMillion: 0.8,
          outputPerMillion: 2,
          sourceUrl: 'https://help.aliyun.com/zh/model-studio/model-pricing',
          confirmedAt: '2026-11-11'
        }),
        note: '北京地域、非思考模式、0–128K 输入参考价'
      }),
      Object.freeze({
        id: 'qwen-max',
        label: 'Qwen Max',
        regionIds: Object.freeze(['cn-beijing']),
        pricingStatus: 'paid',
        pricing: Object.freeze({
          currency: 'CNY',
          inputPerMillion: 2.4,
          outputPerMillion: 9.6,
          sourceUrl: 'https://help.aliyun.com/zh/model-studio/model-pricing',
          confirmedAt: '2026-11-11'
        }),
        note: '北京地域、非思考模式参考价'
      }),
      Object.freeze({
        id: 'qwen3.8-max',
        label: 'Qwen3.8 Max',
        regionIds: Object.freeze(['cn-beijing']),
        pricingStatus: 'paid',
        pricing: Object.freeze({
          currency: 'CNY',
          inputPerMillion: 12,
          outputPerMillion: 36,
          sourceUrl: 'https://help.aliyun.com/zh/model-studio/model-pricing',
          confirmedAt: '2026-11-11'
        }),
        note: '北京地域、非思考/思考模式参考价'
      })
    ]),
    regions: Object.freeze([
      Object.freeze({
        id: 'cn-beijing',
        label: '中国大陆（北京）',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        currency: 'CNY',
        docsUrl: 'https://www.alibabacloud.com/help/en/model-studio/base-url'
      }),
      Object.freeze({
        id: 'singapore',
        label: 'Singapore',
        baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
        currency: 'USD',
        docsUrl: 'https://www.alibabacloud.com/help/en/model-studio/base-url'
      }),
      Object.freeze({
        id: 'us',
        label: 'US (Virginia)',
        baseUrl: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1',
        currency: 'USD',
        docsUrl: 'https://www.alibabacloud.com/help/en/model-studio/base-url'
      }),
      Object.freeze({
        id: 'hongkong',
        label: '中国香港',
        baseUrl: 'https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1',
        currency: 'HKD',
        docsUrl: 'https://www.alibabacloud.com/help/en/model-studio/base-url'
      })
    ])
  }),
  Object.freeze({
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: PROVIDER_PROTOCOL.OPENAI,
    docsUrl: 'https://openrouter.ai/docs/api_reference/overview',
    keyHint: 'sk-or-v1-…',
    supportsModelList: true,
    supportsStructuredOutputs: true,
    dynamicModelList: true,
    regions: Object.freeze([
      Object.freeze({id: 'global', label: 'Global', baseUrl: 'https://openrouter.ai/api/v1', currency: 'USD'})
    ])
  }),
  Object.freeze({
    id: 'opencode',
    label: 'OpenCode',
    protocol: PROVIDER_PROTOCOL.OPENAI,
    docsUrl: 'https://opencode.ai/docs/console/api',
    keyHint: 'oc_sk_…',
    supportsModelList: true,
    supportsStructuredOutputs: false,
    // OpenCode Console serves every text model through the OpenAI Chat
    // Completions path and translates it to the model's native API. Requests of
    // one conversation are grouped with a stable session header so Console can
    // route consistently and reuse its prompt cache. The Go plan requires the
    // header; the pay-as-you-go endpoint accepts it as well.
    sessionHeader: 'x-opencode-session',
    userAgent: 'LiveMemory',
    // The model catalogue lives one segment above the compatibility endpoints
    // (`/inference/v1/models`, not `/inference/openai/v1/models`).
    regions: Object.freeze([
      Object.freeze({
        id: 'payg',
        label: 'Pay-as-you-go',
        baseUrl: 'https://opencode.ai/inference/openai/v1',
        modelsUrl: 'https://opencode.ai/inference/v1/models',
        currency: 'USD'
      }),
      Object.freeze({
        id: 'go',
        label: 'Go subscription',
        baseUrl: 'https://opencode.ai/inference/go/openai/v1',
        modelsUrl: 'https://opencode.ai/inference/go/v1/models',
        currency: 'USD',
        // Verified 2026-11-18: without the header the Go endpoint answers HTTP
        // 400 `MissingSessionID` before it even checks the key.
        requiresSession: true,
        docsUrl: 'https://opencode.ai/docs/console/go'
      })
    ])
  }),
  commercialProvider({
    id: 'gemini', label: 'Google Gemini',
    docsUrl: 'https://ai.google.dev/gemini-api/docs/openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    priceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
    models: [['gemini-3.1-flash-lite', 0.25, 1.5, 0.025],
      ['gemini-3.6-flash'], ['gemini-3.1-pro-preview']]
  }),
  commercialProvider({
    id: 'plamo', label: 'Preferred Networks / PLaMo',
    docsUrl: 'https://docs.dev.plamo.preferredai.jp/en/api',
    baseUrl: 'https://api.platform.preferredai.jp/v1',
    currency: 'JPY',
    priceUrl: 'https://plamo.preferredai.jp/api',
    models: [['plamo-3.1-prime', 60, 250]]
  }),
  commercialProvider({
    id: 'sakana', label: 'Sakana AI',
    docsUrl: 'https://console.sakana.ai/models?model=sakana-namazu',
    baseUrl: 'https://api.sakana.ai/v1',
    priceUrl: 'https://console.sakana.ai/pricing',
    models: [['sakana-namazu-v1.0', 0.95, 4, 0.15]]
  }),
  commercialProvider({
    id: 'xai', label: 'xAI Grok',
    docsUrl: 'https://docs.x.ai/',
    baseUrl: 'https://api.x.ai/v1',
    models: [['grok-4.20-0309-non-reasoning'], ['grok-4.20-0309-reasoning']]
  }),
  commercialProvider({
    id: 'mistral', label: 'Mistral AI',
    docsUrl: 'https://docs.mistral.ai/api/endpoint/chat',
    baseUrl: 'https://api.mistral.ai/v1',
    priceUrl: 'https://docs.mistral.ai/inference/pricing',
    models: [['mistral-small-2603', 0.15, 0.6, 0.015], ['mistral-large-4-0', 0.7, 2.1, 0.07]]
  }),
  Object.freeze({
    id: 'custom',
    label: '自定义 OpenAI-compatible',
    protocol: PROVIDER_PROTOCOL.OPENAI,
    docsUrl: null,
    keyHint: 'API key (optional)',
    supportsModelList: false,
    discoveryCatalog: true,
    supportsStructuredOutputs: false,
    custom: true,
    regions: Object.freeze([
      Object.freeze({id: 'custom', label: 'Custom base URL', baseUrl: '', currency: 'USD'})
    ])
  })
]);

export function getProvider(providerId) {
  return PROVIDER_CATALOG.find((provider) => provider.id === providerId) ?? null;
}

/**
 * True for OpenAI model families that require `max_completion_tokens` and reject
 * a non-default `temperature`.
 *
 * `max_tokens` is documented by OpenAI as deprecated and explicitly "not
 * compatible with o-series models"; reasoning models also reject
 * `temperature: 0`. The model id is the only reliable local signal (the model
 * catalogue is optional), so a conservative prefix match is used. A model that
 * is not recognised here keeps the previous request shape, which is what every
 * non-reasoning OpenAI model expects.
 */
export function isReasoningModelId(modelId) {
  const id = String(modelId ?? '').trim().toLowerCase();
  if (!id) return false;
  // Strip a provider prefix such as `openai/` used by aggregators.
  const bare = id.includes('/') ? id.slice(id.lastIndexOf('/') + 1) : id;
  if (/^o[1-9](?:$|[-.])/.test(bare)) return true;
  return /^gpt-[5-9](?:$|[-.])/.test(bare);
}

export function getRegion(providerId, regionId) {
  const provider = getProvider(providerId);
  if (!provider) return null;
  return provider.regions.find((region) => region.id === regionId) ?? null;
}

export function providerMatchesProtocol(providerId, protocol) {
  const provider = getProvider(providerId);
  return Boolean(provider && provider.protocol === protocol);
}

/** Public catalogue, safe for the browser: no secrets, no endpoints keys. */
export function publicCatalog() {
  return PROVIDER_CATALOG.map((provider) => ({
    id: provider.id,
    label: provider.label,
    protocol: provider.protocol,
    docsUrl: provider.docsUrl,
    keyHint: provider.keyHint,
    supportsModelList: provider.supportsModelList || provider.discoveryCatalog === true,
    supportsStructuredOutputs: provider.supportsStructuredOutputs,
    custom: Boolean(provider.custom),
    presets: (provider.presets ?? []).map((preset) => ({
      id: preset.id,
      label: preset.label,
      regionIds: [...(preset.regionIds ?? [])],
      pricingStatus: preset.pricingStatus ?? 'unknown',
      pricing: preset.pricing ? {...preset.pricing} : null,
      note: preset.note ?? null
    })),
    regions: provider.regions.map((region) => ({
      id: region.id,
      label: region.label,
      baseUrl: region.baseUrl,
      currency: region.currency,
      docsUrl: region.docsUrl ?? provider.docsUrl
    }))
  }));
}

/** Chinese/English/Japanese labels are supplied by the GUI i18n layer. */
export function providerLabelKey(providerId) {
  return `ai.provider.${providerId}`;
}
