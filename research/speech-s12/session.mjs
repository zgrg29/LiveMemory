import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {VIDEO_ID_PATTERN} from '../../src/platforms/youtube/link.mjs';

export function inventory(path) {
  const db = new DatabaseSync(path, {readOnly: true});
  try {
    if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('Invalid snapshot');
    const sessions = db.prepare(`
      SELECT id, platform_room_id, started_at, platform_started_at, ended_at, status, ai_status
      FROM sessions WHERE platform = 'youtube' AND simulated = 0 ORDER BY started_at DESC
    `).all();
    const chat = db.prepare(`
      SELECT count(*) AS total, count(nullif(trim(content), '')) AS text,
        sum(occurred_at = received_at) AS sameClock, min(occurred_at) AS firstAt,
        max(occurred_at) AS lastAt, min(received_at - occurred_at) AS minLagMs,
        max(received_at - occurred_at) AS maxLagMs
      FROM events WHERE session_id = ? AND event_type = 'chat'
    `);
    return sessions.map(({id, ...session}) => {
      const videoId = session.platform_room_id;
      return {
        sample: createHash('sha256').update(id).digest('hex').slice(0, 12),
        videoId: VIDEO_ID_PATTERN.test(videoId ?? '') ? videoId : null,
        startedAt: session.started_at,
        platformStartedAt: session.platform_started_at,
        endedAt: session.ended_at,
        status: session.status,
        aiStatus: session.ai_status,
        chat: chat.get(id)
      };
    });
  } finally {
    db.close();
  }
}

// The offset and its uncertainty come from independently verified anchors.
export function projectMediaCue(cue, anchor) {
  if (![cue.startMs, cue.endMs].every(Number.isSafeInteger) ||
      cue.startMs < 0 || cue.endMs <= cue.startMs) throw new Error('Invalid cue');
  if (anchor?.continuous !== true || !Number.isSafeInteger(anchor.mediaZeroUtcMs) ||
      !Number.isSafeInteger(anchor.uncertaintyMs) || anchor.uncertaintyMs < 0) {
    return {confidence: 'unmapped'};
  }
  return {
    confidence: 'bounded',
    earliestUtcMs: anchor.mediaZeroUtcMs + cue.startMs - anchor.uncertaintyMs,
    latestUtcMs: anchor.mediaZeroUtcMs + cue.endMs + anchor.uncertaintyMs
  };
}
