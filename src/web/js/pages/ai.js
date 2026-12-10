import {api} from '../api.js';
import {buildSpeechAnalysis, renderSessionUsage} from './transcripts.js';
import {createModal} from '../dialog.js';
import {
  chip,
  clear,
  el,
  emptyState,
  formatDateTime,
  formatInteger,
  pageHead
} from '../ui.js';
import {platformLabel} from './shared.js';
import {renderAnalysisReport} from './ai-report.js';
import {buildAnalysisProgress} from './ai-progress.js';
import {providerConfigState} from './ai-config-state.js';
import {chooseInitialSessionId} from './ai-selection.js';
import {
  AI_OUTPUT_LOCALES,
  DEFAULT_LOCALE,
  localeDescriptor,
  localeDescriptors
} from '../../../shared/locales.mjs';

/**
 * AI analysis centre (v0.13.1).
 *
 * One flow only:
 *   1. choose a recorded broadcast;
 *   2. choose a configured API provider/model;
 *   3. choose the analysis scope;
 *   4. review price, task size and budget;
 *   5. click "Start AI analysis".
 *
 * The local program creates the internal packages, calls the provider, validates
 * the answer, imports it in one transaction and saves the report. There is no
 * anonymous free route, no prompt copying and no JSON paste/upload UI.
 */

const CONSENT_KEY = 'livememory.aiConsent.v1';
const TERMINAL = new Set(['complete', 'partial', 'failed', 'canceled', 'interrupted', 'needs_action']);

function field(label, control, hint = null) {
  return el('div', {className: 'field'},
    el('label', {className: 'label', text: label}),
    control,
    hint ? el('div', {className: 'small tertiary', text: hint}) : null);
}

function stepCard(index, title, desc) {
  return el('div', {className: 'step-card'},
    el('span', {className: 'step-index', text: String(index)}),
    el('div', {className: 'step-title', text: title}),
    el('div', {className: 'step-desc', text: desc}));
}

function localeLabel(t, locale) {
  const descriptor = localeDescriptor(locale);
  return descriptor ? descriptor.nativeName : (locale ?? '—');
}

function consentDialog(ctx, {speech = false, archive = false, rerun = false} = {}) {
  return new Promise((resolve) => {
    const modal = createModal({title: ctx.t('ai.center.consentTitle'), t: ctx.t});
    modal.body.append(
      el('p', {className: 'modal-desc', text: ctx.t('ai.center.consentBody')}),
      el('p', {className: 'small tertiary', text: ctx.t('ai.center.consentHint')}),
      ...(speech ? [el('p', {className: 'small tertiary', text: ctx.t('transcripts.aiConsent')})] : []),
      ...(archive ? [el('p', {className: 'small tertiary', text: ctx.t('transcripts.archiveConsent')})] : []),
      ...(rerun ? [el('p', {className: 'small tertiary', text: ctx.t('transcripts.rerun')})] : []));
    modal.dialog.addEventListener('close', () => resolve(false), {once: true});
    const cancel = el('button', {
      className: 'button button--ghost',
      type: 'button',
      text: ctx.t('common.cancel'),
      onClick: () => {
        modal.close();
        resolve(false);
      }
    });
    const ok = el('button', {
      className: 'button button--primary',
      type: 'button',
      text: ctx.t('ai.center.consentContinue'),
      onClick: () => {
        modal.close();
        resolve(true);
      }
    });
    modal.actions.append(cancel, ok);
    ok.focus();
  });
}

function consentGranted() {
  try {
    return window.localStorage.getItem(CONSENT_KEY) === 'granted';
  } catch {
    return false;
  }
}

function rememberConsent() {
  try {
    window.localStorage.setItem(CONSENT_KEY, 'granted');
  } catch {
    // Private mode / disabled storage: ask again next time.
  }
}

function priceText(ctx, config) {
  if (!config || !config.pricing) return ctx.t('ai.v13.price.optional');
  return ctx.t('ai.v13.price.paidValue', {
    input: String(config.pricing.inputPerMillion),
    output: String(config.pricing.outputPerMillion),
    currency: config.pricing.currency
  });
}

function configLine(config) {
  if (!config) return '—';
  return `${config.providerId} / ${config.regionId} / ${config.modelId || '—'}`;
}

function memoryAllowed(config) {
  return Boolean(config
    && config.capabilities?.session
    && config.capabilities?.memory);
}

function viewersPerBatch(config) {
  const context = Number(config?.contextLength ?? 0);
  if (context >= 200000) return 20;
  if (context >= 100000) return 15;
  return 10;
}

function estimatedRequests(config, scope, session) {
  // Session request count depends on the real message sizes and the token
  // budget chosen at task start; showing a made-up number is worse than saying
  // it is automatic. Memory-only requests can be estimated from viewers.
  if (scope !== 'memory') return null;
  const viewers = Math.max(0, Number(session?.uniqueViewerCount ?? 0));
  return Math.max(1, Math.ceil(viewers / viewersPerBatch(config)));
}

function mmss(ms) {
  if (!Number.isFinite(Number(ms)) || Number(ms) < 0) return null;
  const total = Math.round(Number(ms) / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0 ? `${minutes}m ${String(seconds).padStart(2, '0')}s` : `${seconds}s`;
}

export const aiPage = {
  titleKey: 'ai.pageTitle',

  async render(container, ctx, params, query) {
    const t = ctx.t;
    const sessionsPayload = await api.get('/api/sessions?limit=100&includeArchived=1');
    const sessions = sessionsPayload.sessions ?? [];
    const requestedId = query?.get('session') ?? null;
    if (requestedId && !sessions.some((session) => session.id === requestedId)) {
      // The requested broadcast may be older than the first 100 rows. Resolve it
      // by stable id instead of relying on the list window or a title match.
      try {
        const detail = await api.get(`/api/sessions/${encodeURIComponent(requestedId)}`);
        if (detail?.session?.id) sessions.unshift(detail.session);
      } catch {
        // Deleted or inaccessible: fall back to the normal first session.
      }
    }
    let providerData = {providers: [], configs: []};
    let providerLoadFailed = false;
    try {
      providerData = await api.get('/api/ai/providers');
    } catch {
      providerLoadFailed = true;
    }
    const providerConfigs = providerData.configs ?? [];

    container.append(pageHead({title: t('ai.pageTitle'), subtitle: t('ai.pageSubtitle')}));

    if (sessions.length === 0) {
      container.append(el('div', {className: 'card card--padded'},
        emptyState({
          title: t('ai.setup.empty'),
          glyph: '◇',
          action: el('button', {
            className: 'button button--primary',
            type: 'button',
            text: t('nav.live'),
            onClick: () => ctx.navigate('/live')
          })
        })));
      return undefined;
    }

    container.append(el('div', {className: 'steps'},
      stepCard(1, t('ai.center.stepSession'), t('ai.center.stepSessionDesc')),
      stepCard(2, t('ai.center.stepConfig'), t('ai.center.stepConfigDesc')),
      stepCard(3, t('ai.center.stepScope'), t('ai.center.stepScopeDesc')),
      stepCard(4, t('ai.center.stepConfirm'), t('ai.center.stepConfirmDesc')),
      stepCard(5, t('ai.center.stepStart'), t('ai.center.stepStartDesc'))));

    let selectedId = chooseInitialSessionId(sessions, requestedId);
    // The AI output language is its own persisted preference (`follow-ui` by
    // default), not the interface language. The list is the `aiOutput` subset of
    // the registry, so a language without prompts can never be sent to a
    // provider, and the default pre-selects the configured preference.
    const outputLocales = Array.isArray(ctx.state.aiLocales) && ctx.state.aiLocales.length > 0
      ? ctx.state.aiLocales
      : localeDescriptors(AI_OUTPUT_LOCALES);
    let locale = outputLocales.some((entry) => entry.code === ctx.aiOutputLocale)
      ? ctx.aiOutputLocale
      : outputLocales.some((entry) => entry.code === DEFAULT_LOCALE)
        ? DEFAULT_LOCALE
        : (outputLocales[0]?.code ?? ctx.locale);
    let runScope = 'session';
    let status = null;
    let timer = null;
    let requestTicker = null;
    let busy = false;
    let statusEpoch = 0;
    let reportEpoch = 0;
    // Report reading language is independent from both the UI language and the
    // analysis output language. `null` means "show the stored original".
    let reportLocale = null;
    let translationTimer = null;
    let translationError = null;
    let reportController = null;

    const sessionSelect = el('select', {className: 'select', attrs: {'aria-label': t('ai.center.sessionLabel')}},
      sessions.map((session) => el('option', {
        value: session.id,
        text: `${session.roomTitle || platformLabel(session.platform, t)} · ${formatDateTime(session.startedAt, ctx.locale)}`
      })));
    sessionSelect.value = selectedId;

    const languageSelect = el('select', {className: 'select', attrs: {'aria-label': t('ai.center.languageLabel')}},
      outputLocales.map((entry) => el('option', {value: entry.code, text: entry.nativeName || entry.code})));
    languageSelect.value = locale;

    const configSelect = el('select', {className: 'select', attrs: {'aria-label': t('ai.center.configLabel')}},
      providerConfigs.map((config) => el('option', {
        value: config.id,
        text: `${config.name} · ${config.modelId || '—'}`
      })));
    const defaultConfig = providerConfigs.find((config) => config.isDefault) ?? providerConfigs[0];
    if (defaultConfig) configSelect.value = defaultConfig.id;

    const scopeSelect = el('select', {className: 'select', attrs: {'aria-label': t('ai.center.scopeLabel')}});
    const configSummary = el('div', {className: 'small tertiary'});
    const pricingSummary = el('div', {className: 'small tertiary'});
    const scaleSummary = el('div', {className: 'def-list'});
    const requestEstimate = el('span', {className: 'def-value'});
    const identityWarning = el('div', {className: 'callout callout--warn', hidden: true, style: {marginTop: '12px'}});
    const scopeHint = el('div', {className: 'callout callout--neutral', hidden: true});
    const configWarning = el('div', {className: 'callout callout--warn', hidden: true});
    const configNotice = el('div', {className: 'callout callout--neutral', hidden: true});

    const startButton = el('button', {
      className: 'button button--primary',
      type: 'button',
      text: t('ai.center.start')
    });

    const chat = el('input', {type: 'checkbox', checked: true});
    chat.checked = true;
    const speech = el('input', {type: 'checkbox'});
    const rerunSources = el('input', {type: 'checkbox'});
    const sourcePreview = el('p', {className: 'small tertiary', attrs: {role: 'status'}});
    const speechStatus = el('div');
    const savedChat = chip(t('ai.center.saved.session'), 'accent');
    savedChat.hidden = true;
    const contentOptions = el('div', {className: 'field', hidden: true},
      el('div', {className: 'label', text: t('transcripts.content')}),
      el('div', {className: 'inline'},
        el('label', {className: 'checkbox-row'}, chat, t('transcripts.chat')),
        el('label', {className: 'checkbox-row'}, speech, t('transcripts.voice'))),
      el('p', {className: 'small tertiary', text: t('transcripts.sourceHelp')}),
      sourcePreview,
      el('details', {}, el('summary', {text: t('transcripts.advanced')}),
        el('label', {className: 'checkbox-row'}, rerunSources, t('transcripts.rerunSelected'))),
      el('div', {className: 'inline'}, savedChat));
    const chatSettings = el('div', {className: 'field'},
      field(t('ai.center.scopeLabel'), scopeSelect), scopeHint,
      el('div', {className: 'divider'}),
      el('div', {className: 'small tertiary', text: t('ai.center.scaleTitle')}),
      scaleSummary, identityWarning);
    const speechSessions = new Map();
    const attemptedPreparation = new Set();
    let speechAnalysis = null;
    let planKey = null;
    let plannedSources = null;

    const setupCard = el('section', {className: 'card'},
      el('div', {className: 'card-head'},
        el('div', {className: 'card-title', text: t('ai.center.setupTitle')}),
        chip(t('ai.center.badge'), 'accent')),
      el('div', {className: 'card-body'},
        el('div', {className: 'grid-2-equal'},
          field(t('ai.center.sessionLabel'), sessionSelect),
          field(t('ai.center.languageLabel'), languageSelect, t('ai.center.languageHint'))),
        el('div', {className: 'grid-2-equal'},
          field(t('ai.center.configLabel'), configSelect),
          el('div', {className: 'field'},
            el('button', {
              className: 'button button--secondary',
              type: 'button',
              text: t('ai.center.openSettings'),
              onClick: () => ctx.navigate('/settings')
            }))),
        configSummary,
        pricingSummary,
        configWarning,
        configNotice,
        contentOptions,
        chatSettings,
        el('div', {className: 'inline', style: {marginTop: '14px'}},
          startButton)));

    const statusCard = el('section', {className: 'card', hidden: true},
      el('div', {className: 'card-head'},
        el('div', {className: 'card-title', text: t('ai.center.statusTitle')}),
        el('div', {className: 'inline'},
          el('button', {
            className: 'button button--ghost button--small',
            type: 'button',
            text: t('ai.v13.run.refresh'),
            onClick: () => refreshStatus()
          }))),
      el('div', {className: 'card-body'}));
    const statusText = el('div', {className: 'auto-status', attrs: {role: 'status', 'aria-live': 'polite'}});
    const progressBar = el('div', {
      className: 'analysis-progress',
      attrs: {
        role: 'progressbar',
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': '0'
      }
    });
    const progressFill = el('div', {className: 'analysis-progress-fill'});
    progressBar.append(progressFill);
    const progressParts = el('div', {className: 'analysis-progress-parts'});
    const progressText = el('div', {className: 'small tertiary'});
    const requestStatus = el('div', {className: 'small tertiary', hidden: true});
    const requestElapsed = el('div', {className: 'small tertiary', hidden: true});
    const savedStatus = el('div', {className: 'small tertiary', hidden: true});
    const taskLocaleStatus = el('div', {className: 'small tertiary', hidden: true});
    const budgetStatus = el('div', {className: 'small tertiary', hidden: true});
    const statsHost = el('div', {className: 'def-list'});
    const statsNote = el('div', {className: 'callout callout--warn small', hidden: true});
    // A dedicated, explicit recovery panel. It is not the pause/resume toggle:
    // the user must be able to find "继续最终汇总" without guessing what the
    // generic "继续" button will retry.
    const recoveryPanel = el('div', {className: 'recovery-panel', hidden: true});
    const recoveryTitle = el('div', {className: 'recovery-title'});
    const recoverySummary = el('div', {className: 'def-list'});
    const recoveryReason = el('div', {className: 'small tertiary'});
    const recoveryNote = el('div', {className: 'small tertiary', style: {marginTop: '8px'}});
    const recoveryPrimary = el('button', {
      className: 'button button--primary button--small',
      type: 'button'
    });
    const recoveryDetailsButton = el('button', {
      className: 'button button--ghost button--small',
      type: 'button',
      text: t('ai.center.errorDetails')
    });
    recoveryPanel.append(
      recoveryTitle,
      recoverySummary,
      recoveryReason,
      el('div', {className: 'inline', style: {marginTop: '10px'}}, recoveryPrimary, recoveryDetailsButton),
      recoveryNote);
    const errorText = el('div', {className: 'auto-error', attrs: {role: 'alert'}, hidden: true});
    const errorDetailsText = el('div', {className: 'small tertiary'});
    const errorDetails = el('details', {className: 'auto-details', hidden: true},
      el('summary', {text: t('ai.center.errorDetails')}),
      errorDetailsText);
    const pauseButton = el('button', {
      className: 'button button--ghost button--small',
      type: 'button',
      text: t('ai.v13.run.pause'),
      hidden: true
    });
    const cancelButton = el('button', {
      className: 'button button--ghost button--small',
      type: 'button',
      text: t('ai.center.cancel'),
      hidden: true
    });
    statusCard.querySelector('.card-body').append(
      progressBar,
      progressText,
      progressParts,
      requestStatus,
      requestElapsed,
      savedStatus,
      taskLocaleStatus,
      budgetStatus,
      statusText,
      recoveryPanel,
      statsHost,
      statsNote,
      el('div', {className: 'inline', style: {marginTop: '10px'}}, pauseButton, cancelButton),
      errorText,
      errorDetails);

    const reportHost = el('div', {className: 'report-host'});
    const readingControls = el('div', {className: 'report-reading', hidden: true});
    const readingHint = el('p', {className: 'small tertiary', text: t('transcripts.readingSources')});
    const fusionHint = el('p', {className: 'small tertiary', attrs: {role: 'status'}});
    const readingButtons = {};
    for (const key of ['chat', 'voice']) {
      readingButtons[key] = el('button', {type: 'button', className: 'button button--secondary',
        text: t(`transcripts.${key}`), onClick: () => chooseReadingSource(key)});
    }
    readingControls.append(readingHint, el('div', {className: 'inline'},
      readingButtons.chat, readingButtons.voice), fusionHint);
    let readingChoice = null;
    let readingReport = null;
    let readingMode = null;
    const chatHistory = el('div', {className: 'field'});
    const speechHistory = el('div');
    const usageHistory = el('div');
    const taskHistory = el('details', {className: 'card card-body', hidden: true},
      el('summary', {text: t('ai.jobs.title')}), usageHistory, chatHistory, speechHistory);
    const speechCard = el('section', {className: 'card', hidden: true},
      el('div', {className: 'card-head'},
        el('div', {className: 'card-title', text: t('transcripts.voice')})),
      el('div', {className: 'card-body'}, speechStatus));
    container.append(el('div', {className: 'analysis-workspace'}, setupCard,
      el('div', {className: 'analysis-tasks'}, statusCard, speechCard, taskHistory)), readingControls, reportHost);

    function mountContentOptions() {
      speechAnalysis = null;
      planKey = null;
      plannedSources = null;
      savedChat.hidden = true;
      chat.checked = true;
      speech.checked = false;
      rerunSources.checked = false;
      const session = selectedSession();
      contentOptions.hidden = session?.platform !== 'youtube' || session.simulated || session.status === 'live';
      speechStatus.replaceChildren();
      speechHistory.replaceChildren();
      chatHistory.replaceChildren();
      usageHistory.replaceChildren();
      taskHistory.hidden = contentOptions.hidden;
      taskHistory.open = false;
      speechCard.hidden = contentOptions.hidden;
      if (!contentOptions.hidden) {
        speechAnalysis = speechSessions.get(session.id);
        if (!speechAnalysis) {
          speechAnalysis = buildSpeechAnalysis(ctx, session, (reportChanged, usage) => {
            syncStartGate();
            if (usage && selectedId === session.id) renderUsageHistory(usage);
            if (reportChanged && selectedId === session.id) {
              planKey = null;
              void refreshReport();
            }
          });
          speechSessions.set(session.id, speechAnalysis);
        }
        speechStatus.append(speechAnalysis.node);
        speechHistory.append(speechAnalysis.reports);
      }
      syncStartGate();
    }

    function renderUsageHistory(usage) {
      const node = renderSessionUsage(ctx, usage);
      usageHistory.replaceChildren(...(node ? [node] : []));
    }

    function selectedSession() {
      return sessions.find((session) => session.id === selectedId) ?? null;
    }

    function selectedConfig() {
      return providerConfigs.find((config) => config.id === configSelect.value) ?? null;
    }

    function renderScopeOptions() {
      const config = selectedConfig();
      const previous = runScope;
      const allowed = memoryAllowed(config);
      const options = [['session', t('ai.v13.scope.session')]];
      if (allowed) {
        options.push(['memory', t('ai.v13.scope.memory')]);
        options.push(['both', t('ai.v13.scope.both')]);
      }
      scopeSelect.replaceChildren(...options.map(([value, label]) => el('option', {value, text: label})));
      if (!options.some(([value]) => value === previous)) runScope = 'session';
      scopeSelect.value = runScope;
      scopeSelect.disabled = !allowed;
      scopeHint.hidden = allowed;
      scopeHint.textContent = allowed ? '' : t('ai.v13.run.locked');
    }

    function renderSummary() {
      const config = selectedConfig();
      const session = selectedSession();
      const state = providerConfigState(config);
      configSummary.textContent = config
        ? `${config.name} · ${configLine(config)} · ${config.capabilities?.memory
          ? t('ai.v13.capability.memory')
          : (config.capabilities?.session ? t('ai.v13.capability.session') : t('ai.v13.capability.untested'))}`
        : (providerLoadFailed ? t('ai.center.configLoadFailed') : t('ai.center.noConfigShort'));
      pricingSummary.textContent = config
        ? priceText(ctx, config)
        : '';
      configWarning.hidden = true;
      configWarning.textContent = '';
      configNotice.hidden = true;
      configNotice.textContent = '';
      if (providerLoadFailed) {
        configWarning.hidden = false;
        configWarning.textContent = t('ai.center.configLoadFailed');
      } else if (!config) {
        configWarning.hidden = false;
        configWarning.textContent = t('ai.center.noConfig');
      } else if (state.kind === 'missing_key') {
        configWarning.hidden = false;
        configWarning.textContent = t('ai.center.configMissingKey');
      } else if (state.kind === 'test_failed') {
        configWarning.hidden = false;
        configWarning.textContent = t('ai.center.configTestFailed', {
          reason: state.detail ? String(state.detail).slice(0, 200) : t('common.unknown')
        });
      } else if (state.kind === 'untested') {
        configNotice.hidden = false;
        configNotice.textContent = t('ai.center.configUntested');
      }
      const messages = Number(session?.messageCount ?? 0);
      const viewers = Number(session?.uniqueViewerCount ?? 0);
      const unidentified = Number(session?.unidentifiedMessageCount ?? 0);
      scaleSummary.replaceChildren(
        el('div', {className: 'def-row'},
          el('span', {className: 'def-key', text: t('ai.center.scaleMessages')}),
          el('span', {className: 'def-value', text: formatInteger(messages, ctx.locale)})),
        el('div', {className: 'def-row'},
          el('span', {className: 'def-key', text: t('ai.center.scaleViewers')}),
          el('span', {className: 'def-value', text: formatInteger(viewers, ctx.locale)})),
        el('div', {className: 'def-row'},
          el('span', {className: 'def-key', text: t('ai.center.scaleUnidentified')}),
          el('span', {className: 'def-value', text: formatInteger(unidentified, ctx.locale)})),
        el('div', {className: 'def-row'},
          el('span', {className: 'def-key', text: t('ai.center.scaleRequests')}),
          requestEstimate));
      identityWarning.hidden = unidentified <= 0;
      identityWarning.textContent = unidentified > 0
        ? t('ai.center.identityWarning', {
          total: formatInteger(messages, ctx.locale),
          unidentified: formatInteger(unidentified, ctx.locale),
          identified: formatInteger(viewers, ctx.locale)
        })
        : '';
      syncStartGate();
    }

    function syncStartGate() {
      const config = selectedConfig();
      const state = providerConfigState(config);
      chat.disabled = speech.disabled = rerunSources.disabled = runScope === 'memory';
      const useSources = !contentOptions.hidden && runScope !== 'memory';
      sourcePreview.hidden = !useSources;
      if (useSources) {
        const url = sourcePlanUrl();
        if (planKey !== url) {
          planKey = url;
          plannedSources = null;
          sourcePreview.textContent = '';
          void api.get(url).then(plan => {
            if (planKey !== url) return;
            plannedSources = plan;
            syncStartGate();
          }).catch(() => {});
        }
        if (plannedSources) {
          const plan = plannedSources;
          const actions = [
            plan.analyzeChat ? t('transcripts.analyzeSource', {source: t('transcripts.chat')})
              : plan.chatResultId ? t('transcripts.reuseSource', {source: t('transcripts.chat')}) : '',
            plan.analyzeSpeech ? t('transcripts.analyzeSource', {source: t('transcripts.voice')})
              : plan.speechSource ? t('transcripts.reuseSource', {source: t('transcripts.voice')}) : '',
            plan.update ? t('transcripts.updateReport') : !plan.analyzeChat ? t('transcripts.upToDate') : ''
          ].filter(Boolean);
          sourcePreview.textContent = actions.join(' · ');
        }
      }
      startButton.disabled = Boolean(busy)
        || status?.status === 'running'
        || Boolean(speechAnalysis?.running())
        || (useSources && !chat.checked && !speech.checked)
        || (useSources && runScope === 'session' && plannedSources &&
          !plannedSources.analyzeChat && !plannedSources.update)
        || !state.usable;
      const plan = useSources ? plannedSources : null;
      const requests = plan && !plan.analyzeChat && !plan.analyzeSpeech
        ? (runScope === 'both' ? estimatedRequests(config, 'memory', selectedSession()) : 0)
        : useSources ? null : estimatedRequests(config, runScope, selectedSession());
      requestEstimate.textContent = requests === null ? t('ai.center.scaleRequestsAuto')
        : formatInteger(requests + Number(Boolean(plan?.fuse)), ctx.locale);
    }

    function sourcePlanUrl() {
      const query = new URLSearchParams({
        chat: Number(chat.checked), speech: Number(speech.checked),
        rerunChat: Number(chat.checked && rerunSources.checked),
        rerunSpeech: Number(speech.checked && rerunSources.checked)
      });
      return `/api/sessions/${encodeURIComponent(selectedId)}/transcripts/plan?${query}`;
    }

    function stageLabel(current) {
      const stage = current?.stage ?? 'preparing';
      const index = Math.max(0, Number(current?.batchIndex ?? 0));
      const total = Math.max(0, Number(current?.batchTotal ?? 0));
      const sessionIndex = Math.max(0, Number(current?.sessionBatchIndex ?? 0));
      const sessionTotal = Math.max(0, Number(current?.sessionBatchTotal ?? 0));
      // The terminal stage used to fall back to "preparing" and show a broken
      // "准备数据 · 95%" on a failed aggregate. Use the real task outcome.
      if (current?.status === 'failed') {
        return current.recovery ? t('ai.center.incomplete') : t('ai.center.failed');
      }
      if (current?.status === 'needs_action') return t('ai.center.needsAction');
      if (current?.status === 'interrupted') return t('ai.center.interrupted');
      if (current?.status === 'paused') return t('ai.v13.stage.paused');
      const keys = {
        preparing: 'ai.v13.stage.preparing',
        packaging_session: 'ai.v13.stage.packagingSession',
        session_analyzing: 'ai.v13.stage.sessionAnalyzing',
        session_batch_done: 'ai.v13.stage.sessionBatchDone',
        session_aggregating: 'ai.v13.stage.sessionAggregating',
        session_importing: 'ai.v13.stage.sessionImporting',
        session_done: 'ai.v13.stage.sessionDone',
        packaging_memory: 'ai.v13.stage.packagingMemory',
        memory_analyzing: 'ai.v13.stage.memoryAnalyzing',
        memory_importing: 'ai.v13.stage.memoryImporting',
        memory_batch_done: 'ai.v13.stage.memoryBatchDone',
        memory_done: 'ai.v13.stage.memoryDone',
        resuming: 'ai.v13.stage.resuming',
        paused: 'ai.v13.stage.paused',
        complete: 'ai.center.complete',
        canceled: 'ai.center.canceled',
        failed: 'ai.center.failed',
        needs_action: 'ai.center.needsAction',
        interrupted: 'ai.center.interrupted',
        incomplete: 'ai.center.incomplete'
      };
      if (stage === 'session_analyzing' && sessionTotal > 1) {
        return t('ai.v13.stage.sessionBatchAnalyzing', {
          index: String(sessionIndex),
          total: String(sessionTotal)
        });
      }
      if (stage === 'session_aggregating') {
        return t('ai.v13.stage.sessionAggregating', {
          total: String(sessionTotal)
        });
      }
      if (stage === 'memory_analyzing' || stage === 'memory_importing' || stage === 'memory_batch_done') {
        return t(key ?? 'ai.v13.stage.preparing', {index, total});
      }
      return keys[stage] ? t(keys[stage]) : t('ai.v13.stage.preparing');
    }

    function durationLabel(ms) {
      const total = Math.max(0, Math.round(Number(ms) / 1000));
      const minutes = Math.floor(total / 60);
      const seconds = total % 60;
      return minutes > 0
        ? t('ai.center.request.durationMinutes', {minutes: String(minutes), seconds: String(seconds).padStart(2, '0')})
        : t('ai.center.request.durationSeconds', {seconds: String(seconds)});
    }

    function elapsedLabel(ms) {
      const total = Math.max(0, Math.round(Number(ms) / 1000));
      const minutes = Math.floor(total / 60);
      const seconds = total % 60;
      return minutes > 0
        ? t('ai.center.request.elapsedMinutes', {minutes: String(minutes), seconds: String(seconds).padStart(2, '0')})
        : t('ai.center.request.elapsedSeconds', {seconds: String(seconds)});
    }

    function reasonText(code) {
      const key = `ai.center.reason.${code}`;
      const value = t(key);
      return value === key ? t('ai.center.reason.unknown', {code: String(code ?? '')}) : value;
    }

    /**
     * Technical diagnostics, assembled locally from the task status. It never
     * includes the model's raw answer, chat text, API key or headers; only the
     * stable error code, stage, job/batch identity and field paths.
     */
    function technicalDetailLines(current) {
      const error = current?.error;
      if (!error) return [];
      const latest = current?.memoryJob?.latestError ?? current?.sessionJob?.latestError ?? null;
      const fieldErrors = Array.isArray(error.errors) && error.errors.length > 0
        ? error.errors
        : (Array.isArray(latest?.errors) ? latest.errors : []);
      const lines = [`${t('ai.center.errorMeta.code')}: ${error.code ?? latest?.code ?? '—'}`];
      if (error.stage) lines.push(`${t('ai.center.errorMeta.stage')}: ${error.stage}`);
      if (error.jobId) lines.push(`${t('ai.center.errorMeta.job')}: ${error.jobId}`);
      if (Number.isInteger(Number(error.batchIndex)) && Number(error.batchIndex) >= 1) {
        lines.push(`${t('ai.center.errorMeta.batch')}: ${formatInteger(error.batchIndex, ctx.locale)}`
          + (error.batchId ? ` (${error.batchId})` : ''));
      } else if (error.batchId) {
        lines.push(`${t('ai.center.errorMeta.batch')}: ${error.batchId}`);
      } else if (error.stage === 'session_aggregating') {
        lines.push(`${t('ai.center.errorMeta.batch')}: ${t('ai.center.errorMeta.aggregateStage')}`);
      }
      if (fieldErrors.length > 0) {
        lines.push(`${t('ai.center.errorMeta.fields')}:`);
        for (const item of fieldErrors.slice(0, 12)) {
          const params = item?.params && Object.keys(item.params).length > 0
            ? ` ${JSON.stringify(item.params)}`
            : '';
          lines.push(`  ${item?.path || '(root)'}: ${item?.code ?? 'UNKNOWN'}${params}`);
        }
      }
      if (Array.isArray(current.batchErrors) && current.batchErrors.length > 0) {
        lines.push(`${t('ai.center.errorMeta.failedBatches')}:`);
        for (const entry of current.batchErrors.slice(0, 8)) {
          lines.push(`  ${t('ai.center.errorMeta.batch')} ${formatInteger(entry.batchIndex ?? 0, ctx.locale)}: ${entry.code ?? 'UNKNOWN'}`
            + (entry.batchId ? ` (${entry.batchId})` : '')
            + (entry.finishReason ? ` · ${t('ai.center.errorMeta.finishReason')}: ${entry.finishReason}` : '')
            + (entry.outputTruncated ? ` · ${t('ai.center.errorMeta.outputTruncated')}` : '')
            + (entry.splitPath ? ` · ${t('ai.center.errorMeta.splitPath')}: ${entry.splitPath}` : ''));
          for (const item of (entry.errors ?? []).slice(0, 6)) {
            lines.push(`    ${item?.path || '(root)'}: ${item?.code ?? 'UNKNOWN'}`);
          }
        }
      }
      lines.push(`${t('ai.center.errorMeta.recoverable')}: ${error.recoverable === true
        ? t('ai.center.errorMeta.yes')
        : t('ai.center.errorMeta.no')}`);
      if (error.finishReason) {
        lines.push(`${t('ai.center.errorMeta.finishReason')}: ${error.finishReason}`);
      }
      if (error.outputTruncated) {
        lines.push(`${t('ai.center.errorMeta.outputKind')}: ${t('ai.center.errorMeta.outputTruncated')}`);
      } else if (error.providerEmpty) {
        lines.push(`${t('ai.center.errorMeta.outputKind')}: ${t('ai.center.errorMeta.providerEmpty')}`);
      }
      if (error.splitPath) {
        lines.push(`${t('ai.center.errorMeta.splitPath')}: ${error.splitPath}`);
      }
      if (error.suggestedAction) {
        const actionKeys = {
          'resume-aggregate': 'actionResumeAggregate',
          'resume-session': 'actionResumeSession',
          'resume-memory': 'actionResumeMemory',
          resume: 'actionResume',
          'change-model': 'actionChangeModel'
        };
        lines.push(`${t('ai.center.errorMeta.action')}: ${t(
          `ai.center.errorMeta.${actionKeys[error.suggestedAction] ?? 'actionCheck'}`
        )}`);
      }
      return lines;
    }

    function renderProgress(current) {
      const progress = buildAnalysisProgress(current);
      progressBar.hidden = false;
      progressParts.replaceChildren();
      if (progress.percent === null) {
        progressBar.dataset.indeterminate = 'true';
        progressBar.removeAttribute('aria-valuenow');
        progressBar.setAttribute('aria-valuetext', t('ai.center.progressIndeterminate'));
        progressFill.style.width = '35%';
        progressText.textContent = `${stageLabel(current)} · ${t('ai.center.progressIndeterminate')}`;
      } else {
        delete progressBar.dataset.indeterminate;
        progressBar.setAttribute('aria-valuenow', String(progress.percent));
        progressBar.setAttribute('aria-valuetext', `${progress.percent}%`);
        progressFill.style.width = `${progress.percent}%`;
        progressText.textContent = `${stageLabel(current)} · ${progress.percent}%`;
      }
      for (const part of progress.parts) {
        if (part.key === 'session') {
          if (part.batchTotal > 1) {
            progressParts.append(el('div', {className: 'small tertiary'},
              t('ai.center.progressSessionBatches', {
                done: formatInteger(part.batchDone, ctx.locale),
                total: formatInteger(part.batchTotal, ctx.locale)
              })));
            if (part.aggregateRequired) {
              progressParts.append(el('div', {className: 'small tertiary'},
                part.aggregateDone
                  ? t('ai.center.progressAggregateDone')
                  : t('ai.center.progressAggregate')));
            }
          } else {
            progressParts.append(el('div', {className: 'small tertiary'},
              t('ai.center.progressSession', {
                done: part.complete ? 1 : 0,
                total: 1
              })));
          }
        } else if (part.skipped) {
          progressParts.append(el('div', {className: 'small tertiary'},
            t('ai.center.progressMemorySkipped', {
              reason: reasonText(part.reason ?? 'ANALYSIS_MEMORY_NO_VIEWERS')
            })));
        } else {
          progressParts.append(el('div', {className: 'small tertiary'},
            t('ai.center.progressMemory', {
              done: formatInteger(part.done, ctx.locale),
              total: formatInteger(part.total, ctx.locale)
            })));
          if (part.viewersTotal > 0) {
            progressParts.append(el('div', {className: 'small tertiary'},
              t('ai.center.progressViewers', {
                done: formatInteger(part.viewersDone, ctx.locale),
                total: formatInteger(part.viewersTotal, ctx.locale)
              })));
          }
        }
      }
      // Hierarchical aggregate progress is a separate, real unit. It is only
      // shown after the planner has actually created partial-summary nodes, so
      // the console never implies a hierarchy when a single final request fits.
      const aggregate = current?.aggregate ?? null;
      if (aggregate?.mode === 'hierarchical'
        && Number(aggregate.levelCount ?? 0) > 0
        && Number(aggregate.nodeTotal ?? 0) > 0
        && aggregate.finalSaved !== true) {
        progressParts.append(el('div', {className: 'small tertiary'},
          t('ai.center.progressAggregateNodes', {
            done: formatInteger(aggregate.nodesComplete ?? 0, ctx.locale),
            total: formatInteger(aggregate.nodeTotal ?? 0, ctx.locale),
            level: formatInteger(aggregate.level ?? 1, ctx.locale)
          })));
      }
      if (aggregate?.fallback === 'deterministic') {
        progressParts.append(el('div', {className: 'small tertiary'},
          t('ai.center.progressAggregateFallback')));
      }
    }

    function requestKindLabel(kind) {
      if (!kind) return t('ai.center.request.unknown');
      if (kind === 'session-aggregate' || kind.startsWith('session-aggregate-l')) {
        return t('ai.center.request.aggregate');
      }
      if (kind.startsWith('memory')) return t('ai.center.request.memory');
      return t('ai.center.request.session');
    }

    function requestStateLabel(request) {
      if (!request) return '';
      if (request.retrying) {
        return t('ai.center.request.retrying', {
          attempt: String(request.attempt ?? 1),
          max: String(request.maxAttempts ?? 1)
        });
      }
      if (request.receivedOutput) return t('ai.center.request.output');
      if (request.receivedHeaders) return t('ai.center.request.headers');
      return t('ai.center.request.waiting');
    }

    function renderRequestDetail(current) {
      const request = current?.currentRequest ?? null;
      const last = current?.lastRequest ?? null;
      if (!request && !last) {
        requestStatus.hidden = true;
        requestElapsed.hidden = true;
        return;
      }
      requestStatus.hidden = false;
      if (request) {
        const batch = Number.isFinite(Number(request.batchIndex)) && request.batchIndex !== null
          ? ` · ${t('ai.center.request.batch', {index: formatInteger(request.batchIndex, ctx.locale)})}`
          : '';
        requestStatus.textContent = `${requestKindLabel(request.kind)} · ${requestStateLabel(request)}${batch}`;
        requestElapsed.hidden = false;
        requestElapsed.dataset.startedAt = String(request.startedAt ?? '');
        requestElapsed.textContent = elapsedLabel(Date.now() - Number(request.startedAt ?? Date.now()));
      } else {
        requestStatus.textContent = t('ai.center.request.last', {
          kind: requestKindLabel(last.kind),
          outcome: t(`ai.center.request.outcome.${last.outcome ?? 'failed'}`),
          elapsed: durationLabel(last.elapsedMs ?? 0)
        });
        requestElapsed.hidden = true;
        requestElapsed.dataset.startedAt = '';
      }
    }

    function renderSaved(current) {
      const saved = current?.saved;
      if (!saved) {
        savedStatus.hidden = true;
        return;
      }
      const parts = [];
      if (saved.sessionReport) parts.push(t('ai.center.saved.session'));
      if (Number(saved.sessionBatches ?? 0) > 0 && Number(current.sessionBatchTotal ?? 0) > 1) {
        parts.push(t('ai.center.saved.sessionBatches', {
          done: formatInteger(saved.sessionBatches, ctx.locale),
          total: formatInteger(current.sessionBatchTotal, ctx.locale)
        }));
      }
      if (Number(saved.memoryBatches ?? 0) > 0) {
        parts.push(t('ai.center.saved.memoryBatches', {
          done: formatInteger(saved.memoryBatches, ctx.locale),
          total: formatInteger(current.memoryBatchTotal ?? 0, ctx.locale)
        }));
      }
      if (Number(current.memorySplitBatches ?? 0) > 0) {
        parts.push(t('ai.center.saved.memorySplits', {
          count: formatInteger(current.memorySplitBatches, ctx.locale)
        }));
      }
      if (saved.memory) parts.push(t('ai.center.saved.memory'));
      savedStatus.hidden = parts.length === 0;
      savedStatus.textContent = parts.length > 0
        ? `${t('ai.center.saved.label')}: ${parts.join(' · ')}`
        : '';
    }

    function renderBudget(current) {
      const elapsed = Number(current?.taskElapsedMs);
      const parts = [];
      if (Number.isFinite(elapsed)) parts.push(t('ai.center.task.elapsed', {elapsed: elapsedLabel(elapsed)}));
      if (current?.waitingAggregate) parts.push(t('ai.center.task.waitingAggregate'));
      if (current?.currentSplitPath) {
        parts.push(t('ai.center.task.splittingBatch', {path: current.currentSplitPath}));
      }
      if (current?.needsUserAction) parts.push(t('ai.center.task.needsAction'));
      if (current?.canResume && current.status !== 'running' && !current.recovery) {
        parts.push(t('ai.center.task.resumeHint'));
      }
      budgetStatus.hidden = parts.length === 0;
      budgetStatus.textContent = parts.join(' · ');
    }

    function renderStats(current) {
      clear(statsHost);
      statsNote.hidden = true;
      statsNote.textContent = '';
      const attempts = current?.attemptStats;
      const requests = current?.requestStats;
      const output = current?.outputStats;
      const rows = [];
      if (attempts && Number(attempts.total ?? 0) > 0) {
        rows.push([t('ai.center.stats.attempts'), formatInteger(attempts.total ?? 0, ctx.locale)]);
        // These are API/provider request outcomes, not a claim that the model's
        // answer passed validation or that the task is complete.
        rows.push([t('ai.center.stats.succeeded'), formatInteger(attempts.succeeded ?? 0, ctx.locale)]);
        rows.push([t('ai.center.stats.failed'), formatInteger(attempts.failed ?? 0, ctx.locale)]);
        rows.push([t('ai.center.stats.canceled'), formatInteger(attempts.canceled ?? 0, ctx.locale)]);
        rows.push([t('ai.center.stats.timedOut'), formatInteger(attempts.timedOut ?? 0, ctx.locale)]);
        rows.push([t('ai.center.stats.retried'), formatInteger(attempts.retried ?? 0, ctx.locale)]);
      }
      if (Number(output?.rejected ?? 0) > 0) {
        rows.push([t('ai.center.stats.outputRejected'), formatInteger(output.rejected, ctx.locale)]);
      }
      if (Number(output?.truncations ?? 0) > 0) {
        rows.push([t('ai.center.stats.truncations'), formatInteger(output.truncations, ctx.locale)]);
      }
      if (Number(output?.emptyResponses ?? 0) > 0) {
        rows.push([t('ai.center.stats.emptyResponses'), formatInteger(output.emptyResponses, ctx.locale)]);
      }
      if (Number(output?.autoRetries ?? 0) > 0) {
        rows.push([t('ai.center.stats.autoRecovery'), formatInteger(output.autoRetries, ctx.locale)]);
      }
      if (Number(output?.splits ?? 0) > 0) {
        rows.push([t('ai.center.stats.splits'), formatInteger(output.splits, ctx.locale)]);
      }
      if (output?.lastFinishReason) {
        rows.push([t('ai.center.stats.finishReason'), output.lastFinishReason]);
      }
      if (Number(current?.savedResults ?? 0) > 0) {
        rows.push([t('ai.center.stats.savedResults'), formatInteger(current.savedResults, ctx.locale)]);
      }
      if (requests) {
        rows.push([t('ai.center.stats.active'), `${formatInteger(requests.active ?? 0, ctx.locale)} / ${formatInteger(requests.concurrency ?? 0, ctx.locale)}`]);
        rows.push([t('ai.center.stats.queued'), formatInteger(requests.waiting ?? 0, ctx.locale)]);
        rows.push([t('ai.center.stats.modelTime'), requests.averageModelMs === null
          ? '—'
          : t('ai.center.stats.msValue', {ms: formatInteger(requests.averageModelMs, ctx.locale)})]);
        rows.push([t('ai.center.stats.queueWait'), t('ai.center.stats.msValue', {ms: formatInteger(requests.queueWaitMs ?? 0, ctx.locale)})]);
        rows.push([t('ai.center.stats.throttleWait'), t('ai.center.stats.msValue', {ms: formatInteger(requests.throttleWaitMs ?? 0, ctx.locale)})]);
        rows.push([t('ai.center.stats.rateLimited'), formatInteger(requests.rateLimited ?? 0, ctx.locale)]);
      }
      const efficiency = current?.efficiency ?? null;
      const reportedRequests = Number(current?.usage?.requests ?? 0);
      if (current?.usage && reportedRequests > 0) {
        rows.push([t('ai.center.stats.tokens'), t('ai.v13.run.usageTokens', {
          input: formatInteger(current.usage.inputTokens ?? 0, ctx.locale),
          output: formatInteger(current.usage.outputTokens ?? 0, ctx.locale)
        })]);
        if (Number(efficiency?.reasoningTokens ?? 0) > 0) {
          rows.push([t('ai.center.stats.reasoningTokens'),
            formatInteger(efficiency.reasoningTokens, ctx.locale)]);
        }
        if (Number(efficiency?.cachedInputTokens ?? 0) > 0) {
          rows.push([t('ai.center.stats.cachedTokens'),
            formatInteger(efficiency.cachedInputTokens, ctx.locale)]);
        }
        if (current.usage.cost) {
          // A token x published-price calculation, never a provider invoice.
          rows.push([t('ai.center.stats.cost'), t('ai.v13.run.usageCost', {
            amount: Number(current.usage.cost.amount).toFixed(4),
            currency: current.usage.cost.currency
          })]);
        } else {
          rows.push([t('ai.center.stats.cost'), t('ai.center.stats.costUnknown')]);
        }
      } else if (Number(current?.usageUnknownAttempts ?? 0) > 0) {
        rows.push([t('ai.center.stats.usage'), t('ai.center.stats.usageUnknown')]);
      }
      if (efficiency) {
        const unknown = Number(efficiency.unknownUsageAttempts ?? 0);
        if (efficiency.tokenSource === 'partial' || efficiency.tokenSource === 'unknown') {
          rows.push([t('ai.center.stats.usageSource'), t('ai.center.stats.usageSourceValue', {
            known: formatInteger(Math.max(0, Number(efficiency.requestsWithUsage ?? 0)), ctx.locale),
            unknown: formatInteger(unknown, ctx.locale)
          })]);
        }
        if (Number(efficiency.retryTokens ?? 0) > 0) {
          const share = Number(efficiency.retryShare ?? 0);
          rows.push([t('ai.center.stats.retryCost'), t('ai.center.stats.retryCostValue', {
            tokens: formatInteger(efficiency.retryTokens, ctx.locale),
            percent: (share * 100).toFixed(1)
          })]);
        }
        if (efficiency.tokensPer100Viewers !== null && Number(efficiency.viewersCovered ?? 0) > 0) {
          rows.push([t('ai.center.stats.per100Viewers'),
            formatInteger(efficiency.tokensPer100Viewers, ctx.locale)]);
        }
        if (efficiency.costPer100Viewers !== null) {
          rows.push([t('ai.center.stats.costPer100Viewers'), t('ai.v13.run.usageCost', {
            amount: Number(efficiency.costPer100Viewers).toFixed(4),
            currency: efficiency.costCurrency ?? ''
          })]);
        }
        if (efficiency.tokensPer100Facts !== null && Number(efficiency.factsSaved ?? 0) > 0) {
          rows.push([t('ai.center.stats.per100Facts'),
            formatInteger(efficiency.tokensPer100Facts, ctx.locale)]);
        }
      }
      const perJob = current?.usageByJob;
      if (perJob?.session && perJob?.memory) {
        const usageLine = (usage) => t('ai.center.stats.requestsTokens', {
          requests: formatInteger(usage.requests ?? 0, ctx.locale),
          input: formatInteger(usage.inputTokens ?? 0, ctx.locale),
          output: formatInteger(usage.outputTokens ?? 0, ctx.locale)
        });
        rows.push([t('ai.center.stats.sessionUsage'), usageLine(perJob.session)]);
        rows.push([t('ai.center.stats.memoryUsage'), usageLine(perJob.memory)]);
      }
      if (current?.estimatedRemainingMs !== null
        && current?.estimatedRemainingMs !== undefined
        && Number.isFinite(Number(current.estimatedRemainingMs))) {
        rows.push([t('ai.center.stats.eta'), mmss(current.estimatedRemainingMs) ?? '—']);
      }
      statsHost.append(...rows.map(([key, value]) => el('div', {className: 'def-row'},
        el('span', {className: 'def-key', text: key}),
        el('span', {className: 'def-value', text: value}))));
      if (!current.running && current.status !== 'complete' && Number(output?.rejected ?? 0) > 0) {
        statsNote.hidden = false;
        statsNote.textContent = t('ai.center.stats.apiNotAnalysis');
      }
    }

    function renderRecovery(current) {
      const recovery = current?.recovery ?? null;
      recoveryPanel.hidden = !recovery;
      if (!recovery) return;
      const session = recovery.session ?? {};
      const memory = recovery.memory ?? {};
      const rows = [];
      if (Number(session.batchTotal ?? 0) > 0) {
        rows.push([
          t('ai.center.recovery.sessionSaved'),
          t('ai.center.recovery.valueSaved', {
            saved: formatInteger(session.batchesSaved ?? 0, ctx.locale),
            total: formatInteger(session.batchTotal ?? 0, ctx.locale)
          })
        ]);
      }
      if (session.aggregateRequired) {
        rows.push([
          t('ai.center.recovery.aggregate'),
          session.aggregateDone
            ? t('ai.center.recovery.aggregateDone')
            : (current.status === 'failed' || current.status === 'partial'
              ? t('ai.center.recovery.aggregateFailed')
              : t('ai.center.recovery.aggregatePending'))
        ]);
      }
      if (Number(memory.batchTotal ?? 0) > 0) {
        rows.push([
          t('ai.center.recovery.memorySaved'),
          t('ai.center.recovery.valueSaved', {
            saved: formatInteger(memory.batchesSaved ?? 0, ctx.locale),
            total: formatInteger(memory.batchTotal ?? 0, ctx.locale)
          })
        ]);
        if (Number(memory.viewersTotal ?? 0) > 0) {
          rows.push([
            t('ai.center.recovery.viewers'),
            t('ai.center.recovery.valueSaved', {
              saved: formatInteger(memory.viewersProcessed ?? 0, ctx.locale),
              total: formatInteger(memory.viewersTotal ?? 0, ctx.locale)
            })
          ]);
        }
        if (Number(memory.splitBatches ?? 0) > 0) {
          rows.push([
            t('ai.center.recovery.splitBatches'),
            t('ai.center.recovery.splitValue', {
              done: formatInteger(
                Math.max(0, Number(memory.splitBatches ?? 0) - Number(memory.pendingSplitBatches ?? 0)),
                ctx.locale
              ),
              total: formatInteger(memory.splitBatches ?? 0, ctx.locale)
            })
          ]);
        }
      }
      if (Number(recovery.savedResults ?? 0) > 0) {
        rows.push([
          t('ai.center.recovery.savedResults'),
          formatInteger(recovery.savedResults, ctx.locale)
        ]);
      }
      recoverySummary.replaceChildren(...rows.map(([key, value]) => el('div', {className: 'def-row'},
        el('span', {className: 'def-key', text: key}),
        el('span', {className: 'def-value', text: value}))));
      recoveryTitle.textContent = t('ai.center.recovery.title');
      recoveryReason.textContent = `${t('ai.center.recovery.reason')}: ${current.error
        ? reasonText(current.error.code)
        : t('ai.center.recovery.noReason')}`;
      const actionLabels = {
        'resume-aggregate': 'resumeAggregate',
        'resume-session': 'resumeSession',
        'resume-memory': 'resumeMemory',
        'change-model': 'changeModel'
      };
      recoveryPrimary.textContent = t(`ai.center.recovery.${actionLabels[recovery.action] ?? 'resumeSession'}`);
      recoveryPrimary.disabled = !(recovery.action === 'change-model' || recovery.canResume === true);
      const noteKeys = {
        aggregate: 'noteAggregate',
        session: 'noteSession',
        memory: 'noteMemory',
        config: 'noteConfig'
      };
      let noteKey = noteKeys[recovery.kind] ?? 'noteConfig';
      if (recovery.kind === 'memory' && current.error?.outputTruncated) {
        noteKey = 'noteMemoryTruncated';
      } else if (recovery.kind === 'memory' && current.error?.providerEmpty) {
        noteKey = 'noteMemoryEmpty';
      }
      recoveryNote.textContent = t(`ai.center.recovery.${noteKey}`, {
        saved: formatInteger(session.batchesSaved ?? 0, ctx.locale),
        total: formatInteger(session.batchTotal ?? 0, ctx.locale),
        done: formatInteger(memory.viewersProcessed ?? 0, ctx.locale),
        all: formatInteger(memory.viewersTotal ?? 0, ctx.locale)
      });
    }

    async function activateRecovery() {
      const recovery = status?.recovery;
      if (!recovery || busy) return;
      if (recovery.action === 'change-model') {
        ctx.navigate('/settings');
        return;
      }
      if (recovery.canResume !== true) return;
      busy = true;
      recoveryPrimary.disabled = true;
      syncStartGate();
      try {
        const current = await api.post('/api/ai/analyze/resume', {
          sessionId: selectedId,
          consent: true
        });
        renderStatus(current);
        if (current.running) timer = window.setTimeout(refreshStatus, 800);
        ctx.toast(t('ai.center.recovery.resumed'), {tone: 'info'});
      } catch (error) {
        ctx.toast(ctx.describeError(error), {tone: 'error'});
      } finally {
        busy = false;
        recoveryPrimary.disabled = false;
        syncStartGate();
      }
    }

    function syncRequestTicker(active) {
      if (requestTicker) {
        window.clearInterval(requestTicker);
        requestTicker = null;
      }
      if (!active) return;
      // Local clock only: the server supplies the request start time, so the
      // displayed "running for" value never invents progress or an ETA.
      requestTicker = window.setInterval(() => {
        const startedAt = Number(status?.currentRequest?.startedAt);
        if (!Number.isFinite(startedAt) || startedAt <= 0) return;
        requestElapsed.textContent = elapsedLabel(Date.now() - startedAt);
      }, 1000);
    }

    function renderStatus(current) {
      status = current;
      const visible = Boolean(current && current.status && current.status !== 'idle');
      statusCard.hidden = !visible;
      if (!visible) {
        syncRequestTicker(false);
        syncStartGate();
        return;
      }
      const running = current.status === 'running';
      // Recovery is no longer a relabelled pause button. Pause is only shown
      // while running; every resumable terminal state gets the explicit panel.
      pauseButton.hidden = !running;
      pauseButton.disabled = !running;
      pauseButton.textContent = t('ai.v13.run.pause');
      cancelButton.hidden = !running;
      syncStartGate();
      renderProgress(current);
      renderRequestDetail(current);
      renderSaved(current);
      renderBudget(current);
      renderRecovery(current);
      syncRequestTicker(running && Boolean(current.currentRequest));
      errorText.hidden = true;
      errorDetails.hidden = true;
      errorText.textContent = '';
      errorDetailsText.textContent = '';
      statusText.className = 'auto-status';
      taskLocaleStatus.hidden = !current.locale;
      taskLocaleStatus.textContent = current.locale
        ? t('ai.center.taskLocale', {locale: localeLabel(t, current.locale)})
        : '';
      const coverage = current.memoryJob?.memoryCoverage ?? null;
      const showError = (message) => {
        errorText.hidden = false;
        errorText.textContent = message;
        const lines = technicalDetailLines(current);
        errorDetails.hidden = lines.length === 0;
        errorDetailsText.textContent = lines.join('\n');
        errorDetailsText.style.whiteSpace = 'pre-wrap';
      };
      if (running) {
        statusText.textContent = t('ai.center.running');
      } else if (current.status === 'complete') {
        statusText.className = 'auto-status auto-status--success';
        statusText.textContent = [
          t('ai.center.complete'),
          current.memoryDone && coverage?.total > 0
            ? t('ai.center.completeMemoryStats', {
              processed: formatInteger(coverage.covered ?? 0, ctx.locale),
              total: formatInteger(coverage.total ?? 0, ctx.locale),
              semantic: formatInteger(coverage.semantic ?? 0, ctx.locale),
              objective: formatInteger(
                Number(coverage.no_semantics ?? 0) + Number(coverage.objective_only ?? 0),
                ctx.locale
              )
            })
            : null,
          current.memorySkipped
            ? t('ai.center.memorySkipped', {
              reason: reasonText(current.memorySkipReason ?? 'ANALYSIS_MEMORY_NO_VIEWERS')
            })
            : null
        ].filter(Boolean).join(' · ');
      } else if (current.status === 'canceled') {
        statusText.textContent = t('ai.center.canceled');
      } else if (current.status === 'paused') {
        statusText.textContent = t('ai.v13.stage.paused');
      } else if (current.status === 'needs_action') {
        statusText.textContent = t('ai.center.needsAction');
        showError(reasonText(current.error?.code));
      } else if (current.status === 'partial') {
        statusText.textContent = [
          t('ai.v13.run.partial'),
          coverage?.total > 0
            ? t('ai.center.partialMemoryStats', {
              processed: formatInteger(coverage.covered ?? 0, ctx.locale),
              total: formatInteger(coverage.total ?? 0, ctx.locale),
              pending: formatInteger(coverage.pending ?? 0, ctx.locale),
              failed: formatInteger(coverage.failed ?? 0, ctx.locale)
            })
            : null
        ].filter(Boolean).join(' · ');
        showError(reasonText(current.error?.code));
      } else if (current.recovery) {
        statusText.className = 'auto-status auto-status--warning';
        statusText.textContent = t('ai.center.incomplete');
        showError(reasonText(current.error?.code));
      } else {
        statusText.textContent = t('ai.center.failed');
        showError(reasonText(current.error?.code));
      }
      renderStats(current);
      if (!running) syncStartGate();
    }

    async function refreshStatus() {
      if (timer) {
        window.clearTimeout(timer);
        timer = null;
      }
      if (!selectedId) return;
      const requestId = ++statusEpoch;
      const sessionId = selectedId;
      try {
        const current = await api.get(`/api/ai/analyze/status?sessionId=${encodeURIComponent(sessionId)}`);
        if (requestId !== statusEpoch || sessionId !== selectedId) return;
        renderStatus(current);
        if (current.running) {
          timer = window.setTimeout(refreshStatus, 1500);
        } else if (TERMINAL.has(current.status)) {
          planKey = null;
          await refreshReport();
          await continueSpeech(sessionId, current);
          if (sessionId === selectedId) await speechAnalysis?.refresh();
        }
      } catch {
        if (requestId !== statusEpoch || sessionId !== selectedId) return;
        statusText.textContent = t('ai.v13.run.pollFailed');
        if (status?.running) timer = window.setTimeout(refreshStatus, 2500);
      }
    }

    async function continueSpeech(sessionId, current) {
      const next = current.speechPreparation;
      if (!next || selectedId !== sessionId || attemptedPreparation.has(sessionId) || speechAnalysis?.running()) return;
      attemptedPreparation.add(sessionId);
      await speechAnalysis?.start(next, {preauthorized: true});
    }

    async function refreshReport() {
      if (!selectedId) {
        reportEpoch += 1;
        clear(reportHost);
        reportController = null;
        return;
      }
      const requestId = ++reportEpoch;
      const sessionId = selectedId;
      let report = null;
      try {
        const suffix = reportLocale ? `?locale=${encodeURIComponent(reportLocale)}` : '';
        report = await api.get(`/api/ai/sessions/${encodeURIComponent(sessionId)}/report${suffix}`);
      } catch {
        report = null;
      }
      // A slower, older response must never append a second report after a newer
      // one (or after the user selected another broadcast).
      if (requestId !== reportEpoch || sessionId !== selectedId) return;
      if (!report && readingReport) return;
      savedChat.hidden = !report?.report;
      syncStartGate();
      readingReport = report;
      if (!report) return;
      taskHistory.hidden = contentOptions.hidden && !report.jobs.length &&
        !report.sessionUsage?.total.requests && !report.sessionUsage?.total.missingRecords;
      renderUsageHistory(report.sessionUsage);
      chatHistory.replaceChildren(...report.jobs.map(job => el('div', {className: 'inline'},
        chip(t(`ai.job.status.${job.status}`), job.complete ? 'accent' : 'neutral'),
        el('span', {className: 'small tertiary', text: formatDateTime(job.createdAt, ctx.locale)}),
        el('span', {className: 'small tertiary', text: t('ai.jobs.batches', {
          done: formatInteger(job.batchesImported, ctx.locale), total: formatInteger(job.batchTotal, ctx.locale)
        })}))));
      if (reportLocale === null) {
        reportLocale = report.displayLocale ?? report.reportLocale
          ?? report.readingSources?.voice?.locale ?? null;
      }
      renderReadingReport();
    }

    function chooseReadingSource(key) {
      const sources = readingReport?.readingSources;
      if (!sources?.[key]) return;
      const other = key === 'chat' ? 'voice' : 'chat';
      if (readingMode === 'combined') readingChoice = other;
      else if (readingMode !== key) readingChoice = sources.combined ? 'combined' : key;
      else return;
      stopTranslationPoll();
      translationError = null;
      renderReadingReport();
      if (readingReport.readingSources?.[readingMode]?.translation?.status === 'running' ||
          (readingMode === 'chat' && readingReport.translation?.status === 'running')) pollTranslation();
    }

    function renderReadingReport() {
      const report = readingReport;
      const sources = report.readingSources;
      readingMode = sources?.[readingChoice] ? readingChoice
        : sources?.combined ? 'combined' : sources?.voice ? 'voice' : 'chat';
      readingControls.hidden = !sources;
      fusionHint.textContent = sources?.pendingFusion ? t('transcripts.pendingFusion') : '';
      fusionHint.hidden = !fusionHint.textContent;
      for (const [key, button] of Object.entries(readingButtons)) {
        const available = Boolean(sources?.[key]);
        const pressed = available && (readingMode === key || readingMode === 'combined');
        const label = t(`transcripts.${key}`);
        button.disabled = !available;
        button.textContent = available ? label : `${label} · ${t('transcripts.sourceUnavailable')}`;
        button.setAttribute('aria-pressed', String(pressed));
      }
      const view = sources ? {...report,
        speech: readingMode === 'chat' ? null : sources[readingMode],
        readingSources: true
      } : report;
      reportController = renderAnalysisReport(ctx, view, {
        onAggregate: null,
        onLocaleChange: (locale) => {
          reportLocale = locale;
          translationError = null;
          refreshReport();
        },
        onTranslate: translateReport,
        onCancelTranslation: cancelTranslation,
        onOpenSettings: () => ctx.navigate('/settings'),
        translationError
      });
      reportHost.replaceChildren(...(reportController?.node ? [reportController.node] : []));
    }

    function stopTranslationPoll() {
      if (translationTimer) {
        window.clearTimeout(translationTimer);
        translationTimer = null;
      }
    }

    async function pollTranslation() {
      if (!selectedId || !reportLocale) return;
      const requestId = reportEpoch;
      const sessionId = selectedId;
      const locale = reportLocale;
      const view = readingMode;
      try {
        const current = await api.get(`/api/ai/sessions/${encodeURIComponent(sessionId)}/translation?locale=${encodeURIComponent(locale)}&view=${encodeURIComponent(view)}`);
        if (requestId !== reportEpoch || sessionId !== selectedId || locale !== reportLocale || view !== readingMode) return;
        reportController?.updateTranslation?.(current);
        if (current?.translation?.status === 'running') {
          translationTimer = window.setTimeout(pollTranslation, 1500);
        } else {
          await refreshReport();
        }
      } catch (error) {
        if (requestId !== reportEpoch || sessionId !== selectedId || view !== readingMode) return;
        translationError = ctx.describeError(error);
        ctx.toast(translationError, {tone: 'error'});
        await refreshReport();
      }
    }

    async function translateReport({configId, consent}) {
      if (!selectedId || !reportLocale) return;
      const sessionId = selectedId;
      const locale = reportLocale;
      const view = readingMode;
      const revision = readingReport.readingSources?.[view]?.id ?? null;
      stopTranslationPoll();
      translationError = null;
      try {
        const current = await api.post(
          `/api/ai/sessions/${encodeURIComponent(sessionId)}/translation`,
          {locale, configId, consent, view, revision}
        );
        if (sessionId !== selectedId || locale !== reportLocale || view !== readingMode) return;
        reportController?.updateTranslation?.(current);
        translationTimer = window.setTimeout(pollTranslation, 800);
      } catch (error) {
        if (sessionId !== selectedId || view !== readingMode) return;
        translationError = ctx.describeError(error);
        ctx.toast(translationError, {tone: 'error'});
        await refreshReport();
      }
    }

    async function cancelTranslation() {
      const sessionId = selectedId;
      const view = readingMode;
      const locale = reportLocale;
      const revision = readingReport?.readingSources?.[view]?.id ?? null;
      if (!sessionId || !locale) return;
      try {
        await api.post(`/api/ai/sessions/${encodeURIComponent(sessionId)}/translation/cancel`, {locale, view, revision});
        if (sessionId === selectedId && view === readingMode && locale === reportLocale) {
          stopTranslationPoll();
          await pollTranslation();
        }
      } catch (error) {
        if (sessionId === selectedId && view === readingMode) ctx.toast(ctx.describeError(error), {tone: 'error'});
      }
    }

    function syncUrl() {
      try {
        const suffix = selectedId ? `?session=${encodeURIComponent(selectedId)}` : '';
        window.history.replaceState(null, '', `#/ai${suffix}`);
      } catch {
        // History is best effort; the selection still works in memory.
      }
    }

    function renderAll() {
      renderScopeOptions();
      renderSummary();
    }

    async function startAnalysis() {
      if (busy) return;
      const config = selectedConfig();
      const state = providerConfigState(config);
      if (!config) {
        ctx.toast(providerLoadFailed ? t('ai.center.configLoadFailed') : t('ai.center.noConfigShort'), {tone: 'error'});
        return;
      }
      if (!state.usable) {
        ctx.toast(t('ai.center.configNotUsable'), {tone: 'error'});
        return;
      }
      const sessionId = selectedId;
      const speechEnabled = !contentOptions.hidden && runScope !== 'memory';
      const speechInput = {mode: 'subtitle', structured: true, configId: config.id, locale,
        rerun: speech.checked && rerunSources.checked};
      if (runScope !== 'session' && !memoryAllowed(config)) {
        ctx.toast(t('ai.v13.run.locked'), {tone: 'error'});
        return;
      }
      busy = true;
      syncStartGate();
      startButton.textContent = t('ai.center.starting');
      try {
        const plan = speechEnabled ? await api.get(sourcePlanUrl()) : null;
        if (sessionId !== selectedId) return;
        const scope = runScope === 'both' && plan && !plan.analyzeChat ? 'memory' : runScope;
        if (plan && !plan.analyzeChat && scope === 'session') {
          if (plan.update) await speechAnalysis.start({...speechInput, transcriptId: plan.transcriptId});
          return;
        }
        const forceChat = Boolean(plan?.analyzeChat && chat.checked && rerunSources.checked);
        if (!consentGranted() || plan?.update || forceChat) {
          if (!await consentDialog(ctx, {speech: plan?.update, archive: plan?.update && !plan.transcriptId,
            rerun: forceChat || speechInput.rerun})) return;
          rememberConsent();
        }
        if (sessionId !== selectedId) return;
        const runSpeech = Boolean(plan?.update);
        attemptedPreparation.delete(sessionId);
        statusEpoch += 1;
        reportEpoch += 1;
        const current = await api.post('/api/ai/analyze/run', {
          sessionId,
          locale,
          mode: scope,
          configId: config.id,
          consent: true,
          rerun: forceChat,
          unifiedSpeech: runSpeech ? {rerun: speechInput.rerun} : null
        });
        if (sessionId !== selectedId) return;
        statusEpoch += 1;
        renderStatus(current);
        if (current.running) timer = window.setTimeout(refreshStatus, 800);
        else await continueSpeech(sessionId, current);
        ctx.toast(t('ai.center.started'), {tone: 'info'});
      } catch (error) {
        if (sessionId !== selectedId) return;
        renderStatus({
          status: 'failed',
          stage: 'failed',
          mode: runScope === 'both' ? 'combined' : runScope,
          error: {code: error?.code ?? 'ANALYSIS_FAILED', detail: ctx.describeError(error)},
          requestStats: null
        });
        ctx.toast(ctx.describeError(error), {tone: 'error'});
      } finally {
        busy = false;
        startButton.textContent = t('ai.center.start');
        syncStartGate();
      }
    }

    async function cancelAnalysis() {
      if (!selectedId) return;
      try {
        const current = await api.post('/api/ai/analyze/cancel', {sessionId: selectedId});
        renderStatus(current);
      } catch (error) {
        ctx.toast(ctx.describeError(error), {tone: 'error'});
      }
    }

    async function pauseOrResume() {
      if (!selectedId) return;
      if (status?.canResume === true && status?.status !== 'running') {
        try {
          const current = await api.post('/api/ai/analyze/resume', {
            sessionId: selectedId,
            consent: true
          });
          renderStatus(current);
          if (current.running) timer = window.setTimeout(refreshStatus, 800);
        } catch (error) {
          ctx.toast(ctx.describeError(error), {tone: 'error'});
        }
        return;
      }
      try {
        const current = await api.post('/api/ai/analyze/pause', {sessionId: selectedId});
        renderStatus(current);
      } catch (error) {
        ctx.toast(ctx.describeError(error), {tone: 'error'});
      }
    }

    startButton.addEventListener('click', startAnalysis);
    chat.addEventListener('change', syncStartGate);
    speech.addEventListener('change', syncStartGate);
    rerunSources.addEventListener('change', syncStartGate);
    cancelButton.addEventListener('click', cancelAnalysis);
    pauseButton.addEventListener('click', pauseOrResume);
    recoveryPrimary.addEventListener('click', activateRecovery);
    recoveryDetailsButton.addEventListener('click', () => {
      errorDetails.hidden = false;
      errorDetails.open = true;
      errorDetails.scrollIntoView({block: 'nearest', behavior: 'smooth'});
      errorDetails.querySelector('summary')?.focus?.();
    });
    configSelect.addEventListener('change', renderAll);
    scopeSelect.addEventListener('change', () => {
      runScope = scopeSelect.value;
      renderSummary();
    });
    languageSelect.addEventListener('change', () => {
      locale = languageSelect.value;
    });
    sessionSelect.addEventListener('change', async () => {
      selectedId = sessionSelect.value;
      status = null;
      mountContentOptions();
      reportLocale = null;
      readingChoice = null;
      readingReport = null;
      readingControls.hidden = true;
      clear(reportHost);
      translationError = null;
      stopTranslationPoll();
      statusEpoch += 1;
      reportEpoch += 1;
      if (timer) {
        window.clearTimeout(timer);
        timer = null;
      }
      syncUrl();
      renderAll();
      await Promise.all([refreshStatus(), refreshReport()]);
    });

    syncUrl();
    mountContentOptions();
    renderAll();
    await Promise.all([refreshStatus(), refreshReport()]);
    return () => {
      for (const analysis of speechSessions.values()) analysis.dispose();
      if (timer) window.clearTimeout(timer);
      stopTranslationPoll();
      syncRequestTicker(false);
      statusEpoch += 1;
      reportEpoch += 1;
    };
  }
};
