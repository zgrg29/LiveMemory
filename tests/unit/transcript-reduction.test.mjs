import assert from 'node:assert/strict';
import test from 'node:test';
import {legacySummaryInputs, reduceSpeechSummaries, selectSpeechSections} from '../../src/transcripts/reduction.mjs';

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
  assert.deepEqual(modules.topics.map(item => item.cues), [[1], [2], [3], [4]]);
  assert.equal(progress.modulesCompleted, 4);
});
