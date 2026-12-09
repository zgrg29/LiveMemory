import {createHash} from 'node:crypto';
import {existsSync, createReadStream, createWriteStream} from 'node:fs';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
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
  '--no-playlist', '--compat-options', 'prefer-legacy-http-handler', '--socket-timeout', '15', '--retries', '0', '--fragment-retries', '0',
  '--extractor-retries', '0', '--no-progress', '--no-cache-dir', '--abort-on-unavailable-fragments'
];

function isHttps(url) {
  return url.protocol === 'https:' && !url.username && !url.password && !url.port;
}

async function transfer(url, destination, maximum, signal, timeout) {
  const response = await fetch(url, {credentials: 'omit', redirect: 'manual',
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)])});
  const length = Number(response.headers.get('content-length'));
  if (response.status !== 200 || length > maximum || !response.body) {
    await response.body?.cancel();
    const error = new Error('Media transfer failed');
    error.status = response.status;
    throw error;
  }
  let size = 0;
  const cap = new Transform({
    transform(chunk, _encoding, finish) {
      size += chunk.length;
      if (size > maximum) finish(new Error('Media size limit exceeded'));
      else finish(null, chunk);
    }
  });
  await pipeline(response.body, cap, createWriteStream(destination, {flags: 'wx'}), {signal});
  if (!size) throw new Error('Empty media response');
}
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
    if (authorized !== true || !['preferred', 'captions', 'audio'].includes(kind) || !this.state(id).enabled ||
        typeof language !== 'string' || !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/.test(language)) {
      throw transcriptError('TRANSCRIPT_INVALID');
    }
    const controller = new AbortController();
    const result = {kind: kind === 'preferred' ? 'captions' : kind, language, status: 'running'};
    if (this.results.size >= 64) this.results.delete(this.results.keys().next().value);
    this.results.set(id, result);
    const task = (async () => {
      if (kind !== 'preferred') return this.run(id, videoId, kind, language, controller.signal);
      const cached = this.db.prepare(`
        SELECT 1 FROM session_transcripts WHERE session_id = ? AND language = ?
          AND source IN ('youtubeManual','youtubeAutomatic')
      `).get(id, language);
      if (cached || await this.run(id, videoId, 'captions', language, controller.signal)) return true;
      controller.signal.throwIfAborted();
      result.kind = 'audio';
      return this.run(id, videoId, 'audio', language, controller.signal);
    })().then(found => {
      result.status = found ? 'complete' : 'missing';
    }).catch(error => {
      const diagnostics = String(error.stderr ?? '');
      if (error.status === 429 || /\b429\b|too many requests/i.test(diagnostics)) {
        result.status = 'rateLimited';
        this.cooldown = Date.now() + 15 * 60 * 1000;
      } else if ([401, 403].includes(error.status) || /\b403\b|sign in|members.only|private video|age.restricted/i.test(diagnostics)) {
        result.status = 'restricted';
      } else if ([404, 410].includes(error.status) || /\b404\b|video unavailable/i.test(diagnostics)) {
        result.status = 'unavailable';
      } else {
        result.status = controller.signal.aborted ? 'cancelled' : (error.name === 'TimeoutError' || error.killed ? 'temporary' : 'failed');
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
      const metadata = async flags => {
        const {stdout} = await invoke(flags);
        const text = stdout.trim();
        if (text === 'NA' || !text) return null;
        return JSON.parse(text);
      };
      if (kind === 'audio') {
        const previous = this.audioFile(id, language);
        if (existsSync(previous)) return true;
        const format = await metadata([
          '-f', `bestaudio[ext=m4a][protocol=https][language=${language}][filesize<=64M]`,
          '--skip-download', '--print', '%(.{url,vcodec,acodec,ext,filesize,language})j'
        ]);
        if (!format || format.vcodec !== 'none' || !format.acodec || format.ext !== 'm4a' ||
            format.language !== language || Number(format.filesize) > MAX_AUDIO) return false;
        const url = new URL(format.url);
        if (!isHttps(url) || !url.hostname.endsWith('.googlevideo.com') || url.pathname !== '/videoplayback') {
          throw new Error('Unexpected audio origin');
        }
        const file = join(work, 'audio.m4a');
        await transfer(url, file, MAX_AUDIO, signal, 120000);
        signal.throwIfAborted();
        await rename(file, previous);
        return true;
      }

      let tracks = await metadata([
        '--skip-download', '--write-subs', '--sub-langs', `^${language}$`, '--sub-format', 'vtt',
        '--print', '%(requested_subtitles)j'
      ]);
      let track = tracks?.[language];
      let source = 'youtubeManual';
      if (!track) {
        source = 'youtubeAutomatic';
        const original = `${language}-orig`;
        tracks = await metadata([
          '--skip-download', '--write-auto-subs', '--sub-langs', `^${original}$`, '--sub-format', 'vtt',
          '--print', '%(requested_subtitles)j'
        ]);
        track = tracks?.[original];
      }
      if (!track || track.ext !== 'vtt') return false;
      const url = new URL(track.url);
      if (!isHttps(url) || url.hostname !== 'www.youtube.com' || url.pathname !== '/api/timedtext' ||
          url.searchParams.get('v') !== videoId || url.searchParams.has('tlang') ||
          url.searchParams.get('lang') !== language) throw new Error('Unexpected caption URL');
      const path = join(work, 'subtitle.vtt');
      await transfer(url, path, 4 * 1024 * 1024, signal, 20000);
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
