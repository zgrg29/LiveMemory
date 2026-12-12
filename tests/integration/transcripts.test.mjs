import {Readable} from 'node:stream';
import {wrapPcm} from '../../src/transcripts/whisper.mjs';
import {SpeechJobs} from '../../src/transcripts/speech.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase, closeDatabase} from '../../src/storage/database/connection.mjs';
import {migrate} from '../../src/storage/database/migrations/index.mjs';
import {seedSession, addBroadcaster, readBatchPackage, makeBatchResult} from '../helpers/ai-fixtures.mjs';
import {createAnalysisJob} from '../../src/ai/export/job.mjs';
import {importAnalysisResult} from '../../src/ai/import/importer.mjs';
import {sourcePlan, speechReport} from '../../src/transcripts/knowledge.mjs';
import {createTempDir} from '../helpers/temp-dir.mjs';
import {createPaths, ensureDirectories} from '../../src/server/paths.mjs';
import {preservePreMigrationDatabase} from '../../src/server/pre-migration.mjs';
import {parseSubtitles} from '../../src/transcripts/parse.mjs';
import {saveLocalSubtitles, updateAlignment} from '../../src/transcripts/store.mjs';
import {planTranscript, TranscriptAnalysis} from '../../src/transcripts/analysis.mjs';
import {archiveMetadata, ArchiveChecks} from '../../src/transcripts/archive.mjs';
import {applyReportTranslation} from '../../src/ai/translation/apply.mjs';
import {ReportTranslationService} from '../../src/ai/translation/service.mjs';
import {speechTranslationPayload} from '../../src/ai/translation/source.mjs';

import {originalAudioLanguage} from '../../src/transcripts/youtube-transfer.mjs';

test('archive language selection prefers original audio and rejects unknown multilingual metadata', () => {
  const audio = (language, note) => ({language, format_note: note, vcodec: 'none', acodec: 'aac'});
  assert.equal(originalAudioLanguage('en', [audio('en', 'dubbed'), audio('ja', 'original')]), 'ja');
  assert.equal(originalAudioLanguage(null, [audio('ja'), audio('ja')]), 'ja');
  assert.equal(originalAudioLanguage(null, [audio('en'), audio('ja')]), null);
  assert.equal(originalAudioLanguage(null, [audio(null)]), 'und');
  assert.equal(originalAudioLanguage(null, []), null);
});

const VIDEO_ID = 'abcdefghijk';
const VTT = 'WEBVTT\n\n01:00:00.001 --> 01:00:01.000\n主播说小明喜欢某游戏';
const config = {id: 'fixture', providerId: 'openai', modelId: 'fixture', protocol: 'openai',
  baseUrl: 'https://api.openai.com/v1', contextLength: 4096};
const store = {getDefault: () => config, get: () => config, secret: () => 'fixture'};
const response = body => new Response(JSON.stringify({choices: [
  {finish_reason: 'stop', message: {content: JSON.stringify(body)}}
]}), {headers: {'content-type': 'application/json'}});

test('archive check distinguishes metadata, rate limiting and access status', async () => {
  const page = {
    playabilityStatus: {status: 'OK'}, videoDetails: {videoId: VIDEO_ID},
    microformat: {playerMicroformatRenderer: {liveBroadcastDetails: {endTimestamp: '2026-01-01T00:00:00Z'}}},
    captions: {playerCaptionsTracklistRenderer: {captionTracks: [{languageCode: 'ja', kind: 'asr', baseUrl: 'secret'}]}}
  };
  const result = archiveMetadata(`var ytInitialPlayerResponse = ${JSON.stringify(page)};`, VIDEO_ID);
  assert.deepEqual(result.captions, [{language: 'ja', type: 'automatic'}]);
  assert.equal(result.state, 'tracks');
  let requests = 0;
  const checks = new ArchiveChecks({fetchImpl: async () => {
    requests++;
    return new Response('', {status: 429, headers: {'Retry-After': '120'}});
  }});
  assert.equal((await checks.check(VIDEO_ID)).state, 'rateLimited');
  assert.equal((await checks.check('01234567890')).state, 'rateLimited');
  assert.equal(requests, 1);
});

test('schema 16 backup retains data and migration preserves the historical session', t => {
  const temp = createTempDir();
  const paths = ensureDirectories(createPaths(temp.dir));
  const db = openDatabase({file: paths.databaseFile});
  t.after(() => {closeDatabase(db); temp.cleanup();});
  migrate(db);
  // Recreate a v16 layout in the isolated fixture.
  db.exec('DROP TABLE transcript_alignment; DROP TABLE session_archive_observations; DROP TABLE session_speech_parts; DROP TABLE transcript_job_parts; DROP TABLE transcript_jobs; DROP TABLE session_transcripts; DELETE FROM schema_migrations WHERE version >= 17');
  addBroadcaster(db);
  const id = seedSession(db, {simulated: false, roomId: VIDEO_ID}).id;
  preservePreMigrationDatabase(db, paths);
  const [name] = readdirSync(paths.backups);
  const copy = new DatabaseSync(join(paths.backups, name), {readOnly: true});
  try {
    assert.equal(copy.prepare('SELECT max(version) AS v FROM schema_migrations').get().v, 16);
    assert.ok(copy.prepare('SELECT 1 FROM sessions WHERE id = ?').get(id));
  } finally {
    copy.close();
  }
  assert.deepEqual(migrate(db).applied, [17, 18]);
  assert.ok(db.prepare('SELECT 1 FROM sessions WHERE id = ?').get(id));
  assert.equal(db.prepare('SELECT count(*) AS n FROM events WHERE session_id = ?').get(id).n, 25);
});

test('caption/joint jobs keep versions append-only and reject profile output', async t => {
  const db = openDatabase({memory: true});
  t.after(() => db.close());
  migrate(db);
  addBroadcaster(db);
  const id = seedSession(db, {simulated: false, roomId: VIDEO_ID, messageCount: 2}).id;
  const other = seedSession(db, {simulated: false, roomId: '01234567890', messageCount: 0}).id;
  const [{id: transcriptId}] = saveLocalSubtitles(db, id, {text: VTT, language: 'ja'});
  assert.equal(saveLocalSubtitles(db, id, {text: VTT, language: 'ja'}).length, 1);
  assert.equal(parseSubtitles(VTT)[0].startMs, 3600001);
  assert.throws(() => planTranscript(db, other, transcriptId, 'subtitle', config), {code: 'TRANSCRIPT_MISSING'});
  const before = {
    viewers: db.prepare('SELECT * FROM viewer_memories').all(),
    jobs: db.prepare('SELECT * FROM memory_jobs').all(),
    session: db.prepare('SELECT * FROM sessions WHERE id = ?').get(id)
  };
  const calls = [];
  const service = new TranscriptAnalysis({db, store, fetchImpl: async (_url, options) => {
    const {messages} = JSON.parse(options.body);
    calls.push(JSON.parse(messages.at(-1).content));
    return response(calls.length >= 3 ? {summary: 'Invalid', viewers: [{}]} : {summary: 'Topic'});
  }});
  for (const mode of ['subtitle', 'joint', 'subtitle']) {
    const jobId = service.start(id, {mode, transcriptId, rerun: calls.length === 2}, 'ja');
    await service.running.get(jobId).task;
  }
  const jobs = service.list(id);
  assert.equal(jobs.filter(job => job.status === 'complete').length, 2);
  assert.equal(jobs.filter(job => job.status === 'failed').length, 1);
  const failed = jobs.find(job => job.status === 'failed');
  assert.equal(failed.failure.stage, 'batch');
  assert.equal(failed.failure.part, 1);
  assert.equal(failed.failure.code, 'AUTO_SCHEMA_INVALID');
  // The format failure is bounded: initial request plus at most one automatic
  // continuation pass per run.
  assert.equal(calls.length, 5);
  assert.equal(calls[0].chat.length, 0);
  assert.equal(calls[1].chat.length, 2);
  assert.deepEqual(db.prepare('SELECT * FROM viewer_memories').all(), before.viewers);
  assert.deepEqual(db.prepare('SELECT * FROM memory_jobs').all(), before.jobs);
  assert.deepEqual(db.prepare('SELECT * FROM sessions WHERE id = ?').get(id), before.session);
});

test('DeepSeek transcript truncation auto-recovers in one run without repeating finished segments', async t => {
  const db = openDatabase({memory: true});
  t.after(() => db.close());
  migrate(db);
  addBroadcaster(db);
  const {id} = seedSession(db, {simulated: false, roomId: VIDEO_ID});
  const text = Array.from({length: 40}, (_, i) =>
    `00:00:${String(i).padStart(2, '0')}.000 --> 00:00:59.000\n${'日'.repeat(28)} ${i}`
  ).join('\n\n');
  const [{id: transcriptId}] = saveLocalSubtitles(db, id, {text, language: 'ja'});
  const model = {...config, providerId: 'deepseek', modelId: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com', supportsStructuredOutputs: false};
  const requests = [];
  const service = new TranscriptAnalysis({
    db,
    store: {...store, getDefault: () => model, get: () => model},
    fetchImpl: async (_url, {body}) => {
      const request = JSON.parse(body);
      assert.deepEqual(request.response_format, {type: 'json_object'});
      requests.push(request.messages.at(-1).content);
      if (requests.length === 2) {
        return new Response(JSON.stringify({choices: [{finish_reason: 'length', message: {content: ''}}]}));
      }
      return new Response(JSON.stringify({choices: [{finish_reason: 'stop',
        message: {content: '```json\n{"summary":"Topic"}\n```'}}]}));
    }
  });
  const input = {mode: 'subtitle', transcriptId};
  const job = service.start(id, input, 'ja');
  assert.equal(service.start(id, input, 'ja'), job);
  await service.running.get(job).task;
  const done = service.list(id)[0];
  assert.equal(done.status, 'complete');
  assert.equal(done.completed, done.total);
  assert.equal(done.usage.requests, 6);
  assert.equal(done.usage.recovery.autoPasses, 1);
  assert.equal(done.usage.retries, 0);
  // The continuation pass raises the output budget and skips already finished parts.
  assert.equal(requests.filter(text => text === requests[0]).length, 1);
});

test('DeepSeek transcript keeps the retry budget across manual resume', async t => {
  const db = openDatabase({memory: true});
  t.after(() => db.close());
  migrate(db);
  addBroadcaster(db);
  const {id} = seedSession(db, {simulated: false, roomId: VIDEO_ID});
  const text = Array.from({length: 40}, (_, i) =>
    `00:00:${String(i).padStart(2, '0')}.000 --> 00:00:59.000\n${'日'.repeat(28)} ${i}`
  ).join('\n\n');
  const [{id: transcriptId}] = saveLocalSubtitles(db, id, {text, language: 'ja'});
  const model = {...config, providerId: 'deepseek', modelId: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com', supportsStructuredOutputs: false};
  const requests = [];
  const service = new TranscriptAnalysis({
    db,
    store: {...store, getDefault: () => model, get: () => model},
    fetchImpl: async (_url, {body}) => {
      requests.push(JSON.parse(body).messages.at(-1).content);
      if (requests.length >= 2 && requests.length <= 4) {
        return new Response(JSON.stringify({choices: [{finish_reason: 'length', message: {content: ''}}]}));
      }
      return new Response(JSON.stringify({choices: [{finish_reason: 'stop',
        message: {content: '{"summary":"Topic"}'}}]}));
    }
  });
  const input = {mode: 'subtitle', transcriptId};
  const job = service.start(id, input, 'ja');
  await service.running.get(job).task;
  const failed = service.list(id)[0];
  assert.equal(failed.status, 'failed');
  assert.equal(failed.failure.code, 'TRANSCRIPT_OUTPUT_LIMIT');
  // Three automatic passes exhausted their bound. A manual resume continues the
  // same request counter instead of resetting it to zero.
  assert.equal(failed.usage.requests, 4);
  assert.equal(failed.failure.recovery.autoPasses, 2);
  assert.equal(service.start(id, {jobId: job}, 'en'), job);
  await service.running.get(job).task;
  const done = service.list(id)[0];
  assert.equal(done.status, 'complete');
  assert.equal(done.usage.requests, 8);
  assert.equal(done.locale, 'ja');
});

test('structured speech survives a failed thematic fusion and reuses source knowledge on retry', async t => {
  const temp = createTempDir();
  const db = openDatabase({memory: true});
  t.after(() => {db.close(); temp.cleanup();});
  migrate(db);
  addBroadcaster(db);
  const {id} = seedSession(db, {simulated: false, roomId: VIDEO_ID, messageCount: 3});
  const [{id: transcriptId}] = saveLocalSubtitles(db, id, {text: VTT, language: 'ja'});
  const memoryState = () => ['viewer_memories', 'memory_jobs'].map(table => db.prepare(`SELECT * FROM ${table}`).all());
  const before = memoryState();
  const answer = {summary: '语音中的游戏话题', topics: [
    {title: '游戏', description: '主播提到游戏', confidence: 0.8, cues: [1]}
  ], sentiment: [], disputes: [], highlights: []};
  const requests = [];
  let truncate = true;
  let cancelFusion = false;
  const model = {...config, contextLength: 24000};
  const service = new TranscriptAnalysis({db, store: {...store, getDefault: () => model, get: () => model},
    fetchImpl: async (_url, options) => {
      const {messages} = JSON.parse(options.body);
      const input = JSON.parse(messages[1].content);
      requests.push(input);
      if (input.captions) {
        assert.match(messages[0].content, /zh-CN.*track language is ja/);
        return response(answer);
      }
      if (cancelFusion) {
        await new Promise((resolve, reject) => options.signal.addEventListener('abort',
          () => reject(options.signal.reason), {once: true}));
      }
      if (truncate) return new Response(JSON.stringify({choices: [{finish_reason: 'length', message: {content: ''}}]}));
      const speechRef = input.topics.find(item => item.source === 'speech').ref;
      const chatRef = input.topics.find(item => item.source === 'chat').ref;
      return response({...answer, summary: '主播与观众都谈到了游戏', topics: [
        {...answer.topics[0], cues: [speechRef, chatRef]}
      ]});
    }});
  const input = {mode: 'subtitle', structured: true, transcriptId};
  const first = service.start(id, input, 'zh-CN');
  await service.running.get(first).task;
  const speech = speechReport(db, id);
  assert.equal(sourcePlan(db, id, {chat: true}).analyzeChat, true);
  assert.equal(sourcePlan(db, id, {chat: true, speech: true}).analyzeSpeech, false);
  assert.equal(speech.id, first);
  assert.equal(speech.language, 'ja');
  assert.equal(speech.report.topics[0].mediaStartMs, 3600001);
  assert.match(speech.report.topics[0].refs[0].content, /小明/);
  assert.deepEqual(memoryState(), before);

  const created = await createAnalysisJob({db, sessionId: id, locale: 'zh-CN', exportsDir: temp.dir});
  const {manifest, messages, viewers} = readBatchPackage(temp.dir, created.packages[0]);
  const chat = makeBatchResult(manifest, messages, viewers, {viewer_profiles: []});
  assert.equal(importAnalysisResult({db, text: JSON.stringify(chat), source: 'paste'}).duplicate, false);
  const afterChat = memoryState();
  assert.ok(afterChat[0].every(viewer => viewer.summary === null));
  const second = service.start(id, input, 'zh-CN');
  assert.equal(service.start(id, input, 'en'), second);
  await service.running.get(second).task;
  const failedJob = service.list(id).find(job => job.id === second);
  assert.equal(failedJob.failure.stage, 'fusion');
  assert.equal(failedJob.failure.code, 'TRANSCRIPT_OUTPUT_LIMIT');
  assert.equal(failedJob.failure.finishReason, 'length');
  // Two format attempts per pass, at most three bounded passes.
  assert.equal(failedJob.usage.requests, 6);
  assert.equal(failedJob.usage.retries, 3);
  assert.equal(failedJob.usage.recovery.autoPasses, 2);
  assert.equal(speechReport(db, id).id, first);
  assert.deepEqual(memoryState(), afterChat);
  truncate = false;
  cancelFusion = true;
  assert.equal(service.start(id, input, 'zh-CN'), second);
  await new Promise(resolve => setImmediate(resolve));
  service.cancel(id, second);
  await service.running.get(second).task;
  assert.equal(service.list(id).find(job => job.id === second).status, 'cancelled');
  assert.equal(speechReport(db, id).id, first);
  cancelFusion = false;
  const restarted = new TranscriptAnalysis({db, store: service.store, fetchImpl: service.fetchImpl});
  assert.equal(restarted.start(id, input, 'en'), second);
  await restarted.running.get(second).task;
  const fused = speechReport(db, id);
  assert.equal(fused.id, second);
  assert.equal(fused.locale, 'zh-CN');
  const independent = speechReport(db, id, {sourceId: fused.speechSourceId});
  assert.equal(independent.chatResultId, null);
  assert.deepEqual(independent.report, speech.report);
  assert.ok(fused.chatResultId);
  assert.ok(fused.report.topics[0].refs.some(ref => ref.mediaMs === 3600001));
  assert.ok(fused.report.topics[0].refs.some(ref => ref.occurredAt > 0));
  assert.equal(requests.filter(item => item.captions).length, 1);
  assert.equal(restarted.start(id, input, 'ja'), second);
  assert.equal(restarted.running.size, 0);
  assert.deepEqual(memoryState(), afterChat);
  const rerun = service.start(id, {...input, rerun: true}, 'zh-CN');
  await service.running.get(rerun).task;
  assert.equal(speechReport(db, id).id, rerun);
  assert.equal(speechReport(db, id).chatResultId, fused.chatResultId);
  assert.equal(requests.filter(item => item.captions).length, 2);
  assert.deepEqual(memoryState(), afterChat);

  const original = speechReport(db, id, {sourceId: rerun});
  const combinedBefore = speechReport(db, id, {combinedOnly: true});
  const configStore = {...store, hasSecret: () => true, list: () => []};
  const mock = {...config, baseUrl: 'http://127.0.0.1:43100/v1', allowLocalNetwork: true};
  configStore.get = () => mock;
  let calls = 0;
  const translator = new ReportTranslationService({db, configStore, fetchImpl: async (_url, {body}) => {
    const user = JSON.parse(body).messages.at(-1).content;
    const input = JSON.parse(/Input JSON:\n\n([\s\S]*?)\n\nReturn only/.exec(user)[1]);
    assert.ok(!user.includes('主播说小明喜欢某游戏'));
    return response({items: input.items.map(({id}) => ({id, text: `Translated ${++calls}`}))});
  }});
  for (const [view, originalView] of [['voice', original], ['combined', combinedBefore]]) {
    await translator.start({sessionId: id, view, revision: originalView.id,
      targetLocale: 'en', configId: mock.id, consent: true});
    await Promise.all([...translator.active.values()].map(entry => entry.promise));
    const payload = speechTranslationPayload(id, view, structuredClone(originalView));
    assert.equal(applyReportTranslation(db, payload, {locale: 'en'}).translation.status, 'complete');
    assert.notEqual(payload.report.summary, originalView.report.summary);
    assert.deepEqual(payload.report.topics[0].refs, originalView.report.topics[0].refs);
  }
  const beforeCacheRead = calls;
  await translator.start({sessionId: id, view: 'combined', revision: combinedBefore.id,
    targetLocale: 'en', configId: mock.id, consent: true});
  assert.equal(calls, beforeCacheRead);

  db.prepare(`UPDATE transcript_jobs SET report = json_set(report, '$.format', 'speech-v1') WHERE id = ?`).run(rerun);
  db.prepare(`UPDATE transcript_job_parts SET digest = json_remove(digest, '$.assemblyVersion')
    WHERE job_id = ? AND part = -1`).run(rerun);
  const rebuilt = service.rebuild(id);
  assert.equal(service.list(id).find(job => job.id === rebuilt).usage.requests, 0);
  assert.equal(service.canRebuild(id), false);
  assert.equal(speechReport(db, id, {combinedOnly: true}).id, combinedBefore.id);
  assert.equal((await translator.getStatus(id, 'en', 'voice')).translation.status, 'missing');
  assert.deepEqual(memoryState(), afterChat);
});

test('source planning preserves chat knowledge after retention and combines it on the first speech run', async t => {
  const temp = createTempDir();
  const db = openDatabase({memory: true});
  t.after(() => {db.close(); temp.cleanup();});
  migrate(db);
  addBroadcaster(db);
  const {id} = seedSession(db, {simulated: false, roomId: VIDEO_ID, messageCount: 3});
  const [{id: transcriptId}] = saveLocalSubtitles(db, id, {text: VTT, language: 'ja'});
  for (const [chat, speech] of [[true, false], [false, true], [true, true]]) {
    const planned = sourcePlan(db, id, {chat, speech});
    assert.equal(planned.analyzeChat, chat);
    assert.equal(planned.analyzeSpeech, speech);
    assert.equal(planned.fuse, chat && speech);
  }
  const batch = await createAnalysisJob({db, sessionId: id, locale: 'en', exportsDir: temp.dir});
  const {manifest, messages, viewers} = readBatchPackage(temp.dir, batch.packages[0]);
  importAnalysisResult({db, text: JSON.stringify(makeBatchResult(manifest, messages, viewers, {viewer_profiles: []})),
    source: 'paste'});
  db.prepare("UPDATE events SET content = NULL WHERE session_id = ? AND event_type = 'chat'").run(id);
  const chatOnly = sourcePlan(db, id, {chat: true});
  assert.equal(chatOnly.analyzeChat, false);
  assert.equal(chatOnly.update, false);
  for (const chat of [false, true]) {
    const combined = sourcePlan(db, id, {chat, speech: true});
    assert.equal(combined.analyzeChat, false);
    assert.equal(combined.analyzeSpeech, true);
    assert.equal(combined.fuse, true);
  }
  const memory = () => db.prepare('SELECT * FROM viewer_memories').all();
  const before = memory();
  const requests = [];
  const result = {summary: 'A title', topics: [], sentiment: [], disputes: [], highlights: []};
  const model = {...config, contextLength: 12000, providerId: 'deepseek'};
  const service = new TranscriptAnalysis({db, store: {getDefault: () => model, secret: () => 'fixture'},
    fetchImpl: async (_url, options) => {
      const {messages: prompt, response_format: format} = JSON.parse(options.body);
      const source = JSON.parse(prompt[1].content);
      requests.push(source);
      assert.equal(format.type, 'json_object');
      assert.match(prompt[0].content, /JSON/);
      return response(result);
    }});
  const jobId = service.start(id, {mode: 'subtitle', transcriptId, structured: true}, 'ja');
  await service.running.get(jobId).task;
  assert.equal(requests.length, 2);
  assert.ok(requests[0].captions.length);
  assert.ok(requests[1].chat);
  assert.equal(speechReport(db, id).chatResultId, chatOnly.chatResultId);
  assert.deepEqual(memory(), before);
  assert.equal(sourcePlan(db, id, {chat: true, speech: true}).update, false);
  assert.equal(sourcePlan(db, id, {chat: true, rerunChat: true}).fuse, true);
  db.prepare('UPDATE transcript_job_parts SET digest = ? WHERE job_id = ? AND part = -2')
    .run(JSON.stringify({...result, topics: [{title: 'Bad reference', description: 'Out of range',
      confidence: 0.5, cues: [1000]}]}), jobId);
  const incompatible = sourcePlan(db, id, {chat: false, speech: true});
  assert.equal(incompatible.speechSource, null);
  assert.equal(incompatible.analyzeSpeech, true);
  assert.equal(incompatible.chatResultId, chatOnly.chatResultId);
  assert.equal(speechReport(db, id).id, jobId);
});

test('structured speech caps excess cues locally and stops repeated invalid evidence', async t => {
  const db = openDatabase({memory: true});
  t.after(() => db.close());
  migrate(db);
  addBroadcaster(db);
  const {id} = seedSession(db, {simulated: false, roomId: VIDEO_ID});
  const captions = Array.from({length: 30}, (_, i) =>
    `00:00:${String(i).padStart(2, '0')}.000 --> 00:00:59.000\n${'日'.repeat(30)} ${i}`).join('\n\n');
  const [{id: transcriptId}] = saveLocalSubtitles(db, id, {text: captions, language: 'ja'});
  const model = {...config, providerId: 'deepseek', modelId: 'deepseek-flash', baseUrl: 'https://api.deepseek.com'};
  const requests = [];
  let allowSecond = false;
  const fetchImpl = async (_url, {body}) => {
    const {messages} = JSON.parse(body);
    const input = JSON.parse(messages[1].content);
    const first = input.captions?.[0].seq;
    if (input.summaries) return response({summary: 'Merged example'});
    const repair = messages.length > 2 || messages[0].content.includes('Correct the previous response');
    requests.push({first, repair});
    if (first === 1 && !repair) {
      // More cues than the per-request ceiling; this is safely capped locally.
      return response({summary: 'Example', topics: [
        {title: 'Example', description: 'Discussion', confidence: 0.8, cues: [1, 2, 3, 4, 5, 6, 7]}
      ]});
    }
    if (first > 1 && !allowSecond) return response({summary: 'Example', topics: [
      {title: 'Example', description: 'Discussion', confidence: 0.8, cues: [1]}
    ]});
    return response({summary: 'Example', disputes: null});
  };
  const create = () => new TranscriptAnalysis({db, store: {...store, getDefault: () => model, get: () => model}, fetchImpl});
  const input = {mode: 'subtitle', structured: true, transcriptId};
  let service = create();
  const job = service.start(id, input, 'zh-CN');
  assert.equal(service.start(id, input, 'zh-CN'), job);
  await service.running.get(job).task;
  const first = service.list(id)[0];
  assert.equal(first.completed, 1);
  // One request for the locally capped first chunk, two for the invalid second
  // chunk, and one repeated-error stop in the continuation pass.
  assert.equal(first.usage.requests, 4);
  assert.equal(first.usage.retries, 1);
  assert.equal(first.usage.recovery.autoPasses, 1);
  assert.equal(first.failure.validation.code, 'EVIDENCE_OUTSIDE_INPUT');
  assert.equal(first.failure.validation.path, 'topics[0].cues[0]');
  const capped = JSON.parse(db.prepare('SELECT digest FROM transcript_job_parts WHERE job_id = ? AND part = 0')
    .get(job).digest);
  assert.equal(capped.topics[0].cues.length, 6);
  assert.equal(service.start(id, input, 'zh-CN'), job);
  await service.running.get(job).task;
  assert.equal(service.list(id)[0].completed, 1);
  assert.equal(service.list(id)[0].usage.retries, 2);
  allowSecond = true;
  service = create();
  assert.equal(service.start(id, {jobId: job}, 'en'), job);
  await service.running.get(job).task;
  const done = service.list(id)[0];
  assert.equal(done.status, 'complete');
  assert.equal(done.completed, done.total);
  assert.ok(done.intermediates > 0);
  assert.equal(requests.filter(row => row.first === 1).length, 1);
  const report = speechReport(db, id);
  assert.equal(report.locale, 'zh-CN');
  assert.deepEqual(report.report.disputes, []);
  assert.equal(db.prepare('SELECT count(*) AS n FROM memory_jobs').get().n, 0);
});

test('window budgets and verified anchors are independent of recording time', () => {
  const db = openDatabase({memory: true});
  try {
    migrate(db);
    addBroadcaster(db);
    const session = seedSession(db, {simulated: false, roomId: VIDEO_ID, messageCount: 190, messagePadding: 250});
    const text = Array.from({length: 300}, (_, i) =>
      `00:00:${String(i % 50).padStart(2, '0')}.000 --> 00:00:${String(i % 50 + 1).padStart(2, '0')}.000\n${'a'.repeat(100)}`
    ).join('\n\n');
    const [{id}] = saveLocalSubtitles(db, session.id, {text, language: 'en'});
    const unaligned = planTranscript(db, session.id, id, 'joint', config);
    assert.ok(unaligned.parts.length > 2);
    assert.ok(unaligned.parts.every(item => Buffer.byteLength(JSON.stringify(item)) < config.contextLength));
    const zero = new Date(session.started_at).toISOString();
    updateAlignment(db, session.id, {trackId: id, zero, uncertainty: 1000, continuous: true});
    const aligned = planTranscript(db, session.id, id, 'joint', config);
    assert.equal(aligned.alignment, 'userVerified');
    assert.ok(aligned.parts.some(item => item.uncertaintyMs === 1000));
    updateAlignment(db, session.id, {trackId: id, zero: null});
    assert.deepEqual(planTranscript(db, session.id, id, 'joint', config), unaligned);
  } finally {
    db.close();
  }
});

test('interrupted speech resumes cached media segments without repeating recognition', async t => {
  const db = openDatabase({memory: true});
  t.after(() => db.close());
  migrate(db);
  addBroadcaster(db);
  const {id} = seedSession(db, {simulated: false, roomId: VIDEO_ID, messageCount: 0});
  const bytes = wrapPcm(Buffer.alloc(16000 * 2 * 121));
  let calls = 0;
  const fake = {id: 'fake', available: () => true, open: async () => ({
    close: async () => {},
    recognize: async () => {
      if (++calls === 2) throw new Error('fixture interruption');
      return {language: 'ja', cues: [{startMs: 0, endMs: 500, text: 'test'}]};
    }
  })};
  const jobs = new SpeechJobs({db, providers: [fake]});
  const upload = async () => {
    const req = Readable.from([bytes]);
    req.headers = {'content-type': 'application/octet-stream', 'content-length': String(bytes.length)};
    await jobs.submit(req, id, {engine: 'fake'});
    await jobs.active.task;
  };
  await upload();
  assert.equal(jobs.state(id).job.status, 'failed');
  await upload();
  assert.equal(jobs.state(id).job.status, 'complete');
  assert.equal(calls, 3);
  assert.deepEqual(JSON.parse(db.prepare('SELECT cues_json FROM session_transcripts').get().cues_json)
    .map(cue => cue.startMs), [0, 120000]);
});
