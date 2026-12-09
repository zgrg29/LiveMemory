import {readFileSync} from 'node:fs';

export function inspectWatchPage(html, videoId) {
  const marker = /\bytInitialPlayerResponse\s*=\s*(?=\{)/.exec(html);
  if (!marker) return {state: 'unknown_response'};
  const data = html.slice(marker.index + marker[0].length);
  // A script can append JavaScript after the JSON. Only read the first object.
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let i = 0; i < data.length; i++) {
    const char = data[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      try {
        return inspectPlayer(JSON.parse(data.slice(0, i + 1)), videoId);
      } catch {
        return {state: 'unknown_response'};
      }
    }
  }
  return {state: 'unknown_response'};
}

export function inspectPlayer(player, videoId) {
  const status = player.playabilityStatus?.status;
  if (status !== 'OK') {
    return {state: status === 'LIVE_STREAM_OFFLINE' ? 'live_offline_unconfirmed' : 'playability_unconfirmed',
      status: status ?? null};
  }
  if (player.videoDetails?.videoId !== videoId) return {state: 'id_mismatch'};
  const details = player.videoDetails;
  const live = player.microformat?.playerMicroformatRenderer?.liveBroadcastDetails;
  if (live?.isLiveNow || details.isLive) return {state: 'live'};
  if (!live?.endTimestamp) return {state: 'archive_unconfirmed'};
  const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  return {
    state: 'archive_reported',
    broadcastStart: live.startTimestamp ?? null,
    broadcastEnd: live.endTimestamp,
    durationSeconds: Number(details.lengthSeconds) || null,
    captionTracks: tracks.map(track => ({language: track.languageCode ?? null,
      type: track.kind === 'asr' ? 'automatic' : 'non_asr_unverified'})),
    audioOnlyFormats: (player.streamingData?.adaptiveFormats ?? [])
      .filter(format => format.mimeType?.startsWith('audio/')).length
  };
}

if (process.argv[2] === '--stdin') {
  console.log(JSON.stringify(inspectWatchPage(readFileSync(0, 'utf8'), process.argv[3])));
}
