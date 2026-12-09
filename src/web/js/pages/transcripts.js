import {api} from '../api.js';
import {prepareSpeechWave} from './speech-wave.js';
import {el, formatDateTime} from '../ui.js';

export function buildTranscriptCard(ctx, session) {
  const {t} = ctx;
  const path = `/api/sessions/${encodeURIComponent(session.id)}/transcripts`;
  const state = el('p', {className: 'card-hint', attrs: {role: 'status'}});
  const feedback = el('p', {className: 'card-hint', attrs: {role: 'status'}});
  const jobs = el('div');
  const track = el('select', {attrs: {'aria-label': t('transcripts.track')}});
  const file = el('input', {attrs: {type: 'file', accept: '.srt,.vtt', 'aria-label': t('transcripts.import')}});
  const language = el('input', {attrs: {
    type: 'text', placeholder: 'ja', maxlength: '35', 'aria-label': t('transcripts.language')
  }});
  const engine = el('select', {attrs: {'aria-label': t('transcripts.engine')}});
  const media = el('input', {attrs: {type: 'file', accept: 'audio/*,video/*', 'aria-label': t('transcripts.audio')}});
  const speechState = el('p', {className: 'card-hint', attrs: {role: 'status'}});
  const transferState = el('p', {className: 'card-hint', attrs: {role: 'status'}});
  const permission = el('input', {attrs: {type: 'checkbox'}});
  const alignment = el('p', {className: 'card-hint'});
  let tracks = [];
  function showAlignment() {
    const row = tracks.find(item => String(item.id) === track.value);
    alignment.textContent = row?.mediaZeroUtcMs == null ? t('transcripts.alignment')
      : `${t('transcripts.verified')} · ${new Date(row.mediaZeroUtcMs).toISOString()} ±${row.uncertaintyMs} ms`;
  }
  track.addEventListener('change', showAlignment);
  let downloadedLanguage = null;
  let acting = false;
  let timer;
  const button = (label, action) => el('button', {
    className: 'btn btn-secondary btn-small', attrs: {type: 'button'}, text: label,
    onClick: async () => {
      if (acting) return;
      acting = true;
      feedback.textContent = '';
      try {
        await action();
      } catch (error) {
        feedback.textContent = t(`transcripts.${error.code ?? 'error'}`, {}, t('transcripts.error'));
        if (feedback.textContent.startsWith('transcripts.')) feedback.textContent = t('transcripts.error');
      } finally {
        acting = false;
      }
    }
  });

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (card.isConnected) refresh().catch(() => { feedback.textContent = t('transcripts.error'); });
    }, 2000);
  }

  function showJob(job) {
    const title = [
      t(`transcripts.${job.mode}`), formatDateTime(job.createdAt, ctx.locale),
      t(`transcripts.job.${job.status}`),
      job.status === 'running' ? `${Math.min(job.completed, job.total)}/${job.total}` : null
    ].filter(Boolean).join(' · ');
    const action = job.status === 'running'
      ? button(t('transcripts.cancel'), async () => {
        await api.post(`${path}/cancel`, {jobId: job.id});
        await refresh();
      })
      : ['failed', 'cancelled'].includes(job.status)
        ? button(t('transcripts.retry'), async () => {
          await api.post(`${path}/analyze`, {jobId: job.id});
          await refresh();
        }) : null;
    return el('details', {}, el('summary', {text: title}),
      job.report ? el('p', {text: job.report, className: 'ai-body'}) : action);
  }

  async function refresh() {
    const result = await api.get(path);
    const selected = track.value;
    tracks = result.tracks;
    const options = result.tracks.map(row => el('option', {
      value: String(row.id), text: `${row.source === 'whisper' ? 'whisper.cpp' : t(`transcripts.${row.source}`)} · ${row.language} · ${row.cueCount} · ${formatDateTime(row.createdAt, ctx.locale)}`
    }));
    if (!options.length) options.push(el('option', {value: '', text: t('transcripts.noLocal')}));
    track.replaceChildren(...options);
    if (result.tracks.some(row => String(row.id) === selected)) track.value = selected;
    showAlignment();
    const openReports = new Set([...jobs.children].filter(node => node.open).map(node => node.dataset.job));
    jobs.replaceChildren(...result.jobs.map(job => {
      const node = showJob(job);
      node.dataset.job = job.id;
      node.open = openReports.has(job.id);
      return node;
    }));
    const engines = result.speech.engines;
    const selectedEngine = engine.value;
    engine.replaceChildren(...engines.map(id => el('option', {value: id, text: id === 'whisper.cpp-1.8.3-base-q5_1' ? 'whisper.cpp base Q5_1' : id})));
    if (engines.includes(selectedEngine)) engine.value = selectedEngine;
    speechControls.hidden = engines.length === 0;
    const speech = result.speech.job;
    speechState.textContent = speech
      ? [t(`transcripts.job.${speech.status}`), speech.total ? `${speech.completed}/${speech.total}` : ''].filter(Boolean).join(' · ')
      : engines.length ? '' : t('transcripts.noEngine');
    stopSpeech.hidden = speech?.status !== 'running';
    const transfer = result.transfer;
    transferControls.hidden = !transfer.enabled;
    transferMissing.hidden = transfer.enabled;
    const transferJob = transfer.job;
    const transferStatus = transferJob?.status;
    if (transferStatus) {
      const group = ['rateLimited', 'restricted', 'unavailable', 'temporary'].includes(transferStatus) ? 'state' : 'job';
      transferState.textContent = t(`transcripts.${group}.${transferStatus}`);
    }
    stopTransfer.hidden = transferStatus !== 'running';
    downloadedLanguage = transfer.audioReady ? transferJob.language : null;
    exportedAudio.hidden = !downloadedLanguage;
    recognizeDownloaded.hidden = !(downloadedLanguage && engines.length);
    if (speech?.status === 'running' || transferStatus === 'running' ||
        result.jobs.some(job => job.status === 'running')) schedule();
  }

  const analyze = mode => async () => {
    if (!track.value) throw new Error('Missing track');
    await api.post(`${path}/analyze`, {mode, transcriptId: Number(track.value)});
    await refresh();
  };

  const startTransfer = kind => async () => {
    if (!permission.checked) throw new Error('Permission required');
    await api.post(`${path}/transfer`, {kind, language: language.value.trim(), authorized: true});
    await refresh();
  };
  const stopTransfer = button(t('transcripts.cancel'), async () => {
    await api.post(`${path}/transfer/cancel`);
    await refresh();
  });
  stopTransfer.hidden = true;
  const audioPath = () => `${path}/audio?language=${encodeURIComponent(downloadedLanguage)}`;
  const exportedAudio = button(t('transcripts.exportAudio'), () => api.download(audioPath()));
  exportedAudio.hidden = true;
  const recognizeDownloaded = button(t('transcripts.recognizeDownloaded'), async () => {
    const response = await fetch(audioPath());
    if (!response.ok) throw new Error('Unable to read audio');
    const input = await prepareSpeechWave(await response.blob());
    const query = new URLSearchParams({engine: engine.value, language: downloadedLanguage.split('-')[0]});
    await api.postBinary(`${path}/speech?${query}`, input);
    await refresh();
  });
  recognizeDownloaded.hidden = true;
  const transferMissing = el('p', {className: 'card-hint', hidden: true, text: t('transcripts.noExtractor')});
  const transferControls = el('div', {hidden: true},
    el('label', {}, permission, t('transcripts.authorized')),
    el('div', {className: 'form-row'},
      button(t('transcripts.getCaptions'), startTransfer('preferred')),
      button(t('transcripts.getAudio'), startTransfer('audio')),
      stopTransfer, exportedAudio, recognizeDownloaded));

  const stopSpeech = button(t('transcripts.cancel'), async () => {
    await api.post(`${path}/speech/cancel`);
    await refresh();
  });
  stopSpeech.hidden = true;
  const speechControls = el('div', {className: 'form-row', hidden: true},
    engine, media, button(t('transcripts.recognize'), async () => {
      const input = await prepareSpeechWave(media.files[0]);
      const query = new URLSearchParams({engine: engine.value,
        language: language.value.trim().toLowerCase().split('-')[0] || 'auto'});
      await api.postBinary(`${path}/speech?${query}`, input);
      await refresh();
    }), stopSpeech);

  const zero = el('input', {attrs: {type: 'text', placeholder: '2026-12-09T10:00:00Z'}});
  const uncertainty = el('input', {attrs: {type: 'number', min: '100', max: '60000', step: '100', value: '1000'}});
  const continuous = el('input', {attrs: {type: 'checkbox'}});
  const alignmentForm = el('details', {},
    el('summary', {text: t('transcripts.alignTitle')}),
    el('div', {className: 'form-row'},
      el('label', {}, t('transcripts.zero'), zero),
      el('label', {}, t('transcripts.uncertainty'), uncertainty)),
    el('label', {}, continuous, t('transcripts.continuous')),
    el('div', {className: 'form-row'},
      button(t('ai.v13.providers.save'), async () => {
        await api.post(`${path}/alignment`, {trackId: Number(track.value), zero: zero.value.trim(),
          uncertainty: Number(uncertainty.value), continuous: continuous.checked});
        await refresh();
      }),
      button(t('transcripts.clearAlignment'), async () => {
        await api.post(`${path}/alignment`, {trackId: Number(track.value), zero: null});
        await refresh();
      })));

  const card = el('section', {className: 'card'},
    el('div', {className: 'card-head'}, el('h2', {className: 'card-title', text: t('transcripts.title')})),
    alignment,
    button(t('transcripts.check'), async () => {
      const result = await api.post(`${path}/check`);
      const labels = result.captions?.map(caption =>
        `${caption.language} · ${t(`transcripts.${caption.type}`)}`).join(', ');
      state.textContent = [t(`transcripts.state.${result.state}`), labels].filter(Boolean).join(' · ');
    }),
    state,
    el('div', {className: 'form-row'},
      el('label', {}, t('transcripts.language'), language),
      file,
      button(t('transcripts.import'), async () => {
        const selected = file.files[0];
        if (!selected || selected.size > 4 * 1024 * 1024) throw new Error('Invalid file');
        const text = new TextDecoder('utf-8', {fatal: true}).decode(await selected.arrayBuffer());
        await api.post(path, {text, language: language.value.trim() || 'und'});
        file.value = '';
        await refresh();
      })),
    transferControls,
    transferMissing,
    transferState,
    speechControls,
    speechState,
    track,
    alignmentForm,
    el('p', {className: 'card-hint', text: t('transcripts.provider')}),
    el('div', {className: 'form-row'},
      button(t('transcripts.subtitle'), analyze('subtitle')),
      button(t('transcripts.joint'), analyze('joint'))),
    feedback,
    jobs);
  refresh().catch(() => { feedback.textContent = t('transcripts.error'); });
  return card;
}
