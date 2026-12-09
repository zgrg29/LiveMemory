import {createHash} from 'node:crypto';
import {VIDEO_ID_PATTERN} from '../platforms/youtube/link.mjs';
import {AppError} from '../shared/errors.mjs';
import {parseSubtitles} from './parse.mjs';

export function transcriptError(code, status = 400) {
  return new AppError(code, {httpStatus: status, messageKey: 'transcripts.error'});
}

export function requireYouTubeSession(db, id) {
  const row = db.prepare(`
    SELECT id, platform_room_id AS videoId, status, platform_started_at AS platformStartedAt
    FROM sessions WHERE id = ? AND simulated = 0 AND platform = 'youtube'
  `).get(id);
  if (!row || !VIDEO_ID_PATTERN.test(row.videoId ?? '')) throw transcriptError('TRANSCRIPT_SESSION', 404);
  return row;
}

export function saveLocalSubtitles(db, id, {text, language}, now = Date.now()) {
  requireYouTubeSession(db, id);
  let cues;
  let locale;
  try {
    cues = parseSubtitles(text);
    locale = language ? Intl.getCanonicalLocales(language)[0] : 'und';
    if (typeof locale !== 'string' || locale.length > 35) throw new Error('Invalid language');
  } catch {
    throw transcriptError('TRANSCRIPT_INVALID');
  }
  return saveSubtitleCues(db, id, {cues, language: locale, source: 'local'}, now);
}

export function saveSubtitleCues(db, id, {cues, language, source}, now = Date.now()) {
  requireYouTubeSession(db, id);
  const json = JSON.stringify(cues);
  const hash = createHash('sha256').update(json).digest('hex');
  db.prepare(`
    INSERT INTO session_transcripts (session_id, language, source, content_hash, cue_count, cues_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (session_id, source, language, content_hash) DO NOTHING
  `).run(id, language, source, hash, cues.length, json, now);
  return listTranscripts(db, id);
}

export function listTranscripts(db, id) {
  requireYouTubeSession(db, id);
  return db.prepare(`
    SELECT t.id, t.source, t.language, t.cue_count AS cueCount, t.created_at AS createdAt,
      a.media_zero_utc_ms AS mediaZeroUtcMs, a.uncertainty_ms AS uncertaintyMs
    FROM session_transcripts t LEFT JOIN transcript_alignment a ON a.transcript_id = t.id
    WHERE t.session_id = ? ORDER BY t.id DESC
  `).all(id);
}

export function updateAlignment(db, id, {trackId, zero, uncertainty, continuous}, now = Date.now()) {
  requireYouTubeSession(db, id);
  if (!Number.isSafeInteger(trackId)) throw transcriptError('TRANSCRIPT_INVALID');
  const track = db.prepare('SELECT id FROM session_transcripts WHERE session_id = ? AND id = ?').get(id, trackId);
  if (!track) throw transcriptError('TRANSCRIPT_MISSING', 404);
  if (zero === null) {
    db.prepare('DELETE FROM transcript_alignment WHERE transcript_id = ?').run(track.id);
    return;
  }
  const utc = typeof zero === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(zero) ? Date.parse(zero) : NaN;
  if (!Number.isSafeInteger(utc) || !Number.isInteger(uncertainty) || uncertainty < 100 ||
      uncertainty > 60000 || continuous !== true) throw transcriptError('TRANSCRIPT_INVALID');
  db.prepare(`
    INSERT INTO transcript_alignment (transcript_id, media_zero_utc_ms, uncertainty_ms, source, checked_at)
    VALUES (?, ?, ?, 'userVerified', ?) ON CONFLICT (transcript_id) DO UPDATE SET
      media_zero_utc_ms = excluded.media_zero_utc_ms,
      uncertainty_ms = excluded.uncertainty_ms,
      checked_at = excluded.checked_at
  `).run(track.id, utc, uncertainty, now);
}
