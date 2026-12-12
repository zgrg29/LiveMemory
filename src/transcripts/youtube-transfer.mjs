import {createHash} from 'node:crypto';
import {existsSync, createReadStream, createWriteStream} from 'node:fs';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {mkdtemp, open, readFile, readdir, rename, rm, stat, writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {ARCHIVE_COMPONENT, componentError, prepareArchiveComponent} from './archive-component.mjs';
import {parseSubtitles} from './parse.mjs';
import {requireYouTubeSession, saveSubtitleCues, transcriptError} from './store.mjs';

const execute = promisify(execFile);
const LANGUAGE = /^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/;
const MAX_AUDIO = 64 * 1024 * 1024;
const ARGUMENTS = [
  '--ignore-config', '--no-plugin-dirs', '--no-js-runtimes', '--no-remote-components',
  '--no-playlist', '--socket-timeout', '15', '--retries', '0', '--fragment-retries', '0',
  '--extractor-retries', '0', '--no-progress', '--no-cache-dir', '--abort-on-unavailable-fragments',
  '--match-filter', 'live_status=was_live'
];

export function originalAudioLanguage(reported, formats) {
  const audio = formats.filter(format => format.vcodec === 'none' && format.acodec && format.acodec !== 'none');
  const languages = items => [...new Set(items.map(format => format.language).filter(code => LANGUAGE.test(code ?? '')))];
  const original = languages(audio.filter(format => /\boriginal\b/i.test(format.format_note ?? '')));
  if (original.length) return original.length === 1 ? original[0] : null;
  if (LANGUAGE.test(reported ?? '') && reported !== 'und') return reported;
  const available = languages(audio);
  if (available.length === 1) return available[0];
  return audio.length && available.length === 0 ? 'und' : null;
}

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
  return size;
}
export class ArchiveTransfers {
  constructor({db, cache, buildInfo}) {
    this.db = db;
    this.cache = cache;
    this.buildInfo = buildInfo;
    this.active = null;
    this.results = new Map();
    this.cooldown = 0;
    this.closed = false;
  }

  state(id) {
    return {
      enabled: process.platform === 'win32' && process.arch === 'x64',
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
    const automatic = kind === 'auto' || kind === 'autoCaptions';
    if (this.closed || this.active || status === 'live') throw transcriptError('TRANSCRIPT_BUSY', 409);
    if (Date.now() < this.cooldown) throw transcriptError('TRANSCRIPT_RATE_LIMITED', 429);
    if (authorized !== true || !['preferred', 'captions', 'audio', 'auto', 'autoCaptions'].includes(kind) || !this.state(id).enabled ||
        (!automatic && (typeof language !== 'string' || !LANGUAGE.test(language)))) {
      throw transcriptError('TRANSCRIPT_INVALID');
    }
    const controller = new AbortController();
    const result = {kind: automatic || kind === 'preferred' ? 'captions' : kind, language: automatic ? null : language, status: 'running'};
    if (this.results.size >= 64) this.results.delete(this.results.keys().next().value);
    this.results.set(id, result);
    const task = (async () => {
      if (automatic) return this.run(id, videoId, 'captions', null, controller.signal, result, kind === 'auto');
      if (kind !== 'preferred') return this.run(id, videoId, kind, language, controller.signal, result);
      const cached = this.db.prepare(`
        SELECT 1 FROM session_transcripts WHERE session_id = ? AND language = ?
          AND source IN ('youtubeManual','youtubeAutomatic')
      `).get(id, language);
      if (cached || await this.run(id, videoId, 'captions', language, controller.signal, result)) return true;
      controller.signal.throwIfAborted();
      result.kind = 'audio';
      return this.run(id, videoId, 'audio', language, controller.signal, result);
    })().then(found => {
      result.status = found ? 'complete' : 'missing';
    }).catch(error => {
      if (controller.signal.aborted) {
        result.status = 'cancelled';
        return;
      }
      if (error.componentCode) {
        result.status = 'componentFailed';
        result.diagnostic = {
          name: ARCHIVE_COMPONENT.name,
          version: ARCHIVE_COMPONENT.version,
          appVersion: this.buildInfo?.version ?? null,
          buildId: this.buildInfo?.buildId ?? null,
          stage: result.phase,
          code: error.componentCode,
          recoveryAttempted: result.recoveryAttempted === true,
          processCode: Number.isInteger(error.cause?.code) || /^[A-Z][A-Z0-9_]{1,30}$/.test(error.cause?.code ?? '')
            ? error.cause.code : null
        };
        return;
      }
      const diagnostics = String(error.stderr ?? '');
      if (error.status === 429 || /\b429\b|too many requests/i.test(diagnostics)) {
        result.status = 'rateLimited';
        this.cooldown = Date.now() + 15 * 60 * 1000;
      } else if ([401, 403].includes(error.status) || /\b403\b|sign in|members.only|private video|age.restricted/i.test(diagnostics)) {
        result.status = 'restricted';
      } else if ([404, 410].includes(error.status) || /\b404\b|video unavailable/i.test(diagnostics)) {
        result.status = 'unavailable';
      } else {
        result.status = controller.signal.aborted ? 'cancelled' : (['TimeoutError', 'TypeError'].includes(error.name) || error.killed ? 'temporary' : 'failed');
      }
    }).finally(() => {
      delete result.phase;
      this.active = null;
    });
    this.active = {id, controller, task};
  }

  async run(id, videoId, kind, language, signal, result, allowAudio = false) {
    result.phase = 'prepare';
    const work = await mkdtemp(join(this.cache, 'youtube-transfer-'))
      .catch(error => { throw componentError('ARCHIVE_COMPONENT_STORAGE', error); });
    try {
      const exe = join(work, 'yt-dlp.exe');
      const binary = await prepareArchiveComponent(this.cache, {signal, onRecovery: () => {
        result.phase = 'download';
        result.recoveryAttempted = true;
      }});
      result.phase = 'prepare';
      await writeFile(exe, binary, {flag: 'wx'})
        .catch(error => { throw componentError('ARCHIVE_COMPONENT_STORAGE', error); });
      signal.throwIfAborted();
      const systemRoot = process.env.SystemRoot;
      const options = {
        cwd: work, signal, windowsHide: true, maxBuffer: 1024 * 1024,
        env: {SystemRoot: systemRoot, PATH: join(systemRoot, 'System32'), TEMP: work, TMP: work}
      };
      result.phase = 'start';
      const probe = await execute(exe, ['--ignore-config', '--no-plugin-dirs', '--version'], {...options, timeout: 30000})
        .catch(error => { throw componentError('ARCHIVE_COMPONENT_START', error); });
      if (probe.stdout.trim() !== ARCHIVE_COMPONENT.version) throw componentError('ARCHIVE_COMPONENT_INTEGRITY');
      result.phase = 'transfer';
      const invoke = flags => execute(exe, [...ARGUMENTS, ...flags, '--', `https://www.youtube.com/watch?v=${videoId}`], {
        ...options, timeout: kind === 'audio' ? 240000 : 45000
      }).catch(error => {
        if (typeof error.code === 'string' && !error.killed || Number.isInteger(error.code) && (error.code >>> 0) >= 0xc0000000) {
          throw componentError('ARCHIVE_COMPONENT_START', error);
        }
        throw error;
      });
      const metadata = async flags => {
        const {stdout} = await invoke(flags);
        const text = stdout.trim();
        if (text === 'NA' || !text) return null;
        return JSON.parse(text);
      };
      const automatic = language === null;
      if (automatic) {
        const {stdout} = await invoke(['--skip-download', '--print', '%(language)j',
          '--print', '%(formats.:.{language,format_note,acodec,vcodec})j']);
        const [rawLanguage, rawFormats] = stdout.trim().split(/\r?\n/);
        const reported = rawLanguage && rawLanguage !== 'NA' ? JSON.parse(rawLanguage) : null;
        const formats = rawFormats && rawFormats !== 'NA' ? JSON.parse(rawFormats) : [];
        language = originalAudioLanguage(reported, formats);
        if (!language) return false;
        result.language = language;
      }
      if (kind === 'audio') {
        const previous = this.audioFile(id, language);
        if (existsSync(previous)) return true;
        await invoke([
          '-f', `bestaudio[ext=m4a][protocol=https][language=${language}${language === 'und' ? '?' : ''}][filesize<=64M]`,
          '--max-filesize', '64M', '--downloader', 'native', '--fixup', 'never',
          '-o', 'audio.%(ext)s'
        ]);
        const file = join(work, 'audio.m4a');
        const size = existsSync(file) ? (await stat(file)).size : 0;
        if (size < 12 || size > MAX_AUDIO) return false;
        const handle = await open(file, 'r');
        try {
          const header = Buffer.alloc(12);
          await handle.read(header, 0, header.length, 0);
          if (header.toString('ascii', 4, 8) !== 'ftyp') throw new Error('Invalid audio container');
        } finally {
          await handle.close();
        }
        signal.throwIfAborted();
        await rename(file, previous);
        return true;
      }

      for (const {flag, key, source} of [
        {flag: '--write-subs', key: language, source: 'youtubeManual'},
        {flag: '--write-auto-subs', key: `${language}-orig`, source: 'youtubeAutomatic'}
      ]) {
        const tracks = await metadata([
          '--skip-download', flag, '--sub-langs', `^${key}$`, '--sub-format', 'vtt',
          '--print', '%(requested_subtitles)j'
        ]);
        const track = tracks?.[key];
        if (track?.ext !== 'vtt') continue;
        const url = new URL(track.url);
        if (!isHttps(url) || url.hostname !== 'www.youtube.com' || url.pathname !== '/api/timedtext' ||
            url.searchParams.get('v') !== videoId || url.searchParams.has('tlang') ||
            url.searchParams.get('lang') !== language) throw new Error('Unexpected caption URL');
        const file = join(work, `${source}.vtt`);
        if (!await transfer(url, file, 4 * 1024 * 1024, signal, 20000)) continue;
        const text = await readFile(file, 'utf8');
        let cues;
        try {
          cues = parseSubtitles(text);
        } catch {
          continue;
        }
        signal.throwIfAborted();
        saveSubtitleCues(this.db, id, {cues, language, source});
        return true;
      }
      if (!automatic || !allowAudio) return false;
      signal.throwIfAborted();
      result.kind = 'audio';
      return await this.run(id, videoId, 'audio', language, signal, result);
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
