import {fold, highlights, bridge} from '../../shared/search-text.mjs';
import {HISTORY_PLATFORMS} from '../../shared/platforms.mjs';
import {retentionCutoff, MAX_RETENTION_DAYS} from '../../storage/retention.mjs';
import {AppError} from '../../shared/errors.mjs';

const TEXT = "event_type IN ('chat','super_chat','membership','gift','guard','super_sticker')";
const VISIBLE = `${TEXT} AND content_purged_at IS NULL AND received_at >= ? AND content IS NOT NULL AND content <> ''`;
const COLUMNS = 'id, occurred_at, event_type, is_paid, display_name, content';
const SESSION = `s.id, s.started_at AS startedAt, s.platform, s.room_title AS title,
  coalesce(s.broadcaster_name, b.display_name, s.broadcaster_id) AS host,
  b.display_name AS channel, s.broadcaster_id AS hostId, b.platform_uid AS platformUid, s.archived_at IS NOT NULL AS archived FROM sessions s LEFT JOIN broadcasters b ON b.id=s.broadcaster_id`;

export function cutoff(platform, now, youtubeDays) {
  if (platform === 'youtube') return retentionCutoff(now, youtubeDays);
  if (['twitch','douyin','tiktok','kick','kuaishou'].includes(platform)) return retentionCutoff(now, MAX_RETENTION_DAYS);
  return Number.MIN_SAFE_INTEGER;
}

export function invalid() {
  throw new AppError('BAD_REQUEST', {messageKey: 'errors.badRequest', httpStatus: 400});
}

export function options(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid();
  const {broadcaster = '', sessionId = '', source = 'all', term = '', platform = '', broadcasterId = '',
    from = null, to = null, includeArchived = false, limit = 30, anchor = null, direction = 'around'} = body;
  if (![broadcaster, sessionId, term, platform, broadcasterId].every(v => typeof v === 'string' && v.length <= 512) ||
      term.length > 120 || (platform && !HISTORY_PLATFORMS.includes(platform)) ||
      !['all','chat','paid','speech','subtitles'].includes(source) ||
      ![from,to].every(v => v === null || Number.isSafeInteger(v)) || (from != null && to != null && from > to) ||
      typeof includeArchived !== 'boolean' || !Number.isInteger(limit) || limit < 1 || limit > 50) invalid();
  const q = fold(term).trim();
  if (anchor !== null) {
    const {eventId, trackId, seq} = anchor ?? {};
    const positive = n => Number.isSafeInteger(n) && n > 0;
    if (!sessionId || !['around','before','after'].includes(direction) ||
        !(positive(eventId) && trackId == null && seq == null ||
          eventId == null && positive(trackId) && positive(seq))) invalid();
  } else if (!q && !sessionId) invalid();
  return {broadcaster: fold(broadcaster).trim(), sessionId, source, q, platform, broadcasterId, from, to, includeArchived, limit,
    anchor: anchor && {eventId: anchor.eventId, trackId: anchor.trackId, seq: anchor.seq}, direction};
}

function* sessions(db, o, state) {
  const filters = ['s.rowid <= ?'], args = [state.sessions];
  function add(clause, value) { filters.push(clause); args.push(value); }
  if (o.sessionId) add('s.id = ?', o.sessionId);
  else {
    filters.push("s.simulated = 0 AND s.status IN ('ended','interrupted')");
    if (!o.includeArchived) filters.push('s.archived_at IS NULL');
    if (o.platform) add('s.platform = ?', o.platform);
    if (o.broadcasterId) add('s.broadcaster_id = ?', o.broadcasterId);
    if (o.from != null) add('s.started_at >= ?', o.from);
    if (o.to != null) add('s.started_at <= ?', o.to);
  }
  let key = state.session;
  for (;;) {
    // Revisit the last session once to resume its message or cue cursor.
    const seek = key ? ` AND (s.started_at,s.id) ${key === state.session ? '<=' : '<'} (?,?)` : '';
    const rows = db.prepare(`SELECT ${SESSION} WHERE ${filters.join(' AND ')}${seek}
      ORDER BY s.started_at DESC,s.id DESC LIMIT 64`).all(...args, ...(key ?? []));
    for (const row of rows) {
      if (!o.broadcaster || [row.host, row.channel, row.hostId, row.platformUid].some(s => fold(s).includes(o.broadcaster))) yield row;
    }
    if (rows.length < 64) return;
    key = [rows.at(-1).startedAt, rows.at(-1).id];
  }
}

function coverage(db, id, since) {
  const row = db.prepare(`SELECT
    EXISTS(SELECT 1 FROM events WHERE session_id=? AND ${VISIBLE}) AS available,
    EXISTS(SELECT 1 FROM events WHERE session_id=? AND ${TEXT} AND content_purged_at IS NOT NULL) AS purged,
    EXISTS(SELECT 1 FROM session_transcripts WHERE session_id=?) AS tracks,
    EXISTS(SELECT 1 FROM session_speech_parts WHERE session_id=?) AS parts`).get(id, since, id, id, id);
  return {
    chat: row.available ? (row.purged ? 'partial' : 'available') : (row.purged ? 'purged' : 'absent'),
    voice: row.tracks ? 'saved' : row.parts ? 'pending' : 'noTrack'
  };
}

function eventLine(row, q) {
  return {eventId: row.id, time: row.occurred_at, viewer: row.display_name,
    type: row.event_type === 'chat' && !row.is_paid ? 'chat' : 'paid',
    text: row.content, ranges: highlights(row.content, q)};
}

function* messages(db, id, o, state, since, start) {
  const filter = o.source === 'paid' ? " AND (event_type <> 'chat' OR is_paid = 1)" : '';
  let key = start;
  for (;;) {
    // Materialise a bounded batch, releasing the WAL read snapshot before matching.
    const rows = db.prepare(`SELECT ${COLUMNS} FROM events WHERE session_id=? AND ${VISIBLE}
      AND id <= ?${filter} ${key ? 'AND (occurred_at,id) > (?,?)' : ''}
      ORDER BY occurred_at,id LIMIT 768`).all(id, since, state.events, ...(key ?? []));
    for (const row of rows) {
      if (!o.q || fold(row.content).includes(o.q)) {
        yield {line: eventLine(row, o.q), position: {message: [row.occurred_at, row.id]}};
      }
    }
    if (rows.length < 768) return;
    key = [rows.at(-1).occurred_at, rows.at(-1).id];
  }
}

function readTrack(db, id, trackId) {
  const row = db.prepare(`SELECT source, language, cue_count, cues_json FROM session_transcripts
    WHERE session_id=? AND id=?`).get(id, trackId);
  if (!row) return null;
  const cues = JSON.parse(row.cues_json);
  if (!Array.isArray(cues) || cues.length !== row.cue_count ||
      cues.some(c => !c || typeof c.text !== 'string' || !Number.isFinite(c.startMs) ||
        !Number.isFinite(c.endMs) || c.startMs < 0 || c.endMs < c.startMs)) return null;
  return {trackId, origin: row.source, language: row.language, cues};
}

function cueLine(track, index, q) {
  const {trackId, language, origin, cues} = track;
  const {startMs, endMs, text} = cues[index];
  return {trackId, seq: index + 1, origin, language, startMs, endMs, text,
    type: origin === 'whisper' ? 'speech' : 'subtitles', ranges: highlights(text, q)};
}

function* captions(db, id, o, state, start, result) {
  const filter = o.source === 'speech' ? " AND source='whisper'" : o.source === 'subtitles' ? " AND source<>'whisper'" : '';
  const next = db.prepare(`SELECT id FROM session_transcripts WHERE session_id=? AND id<=? ${filter} ORDER BY id DESC LIMIT 1`);
  let max = start?.[0] ?? state.tracks;
  while (max > 0) {
    const row = next.get(id, max);
    if (!row) return;
    max = row.id - 1;
    const track = readTrack(db, id, row.id);
    if (!track) { result.incomplete = true; continue; }
    const {cues} = track;
    for (let i = start?.[0] === row.id ? start[1] : 0; i < cues.length; i++) {
      const cross = bridge(cues[i], cues[i+1], o.q);
      if (!cross && o.q && !fold(cues[i].text).includes(o.q)) continue;
      const line = cueLine(track, i, o.q);
      if (cross) {
        line.ranges.push(cross[0]);
        line.continuation = cueLine(track, i + 1, '');
        line.continuation.ranges = [cross[1]];
      }
      yield {line, position: {track: [row.id, i + 1]}};
    }
  }
}

// Context is deliberately unfiltered. The original signal is marked separately
// from any nearby occurrences, and direction keys exclude their boundary.
function context(db, session, o, state, since) {
  const {eventId, trackId, seq} = o.anchor;
  const before = o.direction === 'after' ? 0 : o.direction === 'around' ? 6 : 30;
  const after = o.direction === 'before' ? 0 : o.direction === 'around' ? 12 : 30;
  const center = o.direction === 'around';
  let lines, earlier, later;
  if (eventId) {
    const sql = `SELECT ${COLUMNS} FROM events WHERE session_id=? AND ${VISIBLE} AND id <= ?`;
    const args = [session.id, since, state.events];
    const hit = db.prepare(sql + ' AND id=?').get(...args,eventId);
    if (!hit) return null;
    const rows = (prev, n) => db.prepare(sql + ` AND (occurred_at,id) ${prev ? '<' : '>'} (?,?)
      ORDER BY occurred_at ${prev ? 'DESC' : 'ASC'},id ${prev ? 'DESC' : 'ASC'} LIMIT ?`)
      .all(...args, hit.occurred_at, hit.id, n + 1);
    const left = rows(true,before), right = rows(false,after);
    earlier = left.length > before || o.direction === 'after';
    later = right.length > after || o.direction === 'before';
    lines = [...left.slice(0,before).reverse(), ...(center ? [hit] : []), ...right.slice(0,after)]
      .map(r => ({...eventLine(r, o.q), target: r.id === eventId}));
  } else {
    const track = readTrack(db, session.id, trackId);
    if (!track || seq > track.cues.length || trackId > state.tracks) return null;
    const start = Math.max(0, seq - 1 - before + (o.direction === 'after' ? 1 : 0));
    const end = Math.min(track.cues.length, seq + after - (o.direction === 'before' ? 1 : 0));
    earlier = start > 0;
    later = end < track.cues.length;
    lines = [];
    const cross = center && bridge(track.cues[seq-1], track.cues[seq], o.q);
    for (let i = start; i < end; i++) {
      const line = cueLine(track, i, o.q);
      line.target = center && (i === seq - 1 || Boolean(cross && i === seq));
      if (cross && line.target) line.ranges.push(cross[i - seq + 1]);
      lines.push(line);
    }
  }
  return {lines, earlier, later};
}

export function searchContent(db, o, cursor = null, {now = Date.now(), youtubeDays} = {}) {
  const state = cursor ?? db.prepare(`SELECT coalesce(max(rowid),0) AS sessions,
    (SELECT coalesce(max(id),0) FROM events) AS events,
    (SELECT coalesce(max(id),0) FROM session_transcripts) AS tracks FROM sessions`).get();
  const result = {groups: [], first: state, next: null, incomplete: false};
  let last, count = 0;
  for (const session of sessions(db, o, state)) {
    const since = cutoff(session.platform, now, youtubeDays);
    const group = {session, lines: []};
    if (o.sessionId) {
      result.session = session;
      if (!o.anchor || o.direction === 'around') result.coverage = coverage(db, session.id, since);
    }
    if (o.anchor) {
      const page = context(db, session, o, state, since);
      if (!page?.lines.length) return {missing: true, groups: []};
      result.groups.push({...group, ...page});
      return result;
    }
    const start = state.session?.[1] === session.id ? state.position : null;
    const sources = [];
    if (!start?.track && !['speech','subtitles'].includes(o.source)) {
      sources.push(messages(db, session.id, o, state, since, start?.message));
    }
    if (!['chat','paid'].includes(o.source)) sources.push(captions(db, session.id, o, state, start?.track, result));
    for (const source of sources) {
      for (const {line, position} of source) {
        if (count === o.limit) return {...result, next: last};
        if (!group.lines.length) result.groups.push(group);
        group.lines.push(line);
        count++;
        last = {...state, session: [session.startedAt, session.id], position};
      }
    }
  }
  if (o.sessionId && !result.session) return {missing: true, groups: []};
  return result;
}
