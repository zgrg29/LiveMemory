import {createHash} from 'node:crypto';
import {existsSync, createReadStream} from 'node:fs';
import {mkdtemp, readFile, readdir, rename, rm, stat, writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {isSea} from 'node:sea';
import {dirname, join} from 'node:path';
import {parseSubtitles} from './parse.mjs';
import {requireYouTubeSession, saveSubtitleCues, transcriptError} from './store.mjs';

const execute = promisify(execFile);
const EXTRACTOR_HASH = 'f5389d3698ecde4ef06f4e6b1ce0294fe9ac1396228c8990b8d3416d6d177a7d';
const MAX_AUDIO = 64 * 1024 * 1024;
const ARGUMENTS = [
  '--ignore-config', '--no-plugin-dirs', '--no-js-runtimes', '--no-remote-components',
  '--no-playlist', '--socket-timeout', '15', '--retries', '0', '--fragment-retries', '0',
  '--extractor-retries', '0', '--no-progress', '--no-cache-dir', '--abort-on-unavailable-fragments'
];

export class ArchiveTransfers {
  constructor({db, cache, binary = isSea() ? join(dirname(process.execPath), 'yt-dlp.exe') : null}) {
    this.db = db;
    this.cache = cache;
    this.binary = binary;
    this.active = null;
    this.results = new Map();
    this.cooldown = 0;
    this.closed = false;
  }

  state(id) {
    return {
      enabled: Boolean(this.binary && existsSync(this.binary)),
      job: this.results.get(id) ?? null,
      audioReady: this.results.get(id)?.kind === 'audio' && this.results.get(id)?.status === 'complete'
    };
  }

  audioFile(id, language) {
    return join(this.cache, `yt-audio-${this.cacheKey(id)}-${language}.m4a`);
  }

  cacheKey(id) {
    return createHash('sha256').update(id).digest('hex');
  }

  async removeAudio(id) {
    this.results.delete(id);
    const prefix = `yt-audio-${this.cacheKey(id)}-`;
    const files = await readdir(this.cache);
    for (const name of files) {
      if (name.startsWith(prefix) && /^[a-zA-Z0-9-]+\.m4a$/.test(name.slice(prefix.length))) {
        await rm(join(this.cache, name), {force: true});
      }
    }
  }

  start(id, {kind, language, authorized}) {
    const {videoId, status} = requireYouTubeSession(this.db, id);
    if (this.closed || this.active || status === 'live') throw transcriptError('TRANSCRIPT_BUSY', 409);
    if (Date.now() < this.cooldown) throw transcriptError('TRANSCRIPT_RATE_LIMITED', 429);
    if (authorized !== true || !['captions', 'audio'].includes(kind) || !this.state(id).enabled ||
        typeof language !== 'string' || !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/.test(language)) {
      throw transcriptError('TRANSCRIPT_INVALID');
    }
    const controller = new AbortController();
    const result = {kind, language, status: 'running'};
    if (this.results.size >= 64) this.results.delete(this.results.keys().next().value);
    this.results.set(id, result);
    const task = this.run(id, videoId, kind, language, controller.signal).then(found => {
      result.status = found ? 'complete' : 'missing';
    }).catch(error => {
      const diagnostics = String(error.stderr ?? '');
      if (/\b429\b|too many requests/i.test(diagnostics)) {
        result.status = 'rateLimited';
        this.cooldown = Date.now() + 15 * 60 * 1000;
      } else if (/\b403\b|sign in|members.only|private video|age.restricted/i.test(diagnostics)) {
        result.status = 'restricted';
      } else if (/\b404\b|video unavailable/i.test(diagnostics)) {
        result.status = 'unavailable';
      } else {
        result.status = controller.signal.aborted ? 'cancelled' : 'failed';
      }
    }).finally(() => { this.active = null; });
    this.active = {id, controller, task};
  }

  async run(id, videoId, kind, language, signal) {
    const work = await mkdtemp(join(this.cache, 'youtube-transfer-'));
    try {
      const binary = await readFile(this.binary);
      if (createHash('sha256').update(binary).digest('hex') !== EXTRACTOR_HASH) {
        throw new Error('Unexpected extractor digest');
      }
      const exe = join(work, 'yt-dlp.exe');
      await writeFile(exe, binary, {flag: 'wx'});
      signal.throwIfAborted();
      const invoke = flags => execute(exe, [...ARGUMENTS, ...flags, '--', `https://www.youtube.com/watch?v=${videoId}`], {
        cwd: work, signal, windowsHide: true, maxBuffer: 1024 * 1024,
        timeout: kind === 'audio' ? 240000 : 45000,
        env: {SystemRoot: process.env.SystemRoot, PATH: join(process.env.SystemRoot, 'System32'), TEMP: work, TMP: work}
      });
      if (kind === 'audio') {
        const previous = this.audioFile(id, language);
        if (existsSync(previous)) return true;
        await invoke([
          '-f', `bestaudio[ext=m4a][protocol=https][language=${language}]`,
          '--max-filesize', '64M', '-o', 'audio.%(ext)s'
        ]);
        const file = join(work, 'audio.m4a');
        const size = existsSync(file) ? (await stat(file)).size : 0;
        if (!size || size > MAX_AUDIO) return false;
        signal.throwIfAborted();
        await rename(file, previous);
        return true;
      }

      const findTrack = async () => (await readdir(work)).find(name => /^subtitle\.[a-zA-Z0-9-]+\.vtt$/.test(name));
      await invoke(['--skip-download', '--write-subs', '--sub-langs', `^${language}$`, '--sub-format', 'vtt', '-o', 'subtitle.%(ext)s']);
      let track = await findTrack();
      let source = 'youtubeManual';
      if (!track) {
        source = 'youtubeAutomatic';
        await invoke(['--skip-download', '--write-auto-subs', '--sub-langs', `^${language}-orig$`, '--sub-format', 'vtt', '-o', 'subtitle.%(ext)s']);
        track = await findTrack();
      }
      if (!track) return false;
      const path = join(work, track);
      if ((await stat(path)).size > 4 * 1024 * 1024) throw new Error('Subtitle exceeds limit');
      const cues = parseSubtitles(await readFile(path, 'utf8'));
      signal.throwIfAborted();
      saveSubtitleCues(this.db, id, {cues, language, source});
      return true;
    } finally {
      await rm(work, {recursive: true, force: true}).catch(() => {});
    }
  }

  async openAudio(id, language) {
    if (typeof language !== 'string' || !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/.test(language)) throw transcriptError('TRANSCRIPT_INVALID');
    requireYouTubeSession(this.db, id);
    const file = this.audioFile(id, language);
    if (!existsSync(file)) throw transcriptError('TRANSCRIPT_MISSING', 404);
    return {stream: createReadStream(file), length: (await stat(file)).size};
  }

  cancel(id) {
    if (this.active?.id !== id) throw transcriptError('TRANSCRIPT_JOB', 404);
    this.active.controller.abort();
  }

  async shutdown() {
    this.closed = true;
    if (!this.active) return;
    const active = this.active;
    this.cancel(active.id);
    await active.task;
  }
}
