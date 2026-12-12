import assert from 'node:assert/strict';
import test from 'node:test';
import {openDatabase} from '../../src/storage/database/connection.mjs';
import {migrate} from '../../src/storage/database/migrations/index.mjs';
import {addBroadcaster, seedSession} from '../helpers/ai-fixtures.mjs';
import {planTranscript, TranscriptAnalysis} from '../../src/transcripts/analysis.mjs';
import {saveLocalSubtitles} from '../../src/transcripts/store.mjs';
import {speechReport} from '../../src/transcripts/knowledge.mjs';

const config = {id: 'fixture', providerId: 'deepseek', modelId: 'deepseek-flash', protocol: 'openai',
  baseUrl: 'https://api.deepseek.com', contextLength: 7000, supportsStructuredOutputs: false};
const store = {getDefault: () => config, get: () => config, secret: () => 'fixture'};
const sizes = [10, 41, 60, 103, 136, 197, 300, 600, 1000];
const scenarios = ['normal', 'mild intermediate length', 'severe intermediate length', 'higher level length',
  'final length', 'failed compression and split', 'repeated length', 'invalid JSON', 'truncated output', 'invalid evidence',
  '429', '503', 'timeout', 'cancel', 'restart', 'historical continuation', 'budget exhausted'];

function fixtureVtt(count) {
  const stamp = time => [Math.floor(time / 3600), Math.floor(time / 60) % 60, time % 60]
    .map(value => String(value).padStart(2, '0')).join(':') + '.000';
  return Array.from({length: count}, (_, index) => {
    const time = index * 20;
    return `${stamp(time)} --> ${stamp(time + 1)}\n${'a'.repeat(3900)}`;
  }).join('\n\n');
}

function speechPart(index, cue, size = 245) {
  return {summary: `区間 ${index} ${'話'.repeat(size)}`, topics: [
    {title: `話題 ${index}`, description: '確認された説明', confidence: 0.9, cues: [cue]}
  ], sentiment: [], disputes: [], highlights: []};
}

function reply(content, finish = 'stop') {
  return Response.json({choices: [{finish_reason: finish,
    message: {content: typeof content === 'string' ? content : JSON.stringify(content)}}],
  usage: {prompt_tokens: 128, completion_tokens: 64}});
}

async function runScenario(count, scenario) {
  const db = openDatabase({memory: true});
  try {
    migrate(db);
    addBroadcaster(db);
    const {id} = seedSession(db, {simulated: false, roomId: 'abcdefghijk'});
    const [{id: transcriptId}] = saveLocalSubtitles(db, id, {text: fixtureVtt(count), language: 'ja'});
    let jobId;
    let service;
    let fault = false;
    let continuing = false;
    let requests = 0;
    let compression = 0;
    let segments = 0;
    const inputs = new Set();
    const fetchImpl = async (_url, {body}) => {
      requests++;
      const {messages} = JSON.parse(body);
      const input = JSON.parse(messages[1].content);
      if (input.fields) {
        compression++;
        if (scenario === 'failed compression and split') return reply({fields: []});
        if (scenario === 'repeated length') return reply({fields: [{path: 'summary', text: '話'.repeat(3600)}]});
        return reply({fields: input.fields.map(({path}) => ({path, text: '調整された要約'}))});
      }
      if (input.captions) {
        assert.equal(scenario, 'invalid evidence', 'validated segment unexpectedly sent to the provider');
        segments++;
        return reply(speechPart(0, segments === 1 ? count + 1 : input.captions[0].seq));
      }
      const progress = service.running.get(jobId).progress;
      const final = progress.summaryKind === 'final';
      if (scenario === 'cancel' && !fault) {
        fault = true;
        setImmediate(() => service.cancel(id, jobId));
        return new Response(null, {status: 429, headers: {'Retry-After': '2'}});
      }
      if (scenario === 'restart' && !continuing && inputs.size === 2) {
        fault = true;
        service.cancel(id, jobId);
        return reply({summary: 'Canceled fixture'});
      }
      if (scenario === 'historical continuation' && !continuing && inputs.size === 2) {
        fault = true;
        return new Response(null, {status: 401});
      }
      if (!fault && !final && scenario === 'mild intermediate length') {
        fault = true;
        return reply({summary: '話'.repeat(1050)});
      }
      if (!fault && !final && ['severe intermediate length', 'failed compression and split', 'repeated length'].includes(scenario)) {
        fault = true;
        return reply({summary: '話'.repeat(3600)});
      }
      if (!fault && !final && progress.level > 1 && scenario === 'higher level length') {
        fault = true;
        return reply({summary: '話'.repeat(3600)});
      }
      if (!fault && final && scenario === 'final length') {
        fault = true;
        return reply({summary: '話'.repeat(3600)});
      }
      if (!fault && ['invalid JSON', 'truncated output', '429', '503', 'timeout'].includes(scenario)) {
        fault = true;
        if (scenario === 'invalid JSON') return reply('invalid JSON');
        if (scenario === 'truncated output') return reply('{"summary":"', 'length');
        if (scenario === 'timeout') throw new DOMException('Fixture header timeout', 'TimeoutError');
        return new Response(null, {status: Number(scenario), headers: {'Retry-After': '0'}});
      }
      const fingerprint = messages[1].content;
      assert.ok(!inputs.has(fingerprint), 'cached verified node requested again');
      inputs.add(fingerprint);
      return reply({summary: `要約 ${requests}${scenario === 'higher level length' && progress.level === 1 ? '話'.repeat(445) : ''}`});
    };
    service = new TranscriptAnalysis({db, store, fetchImpl});
    jobId = service.start(id, {mode: 'subtitle', structured: true, transcriptId}, 'ja');
    const plan = planTranscript(db, id, transcriptId, 'subtitle', config);
    assert.equal(plan.parts.length, count);
    const insert = db.prepare('INSERT INTO transcript_job_parts (job_id, part, digest) VALUES (?, ?, ?)');
    for (const [index, part] of plan.parts.entries()) {
      const cue = index === 0 && scenario === 'invalid evidence' ? count + 1 : part.captions[0].seq;
      insert.run(jobId, index, JSON.stringify(speechPart(index, cue, scenario === 'higher level length' ? 620 : 245)));
    }
    if (scenario === 'budget exhausted') {
      insert.run(jobId, -4, JSON.stringify({requests: count * 2 + 16, retries: 0, unknownUsageRequests: 0}));
    }
    await service.running.get(jobId).task;
    const first = service.list(id)[0];
    if (scenario === 'cancel' || scenario === 'budget exhausted') {
      assert.equal(first.status, scenario === 'cancel' ? 'cancelled' : 'failed');
      assert.equal(requests, scenario === 'cancel' ? 1 : 0);
      assert.equal(speechReport(db, id), null);
      return {first: false, complete: false, requests, retryRequests: 0, tokens: 0};
    }
    if (scenario === 'restart' || scenario === 'historical continuation') {
      assert.equal(first.status, scenario === 'restart' ? 'cancelled' : 'failed');
      assert.ok(first.preview.topics.length);
      continuing = true;
      if (scenario === 'restart') {
        db.prepare("UPDATE transcript_jobs SET status='running' WHERE id=?").run(jobId);
        service = new TranscriptAnalysis({db, store, fetchImpl});
        assert.equal(service.resumeInterrupted(), 1);
      } else {
        assert.equal(service.start(id, {jobId}, 'en'), jobId);
      }
      await service.running.get(jobId).task;
    }
    const final = service.list(id)[0];
    assert.equal(final.status, 'complete', JSON.stringify(final.failure));
    assert.equal(final.locale, 'ja');
    assert.equal(final.completed, count);
    assert.equal(final.usage.requests, requests);
    assert.ok(requests <= count * 2 + 16);
    assert.equal(segments, scenario === 'invalid evidence' ? 2 : 0);
    assert.ok(scenario === 'normal' || scenario === 'invalid evidence' || fault, 'fault injection was not reached');
    if (scenario.endsWith('length') || scenario === 'failed compression and split') {
      assert.equal(compression, scenario === 'mild intermediate length' ? 0 : 1);
    }
    if (scenario === 'failed compression and split' || scenario === 'repeated length') {
      assert.ok(final.usage.recovery.splits > 0);
    }
    const {report} = speechReport(db, id);
    assert.ok(report.topics.some(topic => topic.refs[0].seq > count * 0.5));
    assert.ok(report.topics.every(topic => topic.refs.every(ref => ref.available)));
    return {first: first.status === 'complete', complete: true, requests, retryRequests: final.usage.retries,
      tokens: final.usage.inputTokens + final.usage.outputTokens};
  } finally {
    db.close();
  }
}

for (const count of sizes) {
  test(`speech task pressure matrix for ${count} saved segments`, async t => {
    const results = [];
    for (const scenario of scenarios) {
      await t.test(scenario, async () => results.push(await runScenario(count, scenario)));
    }
    const totals = {count, scenarios: results.length, initial: results.filter(r => r.first).length,
      complete: results.filter(r => r.complete).length};
    for (const key of ['requests', 'retryRequests', 'tokens']) {
      totals[key] = results.reduce((sum, result) => sum + result[key], 0);
    }
    t.diagnostic(JSON.stringify(totals));
  });
}
