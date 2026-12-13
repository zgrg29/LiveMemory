import {VIDEO_ID_PATTERN} from '../platforms/youtube/link.mjs';
import {ArchiveChecks} from './archive.mjs';
import {ArchiveTransfers} from './youtube-transfer.mjs';

function describe(session) {
  const archiveId = session.platform_room_id;
  if (session.platform !== 'youtube' || !VIDEO_ID_PATTERN.test(archiveId ?? '')) return null;
  // For YouTube alone, the room ID identifies this individual broadcast/archived video.
  return {archiveId, broadcastId: archiveId, archiveCaptions: true, archiveAudio: true};
}

export function youtubeMediaAdapter({db, cache, buildInfo, now}) {
  const checks = new ArchiveChecks({now});
  const transfers = new ArchiveTransfers({db, cache, buildInfo});
  return {
    platform: 'youtube',
    describe,
    check: source => checks.check(source.archiveId),
    start: (source, options, session) => transfers.start(source.sessionId, source.archiveId, session.status, options),
    state: source => transfers.state(source.sessionId),
    cancel: source => transfers.cancel(source.sessionId),
    async openAudio(source, language) {
      return {...await transfers.openAudio(source.sessionId, language), contentType: 'audio/mp4'};
    },
    isBusy: sessionId => transfers.active?.id === sessionId,
    removeAudio: sessionId => transfers.removeAudio(sessionId),
    shutdown: () => transfers.shutdown(),
    playbackUrl(source, trackSource, mediaMs) {
      if (trackSource !== 'youtubeManual' && trackSource !== 'youtubeAutomatic') return null;
      return `https://www.youtube.com/watch?v=${source.archiveId}&t=${Math.floor(mediaMs / 1000)}s`;
    }
  };
}
