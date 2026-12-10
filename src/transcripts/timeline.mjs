import {VIDEO_ID_PATTERN} from '../platforms/youtube/link.mjs';

export function reportTimeline(db, sessionId, transcriptId) {
  return db.prepare(`
    SELECT s.platform_room_id AS videoId, t.source AS trackSource,
      a.media_zero_utc_ms AS zero, a.uncertainty_ms AS uncertainty, a.source
    FROM session_transcripts t JOIN sessions s ON s.id = t.session_id
    LEFT JOIN transcript_alignment a ON a.transcript_id = t.id
    WHERE t.id = ? AND t.session_id = ?
  `).get(transcriptId, sessionId);
}

export function projectReportTimeline(report, timeline, mediaEnd) {
  const anchored = timeline?.source === 'userVerified' && Number.isSafeInteger(timeline.zero);
  const videoId = ['youtubeManual', 'youtubeAutomatic'].includes(timeline?.trackSource) &&
    VIDEO_ID_PATTERN.test(timeline.videoId) ? timeline.videoId : null;
  for (const section of ['topics', 'sentiment', 'disputes', 'highlights']) {
    for (const item of report[section] ?? []) {
      item.timeline = true;
      const captions = [];
      const chatMedia = [];
      for (const ref of item.refs ?? []) {
        ref.timeline = true;
        if (Number.isFinite(ref.mediaMs)) {
          ref.videoId = videoId;
          if (anchored) ref.estimatedUtcMs = timeline.zero + ref.mediaMs;
          captions.push(ref.mediaMs);
        } else if (anchored && Number.isFinite(ref.occurredAt) && Number.isFinite(ref.receivedAt) &&
            ref.occurredAt !== ref.receivedAt) {
          const estimate = ref.occurredAt - timeline.zero;
          if (estimate >= 0 && estimate <= mediaEnd) {
            ref.estimatedMediaMs = estimate;
            chatMedia.push(estimate);
          }
        }
        if (ref.estimatedUtcMs != null || ref.estimatedMediaMs != null) ref.uncertaintyMs = timeline.uncertainty;
      }
      if (captions.length) {
        item.videoId = videoId;
        if (anchored) {
          item.estimatedUtcStartMs = timeline.zero + item.mediaStartMs;
          item.estimatedUtcEndMs = timeline.zero + item.mediaEndMs;
        }
      } else if (chatMedia.length && chatMedia.length === item.refs.length) {
        item.estimatedMediaStartMs = Math.min(...chatMedia);
        item.estimatedMediaEndMs = Math.max(...chatMedia);
      }
      if (item.estimatedUtcStartMs != null || item.estimatedMediaStartMs != null) {
        item.uncertaintyMs = timeline.uncertainty;
      }
    }
  }
}
