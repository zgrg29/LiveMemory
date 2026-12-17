import {Worker} from 'node:worker_threads';
import {createHmac, randomBytes} from 'node:crypto';
import {AppError} from '../shared/errors.mjs';
import {options, cutoff, invalid} from '../analytics/search/content.mjs';

const stale = () => new AppError('SEARCH_EXPIRED', {httpStatus: 409, messageKey: 'content.expired'});

// No row cache or open read transaction between pages. Each runtime owns its
// cursor secret, so a restore or relocation cannot resume a previous scan.
export class ContentSearch {
  #generation = 0;
  #latest = new Map();
  #active;
  #closing = Promise.resolve();
  #key = randomBytes(32);

  constructor(file) {
    this.file = file;
  }

  cancel() {
    this.#generation++;
    if (this.#active) {
      this.#closing = this.#active.terminate();
      this.#active = null;
    }
    return this.#closing;
  }

  reset() {
    this.#key = randomBytes(32);
    return this.cancel();
  }

  async run(body, youtubeDays, signal) {
    const o = options(body);
    const sign = value => createHmac('sha256', this.#key).update(JSON.stringify([o,youtubeDays,value])).digest('base64url');
    const cursor = body.cursor;
    if (cursor != null && (o.anchor || !cursor.state || sign(cursor.state) !== cursor.signature)) throw stale();
    // Reject late deliveries before they can cancel a newer intent. Keep no
    // search terms, results or persistent browser identifiers.
    const {tabId, sequence} = body;
    if (tabId !== undefined) {
      if (typeof tabId !== 'string' || !/^[a-f0-9-]{36}$/.test(tabId) ||
          !Number.isSafeInteger(sequence) || sequence <= 0) invalid();
      if ((this.#latest.get(tabId) ?? 0) >= sequence) throw stale();
      this.#latest.delete(tabId);
      this.#latest.set(tabId, sequence);
      if (this.#latest.size > 32) this.#latest.delete(this.#latest.keys().next().value);
    }
    const closing = this.cancel();
    const generation = this.#generation;
    await closing;
    if (generation !== this.#generation || signal?.aborted) throw stale();
    const worker = new Worker(new URL('../analytics/search/worker.mjs', import.meta.url), {
      workerData: {file: this.file, options: o, cursor: cursor?.state, youtubeDays}, execArgv: []
    });
    this.#active = worker;
    const abort = () => { if (this.#active === worker) this.cancel(); };
    signal?.addEventListener('abort', abort, {once: true});
    try {
      const page = await new Promise((resolve, reject) => {
        worker.once('message', resolve);
        worker.once('error', () => reject(new AppError('SEARCH_FAILED', {messageKey: 'errors.generic'})));
        worker.once('exit', () => reject(stale()));
      });
      if (generation !== this.#generation) throw stale();
      for (const key of ['first', 'next']) {
        if (page[key]) page[key] = {state: page[key], signature: sign(page[key])};
      }
      return page;
    } finally {
      signal?.removeEventListener('abort', abort);
      if (this.#active === worker) this.#active = null;
    }
  }
}

// Recheck only the bounded response on the writer connection. A concurrent
// purge, expiry, deletion or archive must not leak a stale snippet or nickname.
export function verifyPage(db, page, body, youtubeDays, now = Date.now()) {
  const event = db.prepare(`SELECT received_at,content FROM events
    WHERE session_id=? AND id=? AND content_purged_at IS NULL`);
  const track = db.prepare('SELECT 1 FROM session_transcripts WHERE session_id=? AND id=?');
  const session = db.prepare('SELECT archived_at FROM sessions WHERE id=?');
  for (const group of page.groups) {
    const {id,platform} = group.session;
    const row = session.get(id);
    if (!row || (!body.sessionId && !body.includeArchived && row.archived_at != null)) throw stale();
    const since = cutoff(platform, now, youtubeDays);
    for (const line of group.lines) {
      if (line.trackId) {
        if (!track.get(id, line.trackId)) throw stale();
      } else {
        const current = event.get(id, line.eventId);
        if (!current || current.received_at < since || current.content !== line.text) throw stale();
        if (since !== Number.MIN_SAFE_INTEGER) {
          const ttl = current.received_at - since + 1;
          page.expiresIn = Math.min(page.expiresIn ?? Infinity, ttl);
        }
      }
    }
  }
}
