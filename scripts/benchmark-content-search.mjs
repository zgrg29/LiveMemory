// Synthetic history fixture only. No user database or external services.
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {createTempDir} from '../tests/helpers/temp-dir.mjs';
import {openDatabase, closeDatabase} from '../src/storage/database/connection.mjs';
import {migrate} from '../src/storage/database/migrations/index.mjs';
import {createSession, endSession} from '../src/storage/repositories/sessions.mjs';
import {saveSubtitleCues} from '../src/transcripts/store.mjs';
import {EventIngest} from '../src/platforms/shared/ingest.mjs';
import {ContentSearch, verifyPage} from '../src/server/content-search.mjs';

const tmp = createTempDir('content-bench-');
const file = join(tmp.dir, 'fixture.db');
const db = openDatabase({file});
const search = new ContentSearch(file);
const now = Date.now();
const ms = start => Math.round(performance.now() - start);
try {
  migrate(db);
  const ingest = new EventIngest({db});
  // Replicate a canonical synthetic row in SQL for scale only. No live adapter
  // or application writer uses this test fixture generator.
  const replicate = db.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<9999)
    INSERT INTO events(session_id,platform,event_type,occurred_at,received_at,content,dedupe_key)
    SELECT session_id,platform,event_type,occurred_at+i,received_at,content||i,'fixture-'||i
    FROM events,n WHERE events.id=?`);
  const cues = Array.from({length: 1000}, (_, i) => ({startMs: i*1000,endMs: i*1000+900,text: '来週の配信 ＬＩＶＥ '+i}));
  let latest;
  for (let i=0; i<100; i++) {
    const startedAt = now - (100-i)*60000;
    const s = createSession(db, {platform: i%2 ? 'youtube' : 'bilibili', platformRoomId: String(i),
      startedAt, broadcasterName: 'Channel '+i});
    const r = ingest.record({platform:s.platform, session_id:s.id, event_type:'chat',
      external_id:'fixture', occurred_at:startedAt, content:'中文 한글 ABC café 夏祭 '});
    assert.ok(r.inserted);
    replicate.run(db.prepare('SELECT max(id) id FROM events').get().id);
    saveSubtitleCues(db,s.id,{source:'whisper',language:'ja',cues});
    endSession(db,s.id,{endedAt:startedAt+30000});
    latest = s;
  }
  assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, 1000000);
  console.log('Fixture ready',process.version);
  const run = async (body, expected) => {
    const t = performance.now();
    const page = await search.run(body,30);
    verifyPage(db,page,body,30);
    assert.equal(page.groups.reduce((n,g)=>n+g.lines.length,0), expected);
    return ms(t);
  };
  for (const [name,body,n] of [
    ['frequent',{term:'夏',source:'chat'},30],
    ['filtered',{term:'missing',source:'all',from:latest.started_at,to:now,platform:'youtube',broadcaster:'Channel 99'},0],
    ['100k cues',{term:'missing',source:'speech'},0],
    ['1M chat',{term:'missing',source:'chat'},0]
  ]) {
    const times = [];
    for(let i=0;i<3;i++) times.push(await run(body,n));
    console.log(name,times);
  }
  const s = createSession(db,{platform:'bilibili',platformRoomId:'concurrent',startedAt:now});
  const base = process.memoryUsage.rss();
  let peak = base, writes = 0, slowest = 0;
  const timer = setInterval(()=>{
    const t = performance.now();
    const r = ingest.record({platform:s.platform, session_id:s.id, event_type: writes%2 ? 'chat':'gift',
      external_id:String(writes), occurred_at:Date.now(),content:writes%2 ? 'Test' : null});
    assert.ok(r.inserted);
    writes++;
    peak = Math.max(peak, process.memoryUsage.rss());
    slowest = Math.max(slowest, ms(t));
  },25);
  let concurrent;
  try { concurrent = await run({term:'missing'},0); } finally { clearInterval(timer); }
  assert.equal(db.prepare('SELECT count(*) n FROM events WHERE session_id=?').get(s.id).n,writes);
  console.log({concurrent,writes,slowest,rssDeltaMiB:Math.round((peak-base)/1048576)});
  const abort = new AbortController();
  const pending = assert.rejects(search.run({term:'missing'},30,abort.signal),{code:'SEARCH_EXPIRED'});
  await delay(150);
  const t = performance.now();
  abort.abort();
  await pending;
  await search.cancel();
  console.log('cancel',ms(t),'next',await run({term:'夏'},30));
} finally {
  await search.reset();
  closeDatabase(db);
  tmp.cleanup();
}
