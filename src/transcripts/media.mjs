import {transcriptError, requireTranscriptSession} from './store.mjs';

/** Optional adapters describe a specific recording, independently of chat. */
export class SessionMedia {
  constructor(db, adapters) {
    this.db = db;
    this.adapters = new Map(adapters.map(adapter => [adapter.platform, adapter]));
  }

  resolve(session) {
    if (!session || session.simulated) return null;
    const adapter = this.adapters.get(session.platform);
    const source = adapter?.describe(session);
    if (!source) return null;
    return {adapter, source: {...source, sessionId: session.id, platform: session.platform,
      roomId: session.platform_room_id}, session};
  }

  require(id) {
    const media = this.resolve(requireTranscriptSession(this.db, id));
    if (!media) throw transcriptError('TRANSCRIPT_SESSION', 404);
    return media;
  }

  capabilities(session) {
    const media = this.resolve(session);
    if (!media || session.status === 'live') return null;
    return {speech: true, archiveCaptions: media.source.archiveCaptions === true,
      archiveAudio: media.source.archiveAudio === true};
  }

  async check(id) {
    const {adapter, source} = this.require(id);
    if (!adapter.check) throw transcriptError('TRANSCRIPT_INVALID');
    const result = await adapter.check(source);
    const current = this.require(id).source;
    if (current.archiveId !== source.archiveId || current.broadcastId !== source.broadcastId) {
      throw transcriptError('TRANSCRIPT_CHANGED', 409);
    }
    this.db.prepare(`
      INSERT INTO session_archive_observations (session_id, state, candidate_start, candidate_end, checked_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET state = excluded.state,
        candidate_start = coalesce(excluded.candidate_start, candidate_start),
        candidate_end = coalesce(excluded.candidate_end, candidate_end), checked_at = excluded.checked_at
    `).run(id, result.state, result.archiveStartCandidate ?? null, result.archiveEndCandidate ?? null, Date.now());
    return result;
  }

  async shutdown() {
    await Promise.all([...this.adapters.values()].map(adapter => adapter.shutdown?.()));
  }
}
