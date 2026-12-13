import assert from 'node:assert/strict';
import test from 'node:test';
import {legacySummaryInputs, reduceSpeechSummaries, selectSpeechSections} from '../../src/transcripts/reduction.mjs';
import {normalizeSpeech, retainSupportedAssociations, validateSpeech} from '../../src/transcripts/knowledge.mjs';
import {projectReportTimeline} from '../../src/transcripts/timeline.mjs';

const provider = {providerId: 'deepseek', modelId: 'deepseek-flash', baseUrl: 'https://api.deepseek.com'};
const answer = summary => Response.json({
  choices: [{finish_reason: 'stop', message: {content: JSON.stringify({summary})}}]
});

for (const size of [60, 136, 300, 600, 1000]) {
  test(`speech summary reduction is bounded and resumable for ${size} segments`, async () => {
    const cache = new Map();
    const seen = new Set();
    const summaries = Array.from({length: size}, (_, i) => `${i}: ${'話題'.repeat(95)}`);
    let calls = 0;
    let interrupted = false;
    let attempts = 0;
    const run = async controller => {
      const progress = {retries: 0};
      const summary = await reduceSpeechSummaries({summaries, budget: 5992, provider, locale: 'ja',
        progress, location: {}, read: key => cache.get(key), write: (key, value) => cache.set(key, value),
        recordAttempt: (attempt, response) => {
          if (!response) progress.retries += attempt;
        },
        request: {apiKey: 'fixture', signal: controller.signal, responseFormat: 'json_object',
          fetchImpl: async (_url, {body}) => {
            const request = JSON.parse(body);
            const message = request.messages[1].content;
            const inputs = JSON.parse(message).summaries;
            assert.ok(Buffer.byteLength(message) <= 4800);
            assert.ok(inputs.length >= 2 && inputs.length <= 8);
            const count = ++attempts;
            if (count === 3) {
              interrupted = true;
              controller.abort();
              throw controller.signal.reason;
            }
            assert.ok(!seen.has(message), 'reused nodes do not send another request');
            seen.add(message);
            return answer(`統合要約 ${++calls}`);
          }}});
      return {summary, progress};
    };
    await assert.rejects(run(new AbortController()), {name: 'AbortError'});
    assert.ok(interrupted);
    assert.equal(cache.size, 2);
    const {summary, progress} = await run(new AbortController());
    assert.match(summary, /^統合要約/);
    assert.equal(progress.mergeCompleted, progress.mergeTotal);
    assert.ok(progress.level > 1);
    assert.ok(calls < size);
    assert.equal(cache.size, calls);
    await run(new AbortController());
    assert.equal(cache.size, calls);
  });
}

test('legacy summaries require child evidence and report assembly retains distinct topics across the session', () => {
  const leaf = (cue, confidence) => ({summary: `片段 ${cue}`, topics: [
    {title: `話題 ${cue}`, description: `説明 ${cue}`, confidence, cues: [cue]}
  ], sentiment: [], disputes: [], highlights: []});
  const leaves = [leaf(1, 0.98), leaf(2, 0.99), leaf(3, 0.50), leaf(4, 0.60)];
  const captions = leaves.map((_, i) => ({seq: i + 1, startMs: i * 1000, endMs: (i + 1) * 1000}));
  const read = value => key => key === 4 ? JSON.stringify(value) : undefined;
  assert.equal(legacySummaryInputs(leaves, 2000, read(leaf(5, 1))).reused, 0);
  assert.equal(legacySummaryInputs(leaves, 2000, read(leaf(4, 1))).reused, 1);
  const progress = {modulesCompleted: 0};
  const duplicate = {...leaves[1], topics: [{...leaves[1].topics[0], cues: [1], confidence: 0.4}]};
  const modules = selectSpeechSections([...leaves, duplicate], captions, progress);
  assert.deepEqual(modules.topics.map(item => item.cues), [[1, 2], [1], [3], [4]]);
  assert.equal(progress.modulesCompleted, 4);
});

test('a summary node splits and persists both children when the targeted compression fails', async () => {
  const cache = new Map();
  const progress = {retries: 0};
  let calls = 0;
  const run = () => reduceSpeechSummaries({
    summaries: Array.from({length: 6}, (_, i) => `${i}: ${'x'.repeat(650)}`),
    budget: 4800, provider, locale: 'en', progress, location: {},
    read: key => cache.get(key), write: (key, value) => cache.set(key, value),
    recordAttempt: () => {},
    request: {apiKey: 'fixture', signal: new AbortController().signal, responseFormat: 'json_object',
      fetchImpl: async (_url, {body}) => {
        const input = JSON.parse(JSON.parse(body).messages[1].content);
        calls++;
        if (input.fields) return answer('Bad field envelope');
        if (input.summaries.length === 6) return answer('x'.repeat(4100));
        return answer(input.summaries.length === 3 ? 'Verified child' : 'Rejoined summary');
      }}
  });
  assert.equal(await run(), 'Rejoined summary');
  assert.equal(progress.recovery.splits, 1);
  assert.equal(calls, 5);
  assert.equal(await run(), 'Rejoined summary');
  assert.equal(calls, 5);
});

test('a non-converging level can assemble an intact final summary without another request', async () => {
  const summaries = ['朝'.repeat(1290), '夜'.repeat(1290)];
  const summary = await reduceSpeechSummaries({
    summaries, budget: 5992, provider, locale: 'ja', progress: {}, location: {},
    read: () => undefined, write: () => assert.fail('no AI node was generated'),
    recordAttempt: () => assert.fail('local assembly must not send a request'),
    request: {signal: new AbortController().signal}
  });
  assert.equal(summary, summaries.join('\n\n'));
});

test('speech assembly merges nearby equivalent claims with their details and keeps a later recurrence', () => {
  const item = (seq, title, detail) => ({title, description: 'The speaker announced a change.',
    cues: [seq], keyPoints: [detail], confidence: 0.8});
  const leaves = [item(1, 'Schedule change', 'The original date was Friday.'),
    item(2, 'Schedule change!', 'The new date is Saturday.'),
    item(3, 'Schedule change', 'A separate announcement revisited the schedule.')]
    .map(topic => ({topics: [topic], highlights: [], sentiment: [], disputes: []}));
  const bounds = [0, 20_000, 400_000].map((startMs, index) =>
    ({seq: index + 1, startMs, endMs: startMs + 1000}));
  const {topics} = selectSpeechSections(leaves, bounds, {modulesCompleted: 0});
  assert.deepEqual(topics.map(topic => topic.cues), [[1, 2], [3]]);
  assert.deepEqual(topics[0].keyPoints, leaves.slice(0, 2).flatMap(leaf => leaf.topics[0].keyPoints));
});

test('fusion keeps supported associations when another candidate has excessive or one-source refs', () => {
  const candidates = {topics: [{id: 1, source: 'speech'}, {id: 2, source: 'chat'}, {id: 3, source: 'speech'}],
    sentiment: [], disputes: [], highlights: []};
  const association = cues => ({title: 'Shared subject', description: 'Two related observations', confidence: 0.8, cues});
  for (const unsupported of [[3], [1, 2, 3, 4, 5], [3, 2]]) {
    const result = retainSupportedAssociations({summary: 'Two sources', topics: [association([1, 2]), association(unsupported)],
      sentiment: [], disputes: [], highlights: []}, candidates);
    assert.deepEqual(result.topics.map(item => item.cues), [[1, 2]]);
  }
});

test('speech accepts a single supported observation and rejects a label or unknown cue', () => {
  const observation = {title: 'Surprise', description: 'The speaker expressed surprise.', confidence: 0.8, cues: [1]};
  const normalize = sentiment => normalizeSpeech({summary: 'One observation', sentiment});
  const known = new Set([1]);
  assert.deepEqual(validateSpeech(normalize(observation), known).sentiment, [observation]);
  assert.throws(() => validateSpeech(normalize('surprise'), known), {code: 'AUTO_SCHEMA_INVALID'});
  assert.throws(() => validateSpeech(normalize({...observation, cues: [2]}), known), {code: 'AUTO_SCHEMA_INVALID'});
});

test('timeline preserves captured clocks and never links estimated chat times', () => {
  const zero = Date.UTC(2026, 11, 5, 23, 59, 59);
  const speech = {mediaStartMs: 1500, mediaEndMs: 1900, refs: [{mediaMs: 1500}]};
  const chat = {startedAt: zero + 4200, refs: [{occurredAt: zero + 4200, receivedAt: zero + 5200}]};
  const receivedOnly = {refs: [{occurredAt: zero + 5000, receivedAt: zero + 5000}]};
  const beforeMedia = {refs: [{occurredAt: zero - 5000, receivedAt: zero + 5000}]};
  const report = {topics: [speech, chat, receivedOnly, beforeMedia]};
  const playbackUrl = (source, ms) => `https://fixture.example/${source}/${ms}`;
  projectReportTimeline(report, {zero: zero - 10_000, source: 'archiveCandidate', trackSource: 'native'}, 9000, playbackUrl);
  assert.equal(chat.estimatedMediaStartMs, undefined);
  assert.equal(speech.estimatedUtcStartMs, undefined);
  assert.equal(speech.playbackUrl, 'https://fixture.example/native/1500');
  assert.equal(speech.refs[0].playbackUrl, speech.playbackUrl);
  projectReportTimeline(report, {zero, source: 'userVerified', uncertainty: 1000, trackSource: 'native'}, 9000, playbackUrl);
  assert.equal(speech.estimatedUtcStartMs, zero + 1500);
  assert.equal(speech.refs[0].estimatedUtcMs, zero + 1500);
  assert.equal(chat.estimatedMediaStartMs, 4200);
  assert.equal(chat.refs[0].occurredAt, zero + 4200);
  assert.equal(chat.refs[0].uncertaintyMs, 1000);
  assert.equal(chat.playbackUrl, undefined);
  assert.equal(receivedOnly.refs[0].estimatedMediaMs, undefined);
  assert.equal(beforeMedia.refs[0].estimatedMediaMs, undefined);
});
