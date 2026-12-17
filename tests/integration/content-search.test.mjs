import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../../src/server/index.mjs';
import {createTempDir} from '../helpers/temp-dir.mjs';
import {openDatabase, closeDatabase} from '../../src/storage/database/connection.mjs';
import {migrate} from '../../src/storage/database/migrations/index.mjs';
import {createSession, endSession, setSessionArchived} from '../../src/storage/repositories/sessions.mjs';
import {listEvents, purgeSessionContent} from '../../src/storage/repositories/events.mjs';
import {EventIngest} from '../../src/platforms/shared/ingest.mjs';
import {saveSubtitleCues} from '../../src/transcripts/store.mjs';
import {searchHistory} from '../../src/analytics/sessions/history-search.mjs';
import {searchContent, options} from '../../src/analytics/search/content.mjs';
import {verifyPage} from '../../src/server/content-search.mjs';
import {fold, highlights} from '../../src/shared/search-text.mjs';
import {HISTORY_PLATFORMS} from '../../src/shared/platforms.mjs';
import {runRetention} from '../../src/storage/retention.mjs';

const now = Date.now()-10000;
const day = 86400000;
const make = (db, platform = 'bilibili', startedAt = now) => createSession(db, {
  platform, platformRoomId:platform, startedAt, roomTitle:'ＡＢＣ　 夏祭 café', broadcasterName:'Channel '+platform
});
function init(t) {
  const db = openDatabase({memory:true});
  migrate(db);
  t.after(()=>closeDatabase(db));
  return db;
}
function add(db, s, n, content, type='chat', stamp=n, received=now) {
  const result = new EventIngest({db,now:()=>received}).record({platform:s.platform, session_id:s.id,
    external_id:String(n),event_type:type,display_name:'<i>リン</i>',viewer_uid:'abc',
    content,occurred_at:now+stamp,is_paid:type!=='chat'});
  assert.ok(result.inserted);
}
const find = (db,body,cursor) => searchContent(db,options(body),cursor,{now,youtubeDays:3});
const lines = page => page.groups.flatMap(g=>g.lines);

test('literal NFKC matches highlight whole original graphemes and whitespace',()=>{
  for (const [text,q,original] of [
    ['X ＡＢＣ Ÿ','abc','ＡＢＣ'],['a  \n\tb','a b','a  \n\tb'],['Cafe\u0301','FÉ','fe\u0301'],
    ['1ﬃ2','ff','ﬃ'],['髙👩‍🚀a','🚀','👩‍🚀'],['ｶﾞ猫','ガ','ｶﾞ'],['한글','한','한'],
    ['¡ÁÉ!','á','Á'],['百分比%_\\\'"','%_\\\'"','%_\\\'"'],['aaaa','aa','aaaa']
  ]) {
    const [range] = highlights(text,fold(q));
    assert.equal(text.slice(...range),original);
  }
});

test('history and content filters use all released platforms, literal titles, chat and economic text',t=>{
  const db=init(t);
  assert.deepEqual(HISTORY_PLATFORMS,['bilibili','youtube','twitch','douyin','tiktok','kick']);
  for (const platform of HISTORY_PLATFORMS) {
    const s=make(db,platform);
    for (const [i,type] of ['chat','super_chat','membership','gift','gift'].entries()) {
      add(db,s,i,i===4?null:'猫 配信 ＡＢＣ %_\\\'" <script>café',type);
    }
    endSession(db,s.id);
    assert.equal(searchHistory(db,{query:'abc 夏祭',platform}).sessions[0].id,s.id);
    assert.equal(searchHistory(db,{query:'ＡＢＣ',scope:'title',platform}).total,1);
    assert.equal(searchHistory(db,{query:'%',scope:'title',platform}).total,0);
    assert.equal(lines(find(db,{term:'猫',source:'paid',platform})).length,3);
  }
  assert.equal(lines(find(db,{term:'配信'})).length,24);
  assert.equal(lines(find(db,{term:'%_\\\'" <script>',platform:'kick',from:now,to:now,broadcaster:'ＫＩＣＫ'})).length,4);
  for(const filter of [{from:now+1},{to:now-1},{broadcaster:'unknown'},{source:'speech'}])
    assert.deepEqual(lines(find(db,{term:'猫',...filter})),[]);
  assert.throws(()=>searchHistory(db,{platform:'oops'}));
  for (const input of [{},{term:'x',platform:'kuaishou'},{term:'x',limit:51},{term:'x',from:2,to:1}])
    assert.throws(()=>options(input));
});

test('keyset pagination survives ties, out-of-order delivery, inserts and session boundaries',t=>{
  const db=init(t);
  const s=make(db);
  for(const [i,time] of [1,3,2,2].entries()) add(db,s,i,'猫'+i,'chat',time);
  const first=listEvents(db,{sessionId:s.id,limit:1});
  const body={sessionId:s.id,term:'猫',limit:1};
  let page=find(db,body);
  add(db,s,5,'猫5','chat',2);
  assert.deepEqual(listEvents(db,{sessionId:s.id,maxId:4,beforeId:first[0].id}).map(x=>x.id),[4,3,1]);
  const ids=[];
  while(page) {
    ids.push(...lines(page).map(l=>l.eventId));
    page=page.next && find(db,body,page.next);
  }
  assert.deepEqual(ids,[1,3,4,2]);
  endSession(db,s.id);
  const b=make(db,'kick');
  add(db,b,0,'猫');
  endSession(db,b.id);
  const all={term:'猫',limit:2};
  const expected=lines(find(db,{term:'猫'})).map(x=>x.eventId);
  const actual=[];
  for(let p=find(db,all);p;p=p.next && find(db,all,p.next)) actual.push(...lines(p).map(x=>x.eventId));
  assert.deepEqual(actual,expected);
  assert.equal(new Set(actual).size,6);
  setSessionArchived(db,b.id,true);
  assert.equal(lines(find(db,{term:'猫'})).length,5);
  assert.equal(lines(find(db,{term:'猫',includeArchived:true})).length,6);
  assert.ok(find(db,{sessionId:b.id,anchor:{eventId:1}}).missing);
});

test('single-session context traverses both directions and excludes the anchor at page boundaries',t=>{
  const db=init(t), s=make(db);
  for(let n=0;n<50;n++) add(db,s,n,n===20?'東京':'text');
  const body={sessionId:s.id,term:'東京'};
  const [hit]=lines(find(db,body));
  const ctx=lines(find(db,{...body,anchor:{eventId:hit.eventId}}));
  assert.equal(ctx[6].target,true);
  assert.equal(ctx[6].text,'東京');
  const before=lines(find(db,{...body,anchor:{eventId:ctx[0].eventId},direction:'before'}));
  const after=lines(find(db,{...body,anchor:{eventId:ctx.at(-1).eventId},direction:'after'}));
  assert.deepEqual([...before,...ctx,...after].map(l=>l.eventId),Array.from({length:50},(_,i)=>i+1));
});

test('saved tracks work without analysis, bridge only adjacent continuous cues on one track',t=>{
  const db=init(t), s=make(db,'youtube'), sessionId=s.id;
  const cues=['参加','东京の夏祭','参加','东京','参加'].map((text,i)=>({
    text,startMs:i*1000+(i>2?5000:0),endMs:i*1000+900+(i>2?5000:0)}));
  saveSubtitleCues(db,sessionId,{language:'ja',source:'youtubeManual',cues});
  saveSubtitleCues(db,sessionId,{language:'zh',source:'whisper',cues:[{text:'东京',startMs:0,endMs:500}]});
  endSession(db,sessionId);
  const hits=lines(find(db,{term:'参加东京'}));
  assert.equal(hits.length,1);
  assert.equal(hits[0].continuation.seq,2);
  assert.deepEqual(hits[0].continuation.ranges,[[0,2]]);
  const body={sessionId,term:'参加东京',anchor:{trackId:hits[0].trackId,seq:1}};
  assert.equal(lines(find(db,body)).filter(l=>l.target).length,2);
  assert.ok(find(db,{...body,anchor:{trackId:1,seq:99}}).missing);
  assert.equal(lines(find(db,{term:'京',source:'speech'})).length,1);
  assert.equal(lines(find(db,{term:'京',source:'subtitles'})).length,2);
  const ids=[];
  for(let p=find(db,{sessionId,limit:1});p;p=p.next && find(db,{sessionId,limit:1},p.next))
    ids.push(...lines(p).map(l=>[l.trackId,l.seq]));
  assert.deepEqual(ids,[[2,1],[1,1],[1,2],[1,3],[1,4],[1,5]]);
  assert.equal(db.prepare('SELECT count(*) n FROM transcript_jobs').get().n,0);
});

test('expiry, explicit purge and unfinished speech never recover text from history or checkpoints',t=>{
  const db=init(t), s=make(db,'youtube'), body={sessionId:s.id};
  assert.deepEqual(find(db,body).coverage,{chat:'absent',voice:'noTrack'});
  add(db,s,1,'expired','chat',1,now-4*day);
  add(db,s,2,'current');
  db.prepare("INSERT INTO session_speech_parts VALUES(?, 'hash', 1, '[]')").run(s.id);
  const page=find(db,body);
  assert.deepEqual(lines(page).map(l=>l.text),['current']);
  assert.equal(page.coverage.voice,'pending');
  assert.ok(find(db,{...body,anchor:{eventId:1}}).missing);
  runRetention(db,{days:3,now});
  assert.equal(find(db,body).coverage.chat,'partial');
  purgeSessionContent(db,s.id);
  assert.throws(()=>verifyPage(db,page,body,3,now),{code:'SEARCH_EXPIRED'});
  assert.equal(find(db,body).coverage.chat,'purged');
  assert.equal(lines(find(db,body)).length,0);
});

test('authenticated read-only HTTP search, signed cursors, cancellation, and maintenance',async t=>{
  const tmp=createTempDir('search-http-');
  const app=await startServer({dataDir:tmp.dir,port:0});
  t.after(async()=>{await app.close();tmp.cleanup();});
  const s=make(app.db);
  add(app.db,s,1,'hello');add(app.db,s,2,'Hello');
  endSession(app.db,s.id);
  const token=new URLSearchParams(new URL(app.browserUrl).hash.slice(1)).get('lm_bootstrap');
  const headers={'content-type':'application/json'};
  const post=(body,path='api/search/content')=>fetch(app.url+path,{method:'POST',headers,body:JSON.stringify(body)});
  assert.equal((await post({term:'hello'})).status,401);
  headers.cookie=(await post({token},'api/auth/session')).headers.get('set-cookie').split(';')[0];
  assert.equal((await post({term:' '})).status,400);
  const req={term:'hello',limit:1};
  const r=await post(req);
  assert.equal(r.status,200);
  assert.equal(r.headers.get('cache-control'),'no-store');
  const page=await r.json();
  assert.equal(lines(page)[0].text,'hello');
  assert.equal(lines(await (await post({...req,cursor:page.next})).json())[0].text,'Hello');
  assert.equal((await post({...req,term:'Hi',cursor:page.next})).status,409);
  const tabId='01234567-89ab-cdef-0123-456789abcdef';
  const latest=app.deps.contentSearch.run({...req,tabId,sequence:2},30);
  await assert.rejects(app.deps.contentSearch.run({...req,tabId,sequence:1},30),{code:'SEARCH_EXPIRED'});
  assert.equal(lines(await latest)[0].text,'hello');
  const controller=new AbortController();
  const running=app.deps.contentSearch.run(req,30,controller.signal);
  controller.abort();
  await assert.rejects(running,{code:'SEARCH_EXPIRED'});
  app.deps.maintenance=true;
  assert.equal((await post(req)).status,503);
  app.deps.maintenance=false;
  assert.equal((await post({...req,cursor:page.next})).status,409);
  assert.equal((await post(req)).status,200);
});
