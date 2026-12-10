import test from 'node:test';
import assert from 'node:assert/strict';
import {structuredResponse} from '../../src/transcripts/response.mjs';

const valid = () => Response.json({
  choices: [{finish_reason: 'stop', message: {content: '{"summary":"finished"}'}}],
  usage: {prompt_tokens: 10, completion_tokens: 5}
});

function run(fetchImpl, controller = new AbortController(), progress = {retries: 0}) {
  const attempts = [];
  const replies = [];
  const promise = structuredResponse({
    provider: {providerId: 'custom', baseUrl: 'https://example.com/v1', modelId: 'fixture',
      apiKey: 'fixture'},
    request: {fetchImpl, timeoutMs: 30, signal: controller.signal, messages: [
      {role: 'system', content: 'Reply with JSON'}, {role: 'user', content: 'Fixture'}
    ]},
    validate: value => value,
    progress,
    recordAttempt(attempt, response) {
      if (!response) {
        attempts.push(attempt);
        if (attempt) progress.retries++;
      } else replies.push(response.usage);
    }
  });
  return {promise, attempts, replies, progress};
}

for (const failures of [0, 4, 5, 6]) {
  test(`speech retries transient errors up to five times (${failures} simulated failures)`, async () => {
    let calls = 0;
    const {promise, attempts, replies} = run(async () =>
      calls++ < failures ? new Response(null, {status: 503, headers: {'Retry-After': '0'}}) : valid());
    if (failures === 6) await assert.rejects(promise, {status: 503});
    else {
      assert.equal((await promise).summary, 'finished');
      assert.equal(replies.at(-1).outputTokens, 5);
    }
    assert.equal(calls, Math.min(failures + 1, 6));
    assert.equal(attempts.length, calls);
  });
}

test('speech repair shares the transport retry budget and records usage from invalid JSON', async () => {
  let calls = 0;
  const {promise, attempts, replies} = run(async (_url, options) => {
    calls++;
    if (calls <= 4) return new Response(null, {status: 429, headers: {'Retry-After': '0'}});
    if (calls === 5) return Response.json({
      choices: [{finish_reason: 'stop', message: {content: 'invalid JSON'}}],
      usage: {prompt_tokens: 10, completion_tokens: 2}
    });
    assert.match(JSON.parse(options.body).messages.at(-1).content, /corrected JSON/);
    return valid();
  });
  assert.equal((await promise).summary, 'finished');
  assert.equal(attempts.length, 6);
  assert.deepEqual(replies.filter(Boolean).map(usage => usage.outputTokens), [2, 5]);
});

test('speech honors Retry-After and can be canceled while waiting', async () => {
  const controller = new AbortController();
  const progress = {retries: 0};
  const started = Date.now();
  const {promise, attempts} = run(async () => {
    setImmediate(() => controller.abort());
    return new Response(null, {status: 429, headers: {'Retry-After': '2'}});
  }, controller, progress);
  await assert.rejects(promise);
  assert.ok(progress.retry.at >= started + 2000);
  assert.deepEqual(attempts, [0]);
});

test('speech stops immediately when a provider reports exhausted quota', async () => {
  const {promise, attempts} = run(async () => Response.json({error: {code: 'insufficient_quota'}}, {status: 429}));
  await assert.rejects(promise, {status: 429});
  assert.deepEqual(attempts, [0]);
});

test('speech retries an unanswered time-out once', async () => {
  let calls = 0;
  const ref = setInterval(() => {}, 100);
  try {
    const {promise, attempts} = run(async (_url, {signal}) => {
      if (calls++) return valid();
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), {once: true}));
    });
    assert.equal((await promise).summary, 'finished');
    assert.deepEqual(attempts, [0, 1]);
  } finally {
    clearInterval(ref);
  }
});
