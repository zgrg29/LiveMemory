import {setTimeout as sleep} from 'node:timers/promises';
import {parsePlayerResponse} from '../platforms/youtube/anonymous/parser.mjs';
import {transcriptError} from './store.mjs';

export function archiveMetadata(html, videoId) {
  const player = parsePlayerResponse(html);
  const status = player?.playabilityStatus?.status;
  if (status === 'LOGIN_REQUIRED' || status === 'AGE_CHECK_REQUIRED') return {state: 'restricted'};
  if (status === 'LIVE_STREAM_OFFLINE') return {state: 'processing'};
  if (status === 'UNPLAYABLE' || status === 'ERROR') return {state: 'unavailable'};
  if (status !== 'OK' || player.videoDetails?.videoId !== videoId) return {state: 'temporary'};
  const details = player.microformat?.playerMicroformatRenderer?.liveBroadcastDetails;
  if (details?.isLiveNow || player.videoDetails.isLive) return {state: 'live'};
  if (!details?.endTimestamp) return {state: 'processing'};
  const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  const captions = Array.isArray(tracks) ? tracks.slice(0, 100).map(track => {
    const language = String(track.languageCode ?? '');
    return {
      language: /^[a-z0-9-]{1,35}$/i.test(language) ? language : 'und',
      type: track.kind === 'asr' ? 'automatic' : 'unknown'
    };
  }) : [];
  return {
    state: captions.length ? 'tracks' : 'noTracks',
    captions,
    archiveStartCandidate: validDate(details.startTimestamp),
    archiveEndCandidate: validDate(details.endTimestamp)
  };
}

function validDate(value) {
  const ms = Date.parse(value ?? '');
  return Number.isFinite(ms) ? ms : null;
}

async function readWatchResponse(response) {
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) return Buffer.concat(chunks).toString('utf8');
      size += value.byteLength;
      if (size > 8 * 1024 * 1024) throw new Error('Watch response size');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export class ArchiveChecks {
  constructor({fetchImpl = fetch, now = Date.now} = {}) {
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.checks = new Map();
    this.cooldown = 0;
  }

  check(videoId) {
    const cached = this.checks.get(videoId);
    if (cached?.promise) return cached.promise;
    const now = this.now();
    if (now < this.cooldown) return {state: 'rateLimited'};
    if (cached && cached.expires > now) return cached.result;
    if ([...this.checks.values()].some(entry => entry.promise)) throw transcriptError('TRANSCRIPT_BUSY', 409);
    const promise = (async () => {
      const first = await this.fetch(videoId);
      if (first.state !== 'temporary') return first;
      await sleep(1500);
      return this.fetch(videoId);
    })().then(result => {
      if (this.checks.size > 128) this.checks.delete(this.checks.keys().next().value);
      this.checks.set(videoId, {result, expires: this.now() + 30000});
      return result;
    });
    this.checks.set(videoId, {promise});
    return promise;
  }

  async fetch(videoId) {
    try {
      const response = await this.fetchImpl(`https://www.youtube.com/watch?v=${videoId}`, {
        credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(12000)
      });
      if (response.ok) return archiveMetadata(await readWatchResponse(response), videoId);
      await response.body?.cancel();
      if (response.status === 429) {
        const header = response.headers.get('retry-after');
        const seconds = header && /^\d+$/.test(header) ? Number(header) : null;
        const delay = seconds === null ? Date.parse(header) - this.now() : seconds * 1000;
        this.cooldown = this.now() + Math.max(60000, delay || 0);
        return {state: 'rateLimited'};
      }
      if ([401, 403].includes(response.status)) return {state: 'restricted'};
      if ([404, 410].includes(response.status)) return {state: 'unavailable'};
      return {state: 'temporary'};
    } catch {
      return {state: 'temporary'};
    }
  }
}
