import {createHash} from 'node:crypto';
import {pcmFromWave, SAMPLES_PER_SECOND} from './whisper.mjs';
import {requireTranscriptSession, saveSubtitleCues, transcriptError} from './store.mjs';

export const MAX_WAVE_BYTES = 256 * 1024 * 1024;
const SEGMENT_BYTES = 120 * SAMPLES_PER_SECOND * 2;

export class SpeechJobs {
  constructor({db, cache, providers}) {
    this.db = db;
    this.cache = cache;
    this.providers = new Map(providers.map(provider => [provider.id, provider]));
    this.active = null;
    this.results = new Map();
    this.shuttingDown = false;
  }

  engines() {
    return [...this.providers.values()].filter(engine => engine.available()).map(engine => engine.id);
  }

  state(sessionId) {
    return {
      engines: this.engines(),
      job: this.results.get(sessionId) ?? null
    };
  }

  async submit(req, sessionId, {engine, language = 'auto'}) {
    requireTranscriptSession(this.db, sessionId);
    if (this.active || this.shuttingDown) throw transcriptError('TRANSCRIPT_BUSY', 409);
    const provider = this.providers.get(engine);
    if (!provider?.available() || !/^(auto|[a-z]{2,3})$/.test(language)) {
      throw transcriptError('TRANSCRIPT_INVALID');
    }
    if (req.headers['content-type'] !== 'application/octet-stream' ||
        !Number.isSafeInteger(Number(req.headers['content-length'])) ||
        Number(req.headers['content-length']) > MAX_WAVE_BYTES) {
      throw transcriptError('TRANSCRIPT_INPUT_LIMIT', 413);
    }
    const controller = new AbortController();
    const state = {status: 'uploading', completed: 0, total: 0};
    if (this.results.size >= 64) this.results.delete(this.results.keys().next().value);
    this.results.set(sessionId, state);
    const active = {sessionId, controller, req, task: null};
    this.active = active;
    try {
      const buffer = [];
      let size = 0;
      for await (const bytes of req) {
        controller.signal.throwIfAborted();
        size += bytes.length;
        if (size > MAX_WAVE_BYTES) throw transcriptError('TRANSCRIPT_INPUT_LIMIT', 413);
        buffer.push(bytes);
      }
      let pcm;
      try {
        pcm = pcmFromWave(Buffer.concat(buffer, size));
      } catch {
        throw transcriptError('TRANSCRIPT_INVALID');
      }
      if (this.shuttingDown) throw transcriptError('TRANSCRIPT_BUSY', 409);
      state.status = 'running';
      state.total = Math.ceil(pcm.length / SEGMENT_BYTES);
      active.req = null;
      active.task = this.run(provider, sessionId, pcm, language, state, controller.signal).catch(() => {
        state.status = controller.signal.aborted ? 'cancelled' : 'failed';
      }).finally(() => {
        this.active = null;
      });
    } catch (error) {
      this.active = null;
      state.status = controller.signal.aborted ? 'cancelled' : 'failed';
      throw error;
    }
  }

  async run(provider, sessionId, pcm, language, state, signal) {
    const digest = createHash('sha256').update(provider.id).update('\0').update(language).update('\0').update(pcm).digest('hex');
    const read = this.db.prepare('SELECT result FROM session_speech_parts WHERE session_id = ? AND input_hash = ? AND part = ?');
    const write = this.db.prepare('INSERT INTO session_speech_parts (session_id, input_hash, part, result) VALUES (?, ?, ?, ?)');
    let engine;
    const cues = [];
    let resolvedLanguage = language === 'auto' ? null : language;
    try {
      for (let index = 0; index < state.total; index++) {
        signal.throwIfAborted();
        const start = index * SEGMENT_BYTES;
        const cached = read.get(sessionId, digest, index);
        let result;
        if (cached) {
          result = JSON.parse(cached.result);
        } else {
          engine ??= await provider.open(this.cache);
          signal.throwIfAborted();
          result = await engine.recognize(pcm.subarray(start, start + SEGMENT_BYTES), language, signal);
          signal.throwIfAborted();
          write.run(sessionId, digest, index, JSON.stringify(result));
        }
        resolvedLanguage ??= result.language;
        const offset = index * 120000;
        for (const cue of result.cues) {
          cues.push({...cue, startMs: cue.startMs + offset, endMs: cue.endMs + offset});
        }
        state.completed++;
      }
      if (!cues.length) throw transcriptError('TRANSCRIPT_NO_SPEECH');
      saveSubtitleCues(this.db, sessionId, {cues, language: resolvedLanguage ?? 'und', source: provider.source ?? provider.id});
      state.status = 'complete';
    } finally {
      await engine?.close().catch(() => {});
    }
  }

  cancel(sessionId) {
    if (this.active?.sessionId !== sessionId) throw transcriptError('TRANSCRIPT_JOB', 404);
    this.active.controller.abort();
    this.active.req?.destroy();
  }

  async shutdown() {
    this.shuttingDown = true;
    if (!this.active) return;
    const active = this.active;
    this.cancel(active.sessionId);
    await active.task;
  }
}
