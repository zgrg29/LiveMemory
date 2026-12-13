import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from '../../src/storage/database/connection.mjs';
import {migrate} from '../../src/storage/database/migrations/index.mjs';
import {seedSession, addBroadcaster} from '../helpers/ai-fixtures.mjs';
import {saveLocalSubtitles} from '../../src/transcripts/store.mjs';
import {planTranscript, TranscriptAnalysis} from '../../src/transcripts/analysis.mjs';
import {speechReport} from '../../src/transcripts/knowledge.mjs';

const VIDEO_ID = 'abcdefghijk';
const config = {id: 'fixture', providerId: 'deepseek', modelId: 'deepseek-flash', protocol: 'openai',
  baseUrl: 'https://api.deepseek.com', contextLength: 7000, supportsStructuredOutputs: false,
  pricing: null};
const store = {getDefault: () => config, get: () => config, secret: () => 'fixture'};

function vtt(cueCount, chars = 1000) {
  const stamp = seconds => [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':') + '.000';
  return Array.from({length: cueCount}, (_, index) =>
    `${stamp(index * 2)} --> ${stamp(index * 2 + 1)}\n${'a'.repeat(chars)}`).join('\n\n');
}

const reply = content => new Response(JSON.stringify({choices: [
  {finish_reason: 'stop', message: {content: JSON.stringify(content)}}]}),
{headers: {'content-type': 'application/json'}});

test('41 saved segments and 5 intermediate summaries are reused when a failed final merge is resumed', async t => {
  const db = openDatabase({memory: true});
  t.after(() => db.close());
  migrate(db);
  addBroadcaster(db);
  const {id} = seedSession(db, {simulated: false, roomId: VIDEO_ID});
  const [{id: transcriptId}] = saveLocalSubtitles(db, id, {text: vtt(41, 4000), language: 'ja'});
  const plan = planTranscript(db, id, transcriptId, 'subtitle', {...config, contextLength: 7000});
  assert.equal(plan.parts.length, 41);

  let phase = 'fail';
  const requests = {segments: 0, intermediates: 0, final: 0, compression: 0};
  const fetchImpl = async (_url, {body}) => {
    const {messages} = JSON.parse(body);
    const input = JSON.parse(messages[1].content);
    if (input.captions) {
      requests.segments++;
      const seq = input.captions[0].seq;
      return reply({summary: 'あ'.repeat(150), topics: [
        {title: '話題', description: '説明', confidence: 0.8, cues: [seq]}
      ], sentiment: [], disputes: [], highlights: []});
    }
    if (Array.isArray(input.fields)) {
      requests.compression++;
      return reply({fields: input.fields.map(field => ({
        path: field.path,
        text: '終'.repeat(phase === 'fail' ? 4000 : 500)
      }))});
    }
    if (input.summaries) {
      if (messages[0].content.includes('final whole-recording summary')) {
        requests.final++;
        if (phase === 'fail') return new Response(null, {status: 401});
        return reply({summary: '終'.repeat(600)});
      }
      requests.intermediates++;
      return reply({summary: '中'.repeat(150)});
    }
    throw new Error('unexpected request');
  };
  const service = new TranscriptAnalysis({db, store, fetchImpl});
  const input = {mode: 'subtitle', structured: true, transcriptId};
  const job = service.start(id, input, 'zh-CN');
  await service.running.get(job).task;

  const failed = service.list(id)[0];
  assert.equal(failed.status, 'failed');
  assert.equal(failed.failure.httpStatus, 401);
  assert.equal(requests.segments, 41);
  assert.equal(requests.intermediates, 5);
  assert.equal(failed.usage.requests, 41 + 5 + 1);
  assert.ok(failed.preview.topics.length > 0);
  assert.equal(failed.completed, 41);
  assert.equal(failed.intermediates, 5);

  const before = failed.usage.requests;
  phase = 'recover';
  const resumed = service.start(id, {jobId: job}, 'en');
  assert.equal(resumed, job);
  await service.running.get(job).task;

  const done = service.list(id)[0];
  assert.equal(done.status, 'complete');
  assert.equal(done.locale, 'zh-CN');
  assert.equal(done.completed, 41);
  assert.ok(done.intermediates >= 5);
  // Only the unfinished final merge is bought again.
  assert.equal(done.usage.requests - before, 1);
  assert.equal(requests.final, 2);
  const report = speechReport(db, id);
  assert.ok(report);
  assert.equal([...report.report.summary].length, 600);
  assert.ok(report.report.topics.length > 0);
  assert.ok(report.report.topics[0].refs[0].content.startsWith('a'));
  assert.equal(db.prepare('SELECT count(*) AS n FROM memory_jobs').get().n, 0);
});

test('a crash-interrupted speech job auto-resumes once and reuses saved segments', async t => {
  const db = openDatabase({memory: true});
  t.after(() => db.close());
  migrate(db);
  addBroadcaster(db);
  const {id} = seedSession(db, {simulated: false, roomId: VIDEO_ID});
  const [{id: transcriptId}] = saveLocalSubtitles(db, id, {text: vtt(3, 100), language: 'ja'});
  let calls = 0;
  const fetchImpl = async (_url, {body}) => {
    const input = JSON.parse(JSON.parse(body).messages[1].content);
    calls++;
    if (input.captions) {
      return reply({summary: 'Segment', topics: [
        {title: 'Topic', description: 'Detail', confidence: 0.8, cues: [input.captions[0].seq]}
      ], sentiment: [], disputes: [], highlights: []});
    }
    return reply({summary: 'Merged'});
  };
  const service = new TranscriptAnalysis({db, store, fetchImpl});
  const job = service.start(id, {mode: 'subtitle', structured: true, transcriptId}, 'ja');
  await service.running.get(job).task;
  db.prepare("UPDATE transcript_jobs SET status = 'running', failure_json = NULL WHERE id = ?").run(job);
  db.prepare('UPDATE transcript_job_parts SET digest = ? WHERE job_id = ? AND part = -4')
    .run(JSON.stringify({requests: 0, retries: 0, inputTokens: 0, outputTokens: 0}), job);
  const before = calls;
  const restarted = new TranscriptAnalysis({db, store, fetchImpl});
  assert.equal(restarted.interrupted.length, 1);
  const interrupted = restarted.interrupted[0];
  restarted.running.set('busy-fixture', {sessionId: 'another-session'});
  assert.equal(restarted.resumeInterrupted(), 1);
  assert.equal(restarted.list(id)[0].status, 'failed');
  assert.equal(calls, before);
  assert.equal(restarted.readRecoveryState(job).autoResumes, undefined);
  restarted.running.delete('busy-fixture');
  restarted.interrupted.push(interrupted); // Try again with the worker available.
  assert.equal(restarted.resumeInterrupted(), 1);
  await restarted.running.get(job).task;
  const after = restarted.list(id)[0];
  assert.equal(after.status, 'complete');
  assert.equal(after.locale, 'ja');
  assert.ok(calls - before >= 0);
  assert.equal(restarted.resumeInterrupted(), 0);
  const state = JSON.parse(db.prepare('SELECT digest FROM transcript_job_parts WHERE job_id = ? AND part = -6')
    .get(job).digest);
  assert.equal(state.autoResumes, 1);
});

for (const count of [10, 41, 60, 103, 136, 197, 300, 600, 1000]) {
  test(`${count} saved segments survive truncation followed by an overlong merge response`, async t => {
    const db = openDatabase({memory: true});
    t.after(() => db.close());
    migrate(db);
    addBroadcaster(db);
    const {id} = seedSession(db, {simulated: false, roomId: VIDEO_ID});
    const [{id: transcriptId}] = saveLocalSubtitles(db, id, {text: vtt(count, 3900), language: 'ja'});
    let mergeRequests = 0;
    let compressionRequests = 0;
    const service = new TranscriptAnalysis({db, store, fetchImpl: async (_url, {body}) => {
      const {messages} = JSON.parse(body);
      const input = JSON.parse(messages[1].content);
      if (input.fields) {
        compressionRequests++;
        assert.equal(input.fields[0].actual, 1800);
        return reply({fields: [{path: 'summary', text: '補正済みの要約'}]});
      }
      assert.ok(input.summaries, 'saved transcript segment must not be requested');
      if (++mergeRequests === 1) return Response.json({choices: [
        {finish_reason: 'length', message: {content: '{"summary":"'}}]});
      return reply({summary: '要'.repeat(mergeRequests === 2 ? 1800 : 200)});
    }});
    const job = service.start(id, {mode: 'subtitle', structured: true, transcriptId}, 'ja');
    const plan = planTranscript(db, id, transcriptId, 'subtitle', config);
    assert.equal(plan.parts.length, count);
    const insert = db.prepare('INSERT INTO transcript_job_parts (job_id, part, digest) VALUES (?, ?, ?)');
    for (const [index, part] of plan.parts.entries()) {
      insert.run(job, index, JSON.stringify({summary: `区間 ${index} ${'話'.repeat(220)}`,
        topics: [{title: `話題 ${index}`, description: '説明', confidence: 0.9, cues: [part.captions[0].seq]}],
        sentiment: [], disputes: [], highlights: []}));
    }
    await service.running.get(job).task;
    const done = service.list(id)[0];
    assert.equal(done.status, 'complete', JSON.stringify(done.failure));
    assert.equal(done.completed, count);
    assert.equal(compressionRequests, 1);
    assert.equal(done.usage.recovery.compressions, 1);
    const firstMerge = db.prepare('SELECT digest FROM transcript_job_parts WHERE job_id = ? AND part = 1000000').get(job);
    assert.equal(JSON.parse(firstMerge.digest).summary, '補正済みの要約');
    assert.equal(done.usage.requests, mergeRequests + compressionRequests);
    assert.ok(done.usage.requests < count);
    const report = speechReport(db, id).report;
    assert.ok(report.topics.some(topic => topic.refs[0].seq > count * 0.5));
  });
}
