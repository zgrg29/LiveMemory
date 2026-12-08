import {api} from '../api.js';
import {createModal} from '../dialog.js';
import {chip, el, formatInteger} from '../ui.js';

/**
 * Settings → AI providers. All values come from the local server; no API key is
 * ever rendered back into the DOM. The form writes one configuration at a time.
 */

function priceLabel(ctx, config) {
  if (config.pricing) {
    return ctx.t('ai.v13.price.paidValue', {
      input: String(config.pricing.inputPerMillion),
      output: String(config.pricing.outputPerMillion),
      currency: config.pricing.currency
    });
  }
  return ctx.t('ai.v13.price.optional');
}

function capabilityLabel(ctx, config) {
  if (config.capabilities?.memory) return ctx.t('ai.v13.capability.memory');
  if (config.capabilities?.session) return ctx.t('ai.v13.capability.session');
  if (config.lastTestStatus?.status === 'failed') return ctx.t('ai.v13.capability.failed');
  return ctx.t('ai.v13.capability.untested');
}

function field(label, control, hint = null) {
  return el('div', {className: 'field'},
    el('label', {className: 'label', text: label}),
    control,
    hint ? el('div', {className: 'small tertiary', text: hint}) : null);
}

/**
 * Compare endpoints the same way the server does. A legacy trailing slash (or a
 * host differing only in case) is not a different endpoint and must not force a
 * new API key or silently drop the saved credential.
 */
function endpointKey(value) {
  const raw = String(value ?? '').trim();
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) return raw.replace(/\/+$/, '');
    return `${url.protocol}//${url.host.toLowerCase()}${url.pathname.replace(/\/+$/, '')}${url.search}`;
  } catch {
    return raw.replace(/\/+$/, '');
  }
}

export async function renderProviderSettingsCard(ctx) {
  const t = ctx.t;
  let payload = {providers: [], configs: []};
  let loadRequestError = null;
  try {
    payload = await api.get('/api/ai/providers');
  } catch (error) {
    // The settings page remains usable even if the provider service is down,
    // but the user must see that this is a local API problem, not "no configs".
    loadRequestError = error;
  }
  const providers = payload.providers ?? [];
  const configs = payload.configs ?? [];
  let editingId = null;
  let editingConfig = null;

  const card = el('section', {className: 'card card--wide'},
    el('div', {className: 'card-head'},
      el('div', {className: 'card-title', text: t('ai.v13.providers.title')}),
      el('div', {className: 'card-hint', text: t('ai.v13.providers.hint')})),
    el('div', {className: 'card-body'}));
  const body = card.querySelector('.card-body');

  body.append(el('div', {className: 'setting-desc', text: t('ai.v13.providers.desc')}));

  if (loadRequestError) {
    body.append(el('div', {className: 'callout callout--danger'},
      el('div', {className: 'callout-title', text: ctx.describeError(loadRequestError)}),
      loadRequestError.code
        ? el('div', {className: 'small mono', text: t('ai.v13.providers.saveErrorCode', {code: loadRequestError.code})})
        : null));
  }
  const loadState = payload.loadState ?? null;
  if (loadState?.error) {
    body.append(el('div', {className: 'callout callout--warn'},
      el('div', {className: 'callout-title', text: t('ai.v13.providers.configLoadError', {
        path: loadState.backupFile || '—'
      })}),
      el('div', {className: 'small mono', text: t('ai.v13.providers.saveErrorCode', {code: loadState.error})})));
  }
  const windowsVault = loadState?.credentialBackend?.backend === 'windows-credential-manager';
  if (loadState?.credentialError) {
    const key = windowsVault
      ? (loadState.credentialError === 'CREDENTIAL_BACKEND_ACCESS_DENIED'
        ? 'errors.aiProviderCredentialAccessDenied'
        : 'errors.aiProviderCredentialBackendUnavailable')
      : 'errors.aiProviderCredentialStoreUnreadable';
    body.append(el('div', {className: 'callout callout--danger'},
      el('div', {className: 'callout-title', text: t(key)}),
      el('div', {className: 'small mono', text: t('ai.v13.providers.saveErrorCode', {code: loadState.credentialError})})));
  }
  const legacy = loadState?.legacyCredential;
  if (legacy && (legacy.readable === false || legacy.failed > 0)) {
    // Old keys are still in the encrypted file; only the affected providers
    // need the key entered again. The new save path is unaffected.
    body.append(el('div', {className: 'callout callout--warn'},
      el('div', {className: 'callout-title', text: t('errors.aiProviderCredentialMigrationWarning', {
        reason: legacy.error ?? 'LEGACY_READ_FAILED'
      })}),
      el('div', {className: 'small mono', text: t('ai.v13.providers.saveErrorCode', {
        code: legacy.error ?? 'LEGACY_CREDENTIAL_UNREADABLE'
      })})));
  }

  const list = el('div', {className: 'def-list', style: {marginTop: '12px'}});
  if (configs.length === 0) {
    list.append(el('div', {className: 'small tertiary', text: t('ai.v13.providers.empty')}));
  }
  for (const config of configs) {
    const testStatus = config.lastTestStatus?.status ?? 'untested';
    const failedStageEntry = config.lastTestStatus?.stages
      ? Object.entries(config.lastTestStatus.stages).find(([, stage]) => stage?.status === 'failed')
      : null;
    const failedStage = failedStageEntry?.[1] ?? null;
    const failedDetail = failedStage
      ? [
        failedStageEntry[0],
        failedStage.code ? String(failedStage.code) : null,
        failedStage.httpStatus ? `HTTP ${failedStage.httpStatus}` : null,
        failedStage.detail ? String(failedStage.detail).slice(0, 300) : null
      ].filter(Boolean).join(' · ')
      : null;
    const testMessage = el('div', {className: 'small', style: {color: 'var(--danger)'}, hidden: true});
    const row = el('div', {className: 'provider-config'},
      el('div', {className: 'provider-config-head'},
        el('div', {className: 'provider-config-title'},
          el('span', {text: config.name}),
          config.isDefault ? chip(t('ai.v13.providers.default'), 'accent') : null),
        chip(priceLabel(ctx, config), config.pricing ? 'accent' : 'neutral')),
      el('div', {className: 'small tertiary mono', text: `${config.providerId} / ${config.regionId} / ${config.modelId}`}),
      el('div', {className: 'small tertiary', text: `${capabilityLabel(ctx, config)} · ${t('ai.v13.providers.testStatus.' + testStatus)} · ${t('ai.v13.providers.concurrency')}: ${config.concurrency ?? 3} · ${t('ai.v13.providers.timeoutShort', {seconds: String(Math.round(Number(config.timeoutMs ?? 180000) / 1000))})}`}),
      failedDetail
        ? el('div', {className: 'small tertiary', style: {color: 'var(--danger)'}},
          t('ai.v13.providers.testFailureDetail', {detail: failedDetail}))
        : null,
      // A capability test performs real billable requests. Show what the last
      // test used instead of leaving those calls invisible.
      config.lastTestStatus?.usage
        ? el('div', {className: 'small tertiary', text: t('ai.v13.providers.testUsage', {
          requests: formatInteger(config.lastTestStatus.usage.requests ?? 0),
          input: formatInteger(config.lastTestStatus.usage.inputTokens ?? 0),
          output: formatInteger(config.lastTestStatus.usage.outputTokens ?? 0)
        })})
        : null,
      el('div', {className: 'small tertiary', text: t('ai.v13.providers.testCostHint')}),
      el('div', {className: 'inline', style: {marginTop: '8px'}},
        !config.isDefault ? el('button', {
          className: 'button button--secondary button--small',
          type: 'button',
          text: t('ai.v13.providers.makeDefault'),
          onClick: async () => {
            try {
              await api.post(`/api/ai/providers/configs/${encodeURIComponent(config.id)}/default`, {});
              ctx.toast(t('settings.saved'));
              ctx.navigate('/settings');
            } catch (error) {
              ctx.toast(ctx.describeError(error), {tone: 'error'});
            }
          }
        }) : null,
        el('button', {
          className: 'button button--secondary button--small',
          type: 'button',
          text: t('ai.v13.providers.edit'),
          onClick: () => beginEdit(config)
        }),
        el('button', {
          className: 'button button--secondary button--small',
          type: 'button',
          text: t('ai.v13.providers.test'),
          attrs: {title: t('ai.v13.providers.discovery.testCost')},
          onClick: async (event) => {
            event.target.disabled = true;
            event.target.textContent = t('ai.v13.providers.testing');
            testMessage.hidden = true;
            testMessage.textContent = '';
            try {
              const result = await api.post(`/api/ai/providers/configs/${encodeURIComponent(config.id)}/test`, {});
              ctx.toast(t('ai.v13.providers.testDone', {status: result.result?.status ?? 'failed'}), {
                tone: result.result?.status === 'failed' ? 'error' : 'info'
              });
              ctx.navigate('/settings');
            } catch (error) {
              const code = error?.code ? ` [${error.code}]` : '';
              testMessage.textContent = `${ctx.describeError(error)}${code}`;
              testMessage.hidden = false;
              ctx.toast(ctx.describeError(error), {tone: 'error'});
              event.target.disabled = false;
              event.target.textContent = t('ai.v13.providers.test');
            }
          }
        }),
        config.hasCredential ? chip(t('ai.v13.providers.keyStored'), 'neutral') : chip(t('ai.v13.providers.noKey'), 'warn'),
        el('button', {
          className: 'button button--ghost button--small',
          type: 'button',
          text: t('ai.v13.providers.delete'),
          onClick: async () => {
            if (!await new Promise((resolve) => {
              const modal = createModal({title: t('ai.v13.providers.deleteTitle'), t});
              modal.body.append(el('p', {className: 'modal-desc', text: config.name}));
              modal.actions.append(
                el('button', {className: 'button button--ghost', type: 'button', text: t('common.cancel'), onClick: () => { modal.close(); resolve(false); }}),
                el('button', {className: 'button button--danger', type: 'button', text: t('ai.v13.providers.delete'), onClick: () => { modal.close(); resolve(true); }})
              );
            })) return;
            try {
              await api.delete(`/api/ai/providers/configs/${encodeURIComponent(config.id)}`);
              ctx.navigate('/settings');
            } catch (error) {
              ctx.toast(ctx.describeError(error), {tone: 'error'});
            }
          }
        })),
      testMessage);
    list.append(row);
  }
  body.append(list);

  /* --------------------------------------------------------------- add form */
  const providerSelect = el('select', {className: 'select'}, providers.map((provider) => el('option', {
    value: provider.id,
    text: provider.label
  })));
  const regionSelect = el('select', {className: 'select'});
  const baseUrlInput = el('input', {className: 'input', type: 'url', attrs: {placeholder: 'https://…'}});
  const keyInput = el('input', {className: 'input', type: 'password', attrs: {autocomplete: 'off', spellcheck: 'false'}});
  const keyStatus = el('div', {className: 'small tertiary'});
  const nameInput = el('input', {className: 'input', type: 'text', attrs: {maxlength: '80'}});
  const modelInput = el('input', {className: 'input', type: 'text', attrs: {placeholder: t('ai.v13.providers.modelPlaceholder')}});
  const presetSelect = el('select', {className: 'select', attrs: {'aria-label': t('ai.v13.providers.preset')}});
  const presetNote = el('div', {className: 'small tertiary'});
  const inputPrice = el('input', {className: 'input input--compact', type: 'number', attrs: {min: '0', step: '0.0001'}});
  const outputPrice = el('input', {className: 'input input--compact', type: 'number', attrs: {min: '0', step: '0.0001'}});
  const cachedPrice = el('input', {className: 'input input--compact', type: 'number', attrs: {min: '0', step: '0.0001'}});
  const currencyInput = el('input', {className: 'input input--compact', type: 'text', value: 'USD', attrs: {maxlength: '8'}});
  const concurrencyInput = el('input', {
    className: 'input input--compact',
    type: 'number',
    value: '3',
    attrs: {min: '1', max: '8', step: '1'}
  });
  // "No response" timeout. The value is stored in ms, shown in seconds.
  const timeoutInput = el('input', {
    className: 'input input--compact',
    type: 'number',
    value: '180',
    attrs: {min: '10', max: '600', step: '10'}
  });
  // Optional per-request input budget. Blank means "derive from model context".
  const batchBudgetInput = el('input', {
    className: 'input input--compact',
    type: 'number',
    attrs: {min: '2000', max: '32000', step: '500', placeholder: t('ai.v13.providers.batchInputAuto')}
  });
  const localCheck = el('input', {type: 'checkbox'});
  const dt = (key, params) => t(`ai.v13.providers.discovery.${key}`, params);
  const modelListBox = el('div', {className: 'stack'});
  const modelStatus = el('div', {className: 'small tertiary', attrs: {role: 'status'}});
  const workspaceInput = el('input', {className: 'input', type: 'text', attrs: {maxlength: '63'}});
  const workspaceField = field(dt('workspaceLabel'), workspaceInput);
  const contextInput = el('input', {className: 'input input--compact', type: 'number', attrs: {min: '1', step: '1'}});
  const rates = [inputPrice, outputPrice, cachedPrice, currencyInput];
  let autofilledPricing = null;
  let catalogOutputLimit = null;
  let manualRates = false;
  let manualContext = false;
  let requestNumber = 0;
  for (const input of rates) input.addEventListener('input', () => {
    manualRates = true;
    autofilledPricing = null;
  });
  contextInput.addEventListener('input', () => { manualContext = true; });
  const formTitle = el('div', {className: 'choice-title', text: t('ai.v13.providers.addTitle')});
  const cancelButton = el('button', {
    className: 'button button--ghost',
    type: 'button',
    text: t('common.cancel'),
    hidden: true,
    onClick: () => resetForm()
  });
  let formBlock = null;
  const saveErrorHost = el('div', {
    className: 'callout callout--danger',
    hidden: true,
    attrs: {role: 'alert', 'aria-live': 'polite'}
  });

  function clearSaveError() {
    saveErrorHost.hidden = true;
    saveErrorHost.replaceChildren();
  }

  function showSaveError(errorOrKey) {
    const localKey = typeof errorOrKey === 'string';
    const message = localKey ? t(errorOrKey) : ctx.describeError(errorOrKey);
    const code = localKey ? null : errorOrKey?.code;
    const path = localKey ? null : errorOrKey?.details?.path;
    saveErrorHost.replaceChildren(...[
      el('div', {className: 'callout-title', text: message}),
      code ? el('div', {
        className: 'small mono',
        text: t('ai.v13.providers.saveErrorCode', {code: String(code)})
      }) : null,
      path ? el('div', {className: 'small mono', text: String(path)}) : null
    ].filter(Boolean));
    saveErrorHost.hidden = false;
    saveErrorHost.scrollIntoView({block: 'nearest'});
  }

  function selectedProvider() {
    return providers.find((entry) => entry.id === providerSelect.value) ?? providers[0];
  }
  function applyPreset(preset, {restore = false} = {}) {
    if (!preset) return;
    if (restore) manualRates = manualContext = false;
    modelInput.value = preset.id;
    catalogOutputLimit = preset.maxOutputTokens ?? null;
    if (!manualRates) {
      autofilledPricing = preset.pricing ?? null;
      inputPrice.value = String(preset.pricing?.inputPerMillion ?? '');
      outputPrice.value = String(preset.pricing?.outputPerMillion ?? '');
      cachedPrice.value = String(preset.pricing?.cachedInputPerMillion ?? '');
      currencyInput.value = preset.pricing?.currency
        ?? selectedProvider()?.regions.find((region) => region.id === regionSelect.value)?.currency ?? 'USD';
    }
    if (!manualContext) contextInput.value = String(preset.contextLength ?? '');
    presetNote.textContent = preset.note ?? '';
  }
  function resetDraftModel() {
    modelInput.value = '';
    manualRates = manualContext = false;
    applyPreset({id: ''});
  }

  function syncPresets({apply = true} = {}) {
    const provider = selectedProvider();
    const region = provider?.regions?.find((entry) => entry.id === regionSelect.value);
    const presets = (provider?.presets ?? []).filter((preset) => (
      !preset.regionIds?.length || preset.regionIds.includes(region?.id)
    ));
    presetSelect.replaceChildren(
      el('option', {value: '', text: t('ai.v13.providers.customPreset')}),
      ...presets.map((preset) => el('option', {value: preset.id, text: preset.label}))
    );
    presetSelect.hidden = presets.length === 0;
    presetNote.textContent = '';
    const preset = apply ? presets[0] : null;
    presetSelect.value = preset?.id ?? '';
    if (apply) applyPreset(preset ?? {id: ''});
  }
  function syncRegions() {
    const provider = selectedProvider();
    regionSelect.replaceChildren(...(provider?.regions ?? []).map((region) => el('option', {
      value: region.id,
      text: `${region.label} · ${region.baseUrl || '—'}`
    })));
    baseUrlInput.value = provider?.regions?.[0]?.baseUrl ?? '';
    baseUrlInput.disabled = !provider?.custom;
    localCheck.checked = false;
    syncPresets({apply: false});
    syncModelPicker();
  }
  function syncKeyState() {
    if (!editingConfig) {
      keyStatus.textContent = '';
      keyInput.placeholder = '';
      return;
    }
    const provider = selectedProvider();
    const region = provider?.regions?.find((entry) => entry.id === regionSelect.value);
    const baseUrl = provider?.custom ? baseUrlInput.value.trim() : region?.baseUrl;
    const changed = provider?.id !== editingConfig.providerId
      || region?.id !== editingConfig.regionId
      || endpointKey(baseUrl) !== endpointKey(editingConfig.baseUrl);
    keyStatus.textContent = changed
      ? t('ai.v13.providers.keyRequiredForChange')
      : (editingConfig.hasCredential
        ? t('ai.v13.providers.keyStoredEdit')
        : t('ai.v13.providers.noKey'));
    keyInput.placeholder = editingConfig.hasCredential && !changed
      ? t('ai.v13.providers.keyKeepHint')
      : t('ai.v13.providers.keyNewHint');
  }
  providerSelect.addEventListener('change', () => {
    clearSaveError();
    keyInput.value = '';
    workspaceInput.value = '';
    if (!editingConfig) resetDraftModel();
    syncRegions();
    syncKeyState();
    void refreshModels();
  });
  regionSelect.addEventListener('change', () => {
    clearSaveError();
    keyInput.value = '';
    workspaceInput.value = '';
    if (!editingConfig) resetDraftModel();
    const region = selectedProvider()?.regions.find((entry) => entry.id === regionSelect.value);
    if (!selectedProvider()?.custom) baseUrlInput.value = region?.baseUrl ?? '';
    syncPresets({apply: false});
    syncKeyState();
    syncModelPicker();
    void refreshModels();
  });
  for (const input of [keyInput, baseUrlInput, workspaceInput, localCheck]) {
    input.addEventListener('input', () => {
      syncKeyState();
      syncModelPicker();
    });
    input.addEventListener('change', () => void refreshModels());
  }
  presetSelect.addEventListener('change', () => {
    const provider = selectedProvider();
    const preset = (provider?.presets ?? []).find((entry) => entry.id === presetSelect.value);
    if (preset) applyPreset(preset);
    else presetNote.textContent = '';
  });
  modelInput.addEventListener('input', () => {
    catalogOutputLimit = modelInput.value.trim() === editingConfig?.modelId ? editingConfig.catalogOutputLimit : null;
    const provider = selectedProvider();
    const known = (provider?.presets ?? []).some((entry) => entry.id === modelInput.value.trim());
    if (!known) {
      presetSelect.value = '';
      presetNote.textContent = '';
    }
    if (modelInput.value.trim() !== presetSelect.value && modelInput.value.trim() !== editingConfig?.modelId) {
      // A new model must not inherit the previous model's capability test or
      // display price. The server also enforces this; the form makes it visible.
      if (editingConfig) presetNote.textContent = t('ai.v13.providers.modelChangedReverify');
      if (!manualRates) {
        autofilledPricing = null;
        for (const input of rates.slice(0, 3)) input.value = '';
      }
      if (!manualContext) contextInput.value = '';
    }
  });

  const loadModels = el('button', {
    className: 'button button--ghost button--small',
    type: 'button',
    text: dt('refresh'),
    onClick: () => refreshModels({force: true})
  });

  function renderCatalog(result) {
    const time = result.updatedAt ? new Date(result.updatedAt).toLocaleString() : '—';
    const status = dt(result.cached && result.state === 'ready' ? 'cached' : result.state, {time})
      + (result.status ? ` · HTTP ${result.status}` : '');
    const describe = (model) => {
      const meta = [status];
      if (model?.unavailable || model?.deprecated) meta.push(dt('deprecated'));
      if (model?.maxOutputTokens) meta.push(dt('maxOutput', {count: model.maxOutputTokens}));
      if (model?.structuredOutputs === true) meta.push('JSON Schema');
      else if (model?.structuredOutputs === 'response_format') meta.push('JSON Mode');
      if (model?.reasoning === true) meta.push(dt('reasoning'));
      if (model) meta.push(dt(`price_${model.pricingSource}`));
      if (model?.tieredPricing) meta.push(dt('tiered'));
      modelStatus.textContent = meta.join(' · ');
    };
    const current = () => result.models.find((model) => model.id === modelInput.value.trim());
    describe(current());
    if (!result.models.length) {
      modelListBox.replaceChildren();
      return;
    }
    const search = el('input', {className: 'input', type: 'search', attrs: {placeholder: dt('search'), 'aria-label': dt('search')}});
    const all = el('input', {type: 'checkbox'});
    const select = el('select', {className: 'select', attrs: {'aria-label': t('ai.v13.providers.model')}});
    const restore = el('button', {
      className: 'button button--ghost button--small', type: 'button', text: dt('restore'),
      onClick: () => {
        if (current()) applyPreset(current(), {restore: true});
        describe(current());
      }
    });
    function filter() {
      const query = search.value.trim().toLowerCase();
      const models = result.models.filter((model) => (all.checked
        || (model.text === true && !model.unavailable && !model.deprecated && !model.provisional))
        && `${model.id} ${model.name}`.toLowerCase().includes(query));
      select.replaceChildren(el('option', {value: '', text: t('ai.v13.providers.customPreset')}),
        ...models.map((model) => {
          const labels = Object.entries(result.recommendations)
            .filter(([, id]) => id === model.id).map(([category]) => dt(category));
          if (model.unavailable || model.deprecated) labels.push(dt('deprecated'));
          else if (model.text === null || model.provisional) labels.push(dt('unknown'));
          return el('option', {value: model.id, text: [model.name === model.id ? model.id : `${model.name} · ${model.id}`, ...labels].join(' · ')});
        }));
      select.value = models.some((model) => model.id === current()?.id) ? current().id : '';
    }
    function pick(model) {
      if (!model) return;
      presetSelect.value = '';
      applyPreset(model);
      describe(model);
      filter();
    }
    search.addEventListener('input', filter);
    all.addEventListener('change', filter);
    select.addEventListener('change', () => pick(result.models.find((model) => model.id === select.value)));
    const recommendations = new Map();
    for (const [category, id] of Object.entries(result.recommendations)) {
      if (!id) continue;
      if (!recommendations.has(id)) recommendations.set(id, []);
      recommendations.get(id).push(dt(category));
    }
    const buttons = [...recommendations].map(([id, labels]) => el('button', {
      className: 'button button--secondary button--small', type: 'button',
      text: labels.join(' / '), attrs: {title: id},
      onClick: () => pick(result.models.find((model) => model.id === id))
    }));
    filter();
    modelListBox.replaceChildren(search, el('label', {className: 'inline'}, all, dt('all')), select,
      el('div', {className: 'inline'}, ...buttons, restore),
      el('div', {className: 'small tertiary', text: dt(buttons.length ? 'reason' : 'unknown')}));
  }

  async function refreshModels({force = false} = {}) {
    const provider = selectedProvider();
    const region = provider?.regions.find((entry) => entry.id === regionSelect.value);
    const baseUrl = provider?.custom ? baseUrlInput.value.trim() : region?.baseUrl;
    const matches = (config) => provider?.id === config?.providerId && region?.id === config?.regionId
      && endpointKey(baseUrl) === endpointKey(config.baseUrl);
    const matchesForEndpoint = configs.filter(matches);
    const existing = matches(editingConfig) ? editingConfig
      : (matchesForEndpoint.length === 1 ? matchesForEndpoint[0] : null);
    const apiKey = keyInput.value.trim();
    if (!provider?.supportsModelList || !baseUrl || !region) return;
    if (!force && !existing && !apiKey && !provider.custom && provider.id !== 'openrouter') return;
    const request = ++requestNumber;
    modelStatus.textContent = t('common.loading');
    try {
      const result = await api.post('/api/ai/providers/models', {
        providerId: provider.id, regionId: region.id, baseUrl, apiKey: apiKey || undefined,
        configId: existing?.id, discoveryWorkspace: workspaceInput.value.trim() || existing?.discoveryWorkspace,
        allowLocalNetwork: localCheck.checked, force
      });
      if (request !== requestNumber || !formBlock?.isConnected) return;
      if (!editingConfig && !modelInput.value.trim()) {
        const model = result.models.find((entry) => entry.id === result.recommendations?.balanced);
        if (model && result.state === 'ready') applyPreset(model);
        else if (result.source === 'reference' && selectedProvider()?.presets?.length) {
          const preset = selectedProvider().presets.find((entry) =>
            !entry.regionIds?.length || entry.regionIds.includes(region.id));
          if (preset) applyPreset(preset);
        }
      }
      renderCatalog(result);
    } catch (error) {
      if (request === requestNumber) modelStatus.textContent = ctx.describeError(error);
    }
  }

  function syncModelPicker() {
    requestNumber += 1;
    const provider = selectedProvider();
    loadModels.hidden = !provider?.supportsModelList;
    workspaceField.hidden = provider?.id !== 'dashscope';
    modelListBox.replaceChildren();
    modelStatus.textContent = provider?.supportsModelList ? '' : t('ai.v13.providers.manualModelHint');
  }

  function beginEdit(config) {
    clearSaveError();
    editingId = config.id;
    editingConfig = config;
    manualRates = Boolean(config.pricing);
    autofilledPricing = config.pricing ?? null;
    manualContext = Boolean(config.contextLength);
    contextInput.value = String(config.contextLength ?? '');
    catalogOutputLimit = config.catalogOutputLimit;
    workspaceInput.value = config.discoveryWorkspace ?? '';
    formTitle.textContent = t('ai.v13.providers.editTitle');
    saveButton.textContent = t('ai.v13.providers.saveChanges');
    cancelButton.hidden = false;
    nameInput.value = config.name ?? '';
    providerSelect.value = config.providerId;
    syncRegions();
    regionSelect.value = config.regionId;
    // Rebuild the preset list for the saved region without applying the first
    // preset (that would overwrite the saved model and price).
    syncPresets({apply: false});
    const provider = selectedProvider();
    const region = provider?.regions?.find((entry) => entry.id === config.regionId);
    baseUrlInput.value = config.baseUrl || region?.baseUrl || '';
    baseUrlInput.disabled = !provider?.custom;
    localCheck.checked = config.allowLocalNetwork === true;
    modelInput.value = config.modelId ?? '';
    inputPrice.value = config.pricing ? String(config.pricing.inputPerMillion ?? '') : '';
    outputPrice.value = config.pricing ? String(config.pricing.outputPerMillion ?? '') : '';
    cachedPrice.value = String(config.pricing?.cachedInputPerMillion ?? '');
    currencyInput.value = config.pricing?.currency ?? 'USD';
    concurrencyInput.value = String(config.concurrency ?? 3);
    timeoutInput.value = String(Math.round(Number(config.timeoutMs ?? 180000) / 1000));
    batchBudgetInput.value = config.batchInputTokens ? String(config.batchInputTokens) : '';
    presetSelect.value = '';
    presetNote.textContent = t('ai.v13.providers.editHint');
    keyInput.value = '';
    syncModelPicker();
    syncKeyState();
    void refreshModels();
    formBlock?.scrollIntoView({behavior: 'smooth', block: 'start'});
    modelInput.focus();
  }

  function resetForm() {
    clearSaveError();
    editingId = null;
    editingConfig = null;
    manualRates = manualContext = false;
    autofilledPricing = null;
    catalogOutputLimit = null;
    contextInput.value = '';
    workspaceInput.value = '';
    formTitle.textContent = t('ai.v13.providers.addTitle');
    saveButton.textContent = t('ai.v13.providers.save');
    cancelButton.hidden = true;
    nameInput.value = '';
    providerSelect.value = providers[0]?.id ?? '';
    syncRegions();
    const provider = selectedProvider();
    const region = provider?.regions?.[0] ?? null;
    regionSelect.value = region?.id ?? '';
    baseUrlInput.value = region?.baseUrl ?? '';
    baseUrlInput.disabled = !provider?.custom;
    localCheck.checked = false;
    keyInput.value = '';
    keyInput.placeholder = '';
    keyStatus.textContent = '';
    modelInput.value = '';
    inputPrice.value = '';
    outputPrice.value = '';
    cachedPrice.value = '';
    currencyInput.value = 'USD';
    concurrencyInput.value = '3';
    timeoutInput.value = '180';
    batchBudgetInput.value = '';
    presetSelect.value = '';
    presetNote.textContent = '';
    syncModelPicker();
  }

  const saveButton = el('button', {
    className: 'button button--primary',
    type: 'button',
    text: t('ai.v13.providers.save'),
    onClick: async () => {
      saveButton.disabled = true;
      clearSaveError();
      try {
        const provider = selectedProvider();
        const region = provider.regions.find((entry) => entry.id === regionSelect.value);
        const modelId = modelInput.value.trim();
        const baseUrl = provider.custom ? baseUrlInput.value.trim() : region.baseUrl;
        const keyProvided = keyInput.value.trim() !== '';
        const editing = Boolean(editingId && editingConfig);
        const regionChanged = editing && (
          provider.id !== editingConfig.providerId
          || region.id !== editingConfig.regionId
          || endpointKey(baseUrl) !== endpointKey(editingConfig.baseUrl)
        );
        const fail = (key) => {
          showSaveError(key);
          saveButton.disabled = false;
        };
        if (!modelId) {
          fail('ai.v13.providers.modelRequired');
          return;
        }
        // A blank key means "keep the saved key" only when the endpoint is
        // unchanged. Changing provider/region/Base URL invalidates the old key
        // reference and requires a new key (the store enforces this too).
        if (regionChanged && !keyProvided && (!provider.custom || editingConfig?.hasCredential)) {
          fail('ai.v13.providers.keyRequiredForChange');
          return;
        }
        if (!provider.custom && !keyProvided && (!editing || !editingConfig?.hasCredential)) {
          fail('ai.v13.providers.keyRequired');
          return;
        }
        const input = Number(inputPrice.value);
        const output = Number(outputPrice.value);
        const inputFilled = inputPrice.value.trim() !== '';
        const outputFilled = outputPrice.value.trim() !== '';
        // Prices are optional display metadata. Both sides must be valid before
        // a cost can be shown; a partial price is stored as unknown, never as 0.
        const pricing = inputFilled && outputFilled
          && Number.isFinite(input) && input >= 0
          && Number.isFinite(output) && output >= 0
          ? {
            inputPerMillion: input,
            outputPerMillion: output,
            cachedInputPerMillion: cachedPrice.value.trim() ? Number(cachedPrice.value) : null,
            currency: currencyInput.value.trim() || 'USD',
            sourceUrl: autofilledPricing?.sourceUrl ?? null,
            confirmedAt: autofilledPricing?.confirmedAt ?? new Date().toISOString()
          }
          : null;
        const payload = {
          name: nameInput.value.trim() || provider.label,
          providerId: provider.id,
          regionId: region.id,
          baseUrl,
          modelId,
          pricing,
          catalogOutputLimit,
          contextLength: contextInput.value ? Number(contextInput.value) : null,
          discoveryWorkspace: workspaceInput.value.trim(),
          concurrency: Number(concurrencyInput.value) || 3,
          timeoutMs: Math.max(10, Math.min(600, Number(timeoutInput.value) || 180)) * 1000,
          batchInputTokens: batchBudgetInput.value.trim() === ''
            ? null
            : (Number(batchBudgetInput.value) || null),
          allowLocalNetwork: localCheck.checked
        };
        // Copying a key from a provider dashboard often adds a trailing newline.
        // Trim only the outer whitespace here; the server rejects an internal
        // line break (it would corrupt the Authorization header).
        if (keyProvided) payload.apiKey = keyInput.value.trim();
        else if (!editing) payload.apiKey = '';
        let saved;
        const modelParametersChanged = editing && (
          payload.contextLength !== (editingConfig.contextLength ?? null)
          || payload.catalogOutputLimit !== (editingConfig.catalogOutputLimit ?? null)
          || ['inputPerMillion', 'outputPerMillion', 'cachedInputPerMillion', 'currency'].some((parameter) =>
            (pricing?.[parameter] ?? null) !== (editingConfig.pricing?.[parameter] ?? null))
        );
        if (editing && (regionChanged || modelId !== editingConfig.modelId || modelParametersChanged)) {
          saved = await api.post('/api/ai/providers/configs', {...payload, copyModelConfigId: editingId});
          ctx.toast(dt('savedCopy'));
        } else if (editing) {
          saved = await api.patch(`/api/ai/providers/configs/${encodeURIComponent(editingId)}`, payload);
          ctx.toast(t('ai.v13.providers.updated'));
        } else {
          saved = await api.post('/api/ai/providers/configs', payload);
          ctx.toast(t('ai.v13.providers.saved'));
        }
        if (saved?.config?.supportsModelList) {
          void api.post('/api/ai/providers/models', {configId: saved.config.id}).catch(() => {});
        }
        keyInput.value = '';
        resetForm();
        ctx.navigate('/settings');
      } catch (error) {
        showSaveError(error);
        saveButton.disabled = false;
      }
    }
  });

  const initialConfig = configs.find((config) => config.isDefault && config.providerId !== 'custom');
  if (initialConfig) providerSelect.value = initialConfig.providerId;
  syncRegions();
  if (initialConfig) {
    regionSelect.value = initialConfig.regionId;
    baseUrlInput.value = initialConfig.baseUrl;
    syncPresets({apply: false});
  }

  formBlock = el('div', {className: 'setting-block', style: {marginTop: '18px'}},
    formTitle,
    el('div', {className: 'grid-2-equal', style: {marginTop: '10px'}},
      field(t('ai.v13.providers.name'), nameInput),
      field(t('ai.v13.providers.provider'), providerSelect),
      field(t('ai.v13.providers.region'), regionSelect)),
    field(t('ai.v13.providers.baseUrl'), baseUrlInput),
    field(t('ai.v13.providers.apiKey'), keyInput, t('ai.v13.providers.keyHint')),
    keyStatus,
    workspaceField,
    el('div', {className: 'grid-2-equal'},
      field(t('ai.v13.providers.preset'), presetSelect),
      field(t('ai.v13.providers.model'), modelInput)),
    presetNote,
    el('div', {className: 'inline'}, loadModels, modelStatus),
    modelListBox,
    field(dt('context'), contextInput),
    el('div', {className: 'small tertiary', text: t('ai.v13.providers.priceOptional')}),
    el('div', {className: 'grid-2-equal'},
      field(t('ai.v13.providers.inputPrice'), inputPrice),
      field(t('ai.v13.providers.outputPrice'), outputPrice)),
    field(t('ai.v13.providers.cachedInputPrice'), cachedPrice),
    field(t('ai.v13.providers.currency'), currencyInput),
    el('div', {className: 'grid-2-equal'},
      field(t('ai.v13.providers.concurrency'), concurrencyInput, t('ai.v13.providers.concurrencyHint')),
      field(t('ai.v13.providers.timeout'), timeoutInput, t('ai.v13.providers.timeoutHint'))),
    field(t('ai.v13.providers.batchInput'), batchBudgetInput, t('ai.v13.providers.batchInputHint')),
    el('label', {className: 'choice', style: {marginTop: '10px'}},
      localCheck,
      el('div', {className: 'choice-text'},
        el('div', {className: 'choice-title', text: t('ai.v13.providers.localTitle')}),
        el('div', {className: 'choice-desc', text: t('ai.v13.providers.localDesc')}))),
    el('div', {className: 'callout callout--neutral', style: {marginTop: '12px'}}, t('ai.v13.providers.security')),
    saveErrorHost,
    el('div', {className: 'inline', style: {marginTop: '12px'}}, saveButton, cancelButton));
  body.append(formBlock);
  setTimeout(() => { if (formBlock.isConnected) void refreshModels(); }, 0);

  return card;
}
