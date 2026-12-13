import {api} from '../api.js';
import {createModal} from '../dialog.js';
import {chip, el, formatDateTime, formatInteger} from '../ui.js';
import {prepareSpeechWave} from './speech-wave.js';

const FAILED = new Set(['failed', 'cancelled']);
const ARCHIVE_STATES = new Set(['processing', 'live', 'temporary', 'rateLimited', 'restricted', 'unavailable']);
const COMPONENT_ERRORS = {
  ARCHIVE_COMPONENT_DOWNLOAD: 'transcripts.componentDownloadFailed',
  ARCHIVE_COMPONENT_INTEGRITY: 'transcripts.componentIntegrityFailed',
  ARCHIVE_COMPONENT_STORAGE: 'transcripts.componentStorageFailed',
  ARCHIVE_COMPONENT_START: 'transcripts.componentStartFailed'
};
const ANALYSIS_STAGES = {batch: 'transcripts.batchStage', merge: 'ai.center.recovery.aggregate',
  assemble: 'transcripts.stageAssemble',
  fusion: 'transcripts.updateReport', save: 'settings.saving', recover: 'transcripts.stageRecover',
  repair: 'transcripts.stageRepair', compress: 'transcripts.stageCompress'};
const ANALYSIS_ERRORS = {
  TRANSCRIPT_BUSY: 'ai.center.running',
  TRANSCRIPT_PROVIDER: 'ai.center.reason.AI_PROVIDER_CONFIG_REQUIRED',
  TRANSCRIPT_INPUT_LIMIT: 'ai.center.reason.ANALYSIS_CONTEXT_TOO_SMALL',
  TRANSCRIPT_CHANGED: 'transcripts.planChanged'
};

function usageDetails(ctx, usage) {
  const t = ctx.t;
  if (!usage) return t('common.unknown');
  const number = value => value == null ? '—' : formatInteger(value, ctx.locale);
  const unknown = usage.unknownUsageRequests ?? usage.requests;
  const known = usage.requests - unknown;
  const lines = [t('ai.center.stats.usageSourceValue', {known: number(known), unknown: number(unknown)})];
  if (known || usage.inputTokens || usage.outputTokens) {
    lines.push(`${t('ai.center.stats.tokens')} · ↓ ${number(usage.inputTokens)} / ↑ ${number(usage.outputTokens)} · Σ ${number((usage.inputTokens ?? 0) + (usage.outputTokens ?? 0))}`);
  }
  if (usage.cachedInputTokens != null) lines.push(`${t('ai.center.stats.cachedTokens')} · ${number(usage.cachedInputTokens)}`);
  if (usage.retryTokens != null) lines.push(`${t('ai.center.stats.retryCost')} · ${number(usage.retryTokens)}`);
  for (const [currency, amount] of Object.entries(usage.estimatedCost ?? {})) {
    lines.push(t('ai.report.translationCost', {currency,
      amount: new Intl.NumberFormat(ctx.locale, {maximumSignificantDigits: 5}).format(amount)}));
  }
  if ((usage.pricedRequests ?? 0) < usage.requests) lines.push(t('ai.report.translationUnknownCost'));
  if (usage.missingRecords) lines.push(t('transcripts.usageIncomplete'));
  return lines.join(' · ');
}

export function renderSessionUsage(ctx, totals) {
  if (!totals || !totals.total.requests && !totals.total.missingRecords) return null;
  const labels = {chat: 'transcripts.chat', voice: 'transcripts.voice', combined: 'transcripts.fusionUsage',
    translation: 'transcripts.translationUsage', total: 'transcripts.totalUsage'};
  return el('div', {className: 'field'},
    Object.entries(labels).flatMap(([category, label]) => {
      const usage = totals[category];
      if (!usage?.requests && !usage?.missingRecords) return [];
      return [el('p', {className: 'small tertiary', text: `${ctx.t(label)} · ${usageDetails(ctx, usage)}`})];
    }));
}

function confirmSpeech(ctx, hasTrack, rerun) {
  const {t} = ctx;
  return new Promise(resolve => {
    const modal = createModal({title: t('ai.center.consentTitle'), t});
    modal.body.append(el('p', {className: 'modal-desc', text: t('transcripts.aiConsent')}));
    if (!hasTrack) modal.body.append(el('p', {className: 'small tertiary', text: t('transcripts.archiveConsent')}));
    if (rerun) modal.body.append(el('p', {className: 'small tertiary', text: t('transcripts.rerun')}));
    modal.dialog.addEventListener('close', () => resolve(false), {once: true});
    modal.actions.append(el('button', {
      className: 'button button--ghost', type: 'button', text: t('common.cancel'),
      onClick: () => { resolve(false); modal.close(); }
    }), el('button', {
      className: 'button button--primary', type: 'button', text: t('ai.center.consentContinue'),
      onClick: () => { resolve(true); modal.close(); }
    }));
  });
}

export function buildSpeechAnalysis(ctx, session, onChange) {
  const {t} = ctx;
  const path = `/api/sessions/${encodeURIComponent(session.id)}/transcripts`;
  const progress = el('div', {className: 'auto-status', attrs: {role: 'status'}});
  const badges = el('div', {className: 'inline'});
  const reports = el('div', {className: 'report'});
  const latest = el('div', {className: 'field'});
  const node = el('div', {className: 'field'}, badges, progress, latest);
  let data;
  let timer;
  let stopped = false;
  let acting = false;
  let failure = '';
  let phase = '';
  let afterTransfer = null;
  let latestReport = null;
  let latestSpeechSource = null;

  const running = () => acting || afterTransfer !== null || data?.transfer.job?.status === 'running'
    || data?.speech.job?.status === 'running' || data?.jobs.some(job => job.status === 'running');
  const button = (label, onClick) => el('button', {
    className: 'button button--secondary button--small', type: 'button', text: t(label), onClick
  });
  function render() {
    const transfer = data?.transfer.job;
    const speech = data?.speech.job;
    const analysis = data?.jobs.find(job => job.status === 'running');
    badges.replaceChildren(
      ...(data?.tracks.length ? [chip(t('transcripts.reusable'), 'accent')] : []),
      ...(latestReport ? [chip(t('transcripts.voice'), 'accent')] : []));
    const progressState = analysis?.progress ?? {};
    let message = '';
    let messageParams = {n: progressState.part};
    if (failure) message = failure;
    else if (phase) message = phase;
    else if (analysis) {
      if (progressState.strategy === 'compress') {
        message = 'transcripts.autoRepairing';
        messageParams = {fields: (progressState.repairing ?? []).join(', ')};
      } else if (progressState.strategy === 'targeted-repair' || progressState.strategy === 'schema-repair') {
        message = 'transcripts.stageRepair';
      } else if (progressState.strategy === 'auto-continue') {
        message = 'transcripts.autoContinuing';
      } else if (progressState.strategy === 'split') {
        message = 'transcripts.stageSplit';
      } else if (progressState.stage === 'merge' && progressState.summaryKind === 'final') {
        message = 'transcripts.stageFinalSummary';
      } else if (progressState.part || progressState.stage !== 'batch') {
        message = ANALYSIS_STAGES[progressState.stage] ?? 'ai.center.running';
      } else {
        message = 'ai.center.running';
      }
    } else if (speech?.status === 'running') message = 'transcripts.recognizing';
    else if (transfer?.status === 'running') message = transfer.phase === 'download'
      ? 'transcripts.componentInitializing' : `transcripts.preparing.${transfer.kind}`;
    progress.textContent = message ? t(message, messageParams) : '';
    if (transfer?.diagnostic && failure === COMPONENT_ERRORS[transfer.diagnostic.code]) {
      const {name, version, appVersion, buildId, code, processCode} = transfer.diagnostic;
      progress.append(' · ', [`${name} ${version}`, `LiveMemory ${appVersion} / ${buildId}`, code, processCode]
        .filter(value => value != null).join(' · '));
    }
    if (analysis) {
      progress.append(' · ', t('transcripts.savedParts', {n: analysis.completed, total: analysis.total}));
      if (analysis.progress?.reusedSegments) {
        progress.append(' · ', t('transcripts.reusedSegments', {n: analysis.progress.reusedSegments}));
      }
      if (analysis.progress?.level) {
        const {level, mergeCompleted, mergeTotal, reused, modulesCompleted} = analysis.progress;
        progress.append(' · ', t('transcripts.mergeProgress', {level, done: mergeCompleted, total: mergeTotal, reused, modules: modulesCompleted}));
      }
      const recovery = analysis.recovery ?? analysis.progress?.recovery;
      if (recovery) {
        progress.append(' · ', t('transcripts.recoverySummary', {
          passes: recovery.autoPasses ?? 0,
          repairs: recovery.repairs ?? 0,
          compressions: recovery.compressions ?? 0,
          autoResumes: recovery.autoResumes ?? 0
        }));
      }
      if (analysis.usage) {
        progress.append(' · ', t('transcripts.analysisUsage',
          {requests: analysis.usage.requests, retries: analysis.usage.retries, merges: analysis.intermediates}));
        progress.append(' · ', usageDetails(ctx, analysis.usage));
      }
      const retry = analysis.progress?.retry;
      if (retry) {
        progress.append(' · ', t('transcripts.retryNumber', retry));
        if (retry.at > Date.now()) progress.append(' · ', t('transcripts.retryWait', {
          time: new Intl.DateTimeFormat(ctx.locale, {timeStyle: 'medium'}).format(retry.at)
        }));
      }
    }
    if (speech?.status === 'running' && speech.total) {
      progress.append(` · ${speech.completed}/${speech.total}`);
    }
    progress.hidden = !progress.textContent;
    onChange(false, data?.usage);
  }

  function renderReports() {
    const active = data?.jobs.find(job => job.status === 'running');
    const recent = data?.jobs.find(job => job.status !== 'running');
    const unresolved = data?.jobs.find(job => FAILED.has(job.status) && job.createdAt >= (recent?.createdAt ?? 0));
    latest.replaceChildren();
    if (!active && data?.canRebuildReport) latest.append(
      button('transcripts.rebuildSaved', () => act(() => api.post(`${path}/rebuild-report`, {}))),
      el('p', {className: 'small tertiary', text: t('transcripts.rebuildSavedHint')}));
    if (active) latest.append(button('transcripts.cancel', () =>
      act(() => api.post(`${path}/cancel`, {jobId: active.id}))));
    for (const job of new Set([recent, unresolved].filter(Boolean))) {
      const failed = FAILED.has(job.status);
      const stage = ANALYSIS_STAGES[job.failure?.stage];
      const code = job.failure?.code ?? 'ANALYSIS_FAILED';
      const reason = code === 'TRANSCRIPT_OUTPUT_LIMIT' ? 'transcripts.outputLimit' : `ai.center.reason.${code}`;
      latest.append(el('div', {className: 'inline'},
        chip(t(`transcripts.job.${job.status}`), failed ? 'neutral' : 'accent'),
        el('span', {className: 'small tertiary', text: formatDateTime(job.createdAt, ctx.locale)})));
      if (failed) latest.append(el('p', {className: 'small', text:
        [stage && t(stage, {n: job.failure?.part}), t(reason)].filter(Boolean).join(' · ')}),
      button('transcripts.retry', () => resume(job)));
    }
    const open = new Set([...reports.querySelectorAll('details[open]')].map(item => item.dataset.job));
    reports.replaceChildren(...(data?.jobs ?? []).map(job => {
      const failed = FAILED.has(job.status);
      const code = job.failure?.code ?? 'ANALYSIS_FAILED';
      const reason = code === 'TRANSCRIPT_OUTPUT_LIMIT' ? 'transcripts.outputLimit' : `ai.center.reason.${code}`;
      const stage = ANALYSIS_STAGES[job.failure?.stage];
      const diagnostics = item => [item.level ? t('transcripts.summaryNode', {level: item.level, node: item.part}) : item.part,
        item.summaryKind === 'final' ? t('transcripts.stageFinalSummary') : '', item.code,
        item.validation?.code, item.validation?.path,
        item.validation?.actual != null && item.validation?.max != null
          ? t('transcripts.validationLimit', {path: item.validation.path || 'summary',
            actual: item.validation.actual, max: item.validation.max})
          : '', item.validation?.target != null ? t('transcripts.summaryLimits', item.validation) : '',
        item.httpStatus ? `HTTP ${item.httpStatus}` : '', item.finishReason].filter(Boolean).join(' · ');
      const title = [t(`transcripts.${job.mode}`), formatDateTime(job.createdAt, ctx.locale),
        t(`transcripts.job.${job.status}`)].join(' · ');
      const track = data.tracks.find(item => item.id === job.transcriptId);
      return el('section', {className: 'card'},
        el('details', {attrs: {'data-job': job.id, open: open.has(String(job.id))}},
          el('summary', {className: 'card-head speech-report-summary', text: title}),
          el('div', {className: 'card-body'},
            job.report ? el('div', {className: 'ai-body', text: reportText(job.report)}) : null,
            job.preview ? el('details', {},
              el('summary', {text: t('transcripts.partialKnowledge')}),
              ...Object.values(job.preview).flatMap(items => items.map(item =>
                el('div', {className: 'ai-body'}, el('strong', {text: item.title}),
                  el('p', {text: item.description}),
                  ...(item.keyPoints ?? []).map(point => el('p', {text: point})))))) : null,
            failed ? el('p', {text: [stage && t(stage, {n: job.failure?.part}), t(reason)].filter(Boolean).join(' · ')}) : null,
            !job.report ? el('p', {className: 'small tertiary',
              text: t('transcripts.savedParts', {n: job.completed, total: job.total})}) : null,
            job.usage ? el('p', {className: 'small tertiary', text: t('transcripts.analysisUsage',
              {requests: job.usage.requests, retries: job.usage.retries, merges: job.intermediates})}) : null,
            el('p', {className: 'small tertiary', text: usageDetails(ctx, job.usage)}),
            Object.entries(job.usage?.stages ?? {}).map(([phase, usage]) => el('p', {className: 'small tertiary',
              text: `${t(ANALYSIS_STAGES[phase], {n: ''})} · ${usageDetails(ctx, usage)}`})),
            failed ? el('p', {className: 'small tertiary', text: [job.id, diagnostics(job.failure ?? {})].join(' · ')}) : null,
            failed && job.failure?.recovery ? el('p', {className: 'small tertiary',
              text: t('transcripts.recoverySummary', {
                passes: job.failure.recovery.autoPasses ?? 0,
                repairs: job.failure.recovery.repairs ?? 0,
                compressions: job.failure.recovery.compressions ?? 0,
                autoResumes: job.recovery?.autoResumes ?? 0
              })}) : null,
            failed && job.failure?.recovery?.exhausted ? el('p', {className: 'small',
              text: t('transcripts.recoveryExhausted')}) : null,
            failed && job.recentRejection ? el('p', {className: 'small tertiary',
              text: t('transcripts.recentRejection', {diagnostic: diagnostics(job.recentRejection)})}) : null,
            job.mode === 'joint' && job.report ? el('p', {className: 'small tertiary',
              text: t(track?.mediaZeroUtcMs == null ? 'transcripts.alignment' : 'transcripts.verified')}) : null,
            job.status === 'running' ? button('transcripts.cancel', () =>
              act(() => api.post(`${path}/cancel`, {jobId: job.id}))) : null,
            failed ? button(job.completed ? 'transcripts.retry' : 'common.retry', () => resume(job)) : null)));
    }));
  }

  function resume(job) {
    return act(async () => {
      if (await confirmSpeech(ctx, true, false) && !stopped) {
        await api.post(`${path}/analyze`, {jobId: job.id});
      }
    });
  }

  function reportText(value) {
    try {
      const report = JSON.parse(value);
      if (['speech-v1', 'speech-v2'].includes(report.format)) return report.fusion?.summary ?? report.summary;
    } catch {
      // Earlier reports are plain text.
    }
    return value;
  }

  async function continuePreparation() {
    if (!afterTransfer || stopped) return;
    const transfer = data.transfer.job;
    const speech = data.speech.job;
    const input = afterTransfer;
    if (data.tracks.length) {
      afterTransfer = null;
      const track = data.tracks[0];
      await api.post(`${path}/analyze`, {...input, transcriptId: track.id});
      data = await api.get(path);
      return;
    }
    if (!transfer || transfer.status === 'running' || speech?.status === 'running') return;
    if (transfer.status !== 'complete' || !data.transfer.audioReady || input.recognizing) {
      afterTransfer = null;
      failure = COMPONENT_ERRORS[transfer.diagnostic?.code]
        ?? (ARCHIVE_STATES.has(transfer.status) ? `transcripts.state.${transfer.status}`
          : transfer.status === 'missing' ? 'transcripts.job.missing' : 'transcripts.prepareFailed');
      return;
    }
    const engine = data.speech.engines.find(id => id.startsWith('whisper.cpp-'));
    if (!engine) {
      afterTransfer = null;
      failure = 'transcripts.noEngine';
      return;
    }
    input.recognizing = true;
    phase = 'transcripts.recognizing';
    render();
    const response = await fetch(`${path}/audio?language=${encodeURIComponent(transfer.language)}`);
    if (!response.ok) throw new Error('Unable to read audio');
    const wave = await prepareSpeechWave(await response.blob());
    if (stopped) return;
    const query = new URLSearchParams({engine, language: 'auto'});
    await api.postBinary(`${path}/speech?${query}`, wave);
    data = await api.get(path);
  }

  async function refresh() {
    data = await api.get(path);
    if (stopped) return;
    await continuePreparation();
    if (stopped) return;
    if (data.currentReportId !== latestReport || data.speechSourceId !== latestSpeechSource) {
      latestReport = data.currentReportId;
      latestSpeechSource = data.speechSourceId;
      onChange(true);
    }
    renderReports();
  }

  async function act(action) {
    if (stopped || acting) return;
    clearTimeout(timer);
    acting = true;
    failure = '';
    render();
    try {
      await action();
      if (!stopped) await refresh();
    } catch (error) {
      afterTransfer = null;
      failure = error?.code === 'TRANSCRIPT_RATE_LIMITED' ? 'transcripts.state.rateLimited'
        : ANALYSIS_ERRORS[error?.code] ?? 'transcripts.prepareFailed';
    } finally {
      acting = false;
      phase = '';
      if (!stopped) {
        render();
        if (running()) timer = setTimeout(() => act(async () => {}), 1500);
      }
    }
  }

  void act(async () => {});
  return {
    node, reports, running,
    refresh: () => act(async () => {}),
    async start(input, {preauthorized = false} = {}) {
      await act(async () => {
        if (!data) await refresh();
        const track = data.tracks.find(item => item.id === input.transcriptId) ?? data.tracks[0];
        const rerun = input.rerun === true;
        if ((!preauthorized && !await confirmSpeech(ctx, Boolean(track), rerun))
            || stopped) return;
        if (track) {
          await api.post(`${path}/analyze`, {...input, transcriptId: track.id, rerun});
          return;
        }
        if (!data.transfer.enabled || !(data.capabilities?.archiveCaptions || data.capabilities?.archiveAudio)) {
          failure = 'transcripts.componentMissing';
          return;
        }
        if (!data.transfer.audioReady) {
          phase = 'transcripts.checking';
          render();
          const archive = await api.post(`${path}/check`);
          if (stopped) return;
          if (ARCHIVE_STATES.has(archive.state)) {
            failure = `transcripts.state.${archive.state}`;
            return;
          }
          await api.post(`${path}/transfer`, {
            kind: data.capabilities.archiveAudio && data.speech.engines.some(id => id.startsWith('whisper.cpp-'))
              ? 'auto' : 'autoCaptions', authorized: true
          });
        }
        afterTransfer = input;
      });
    },
    dispose() {
      stopped = true;
      clearTimeout(timer);
    }
  };
}
