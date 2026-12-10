import test from 'node:test';
import assert from 'node:assert/strict';
import {createTempDir} from '../helpers/temp-dir.mjs';
import {startServer} from '../../src/server/index.mjs';
import {addBroadcaster, seedSession, T0} from '../helpers/ai-fixtures.mjs';
import {saveLocalSubtitles} from '../../src/transcripts/store.mjs';

function sessionAnswer() {
  return JSON.stringify({
    session_topics: {
      summary: 'API session summary',
      topics: [],
      sentiment: [],
      disputes: [],
      highlights: []
    }
  });
}

test('the HTTP analysis flow produces the current joint report in all three source orders', async (t) => {
  const temp = createTempDir();
  const calls = [];
  const knowledge = {summary: 'Voice account', topics: [], sentiment: [], disputes: [], highlights: []};
  const server = await startServer({auth: false, dataDir: temp.dir, port: 0, systemLocale: 'en',
    auto: {fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      const prompt = body.messages[0].content;
      const stage = prompt.includes('Synthesize both sources') ? 'fusion'
        : prompt.includes('Subtitle track language') ? 'speech' : 'chat';
      calls.push(stage);
      return Response.json({choices: [{message: {
        content: stage === 'chat' ? sessionAnswer() : JSON.stringify(stage === 'fusion'
          ? {...knowledge, summary: 'Combined account'} : knowledge)
      }, finish_reason: 'stop'}]});
    }}
  });
  t.after(async () => {await server.close(); temp.cleanup();});
  addBroadcaster(server.db);
  const config = server.providerConfigStore.create({
    providerId: 'custom', regionId: 'custom', baseUrl: 'https://example.com/v1',
    modelId: 'fixture', apiKey: 'test-key', contextLength: 24000
  });
  server.providerConfigStore.recordTest(config.id, {status: 'passed', capabilities: {
    network: true, auth: true, text: true, json: true, session: true
  }});
  const get = path => fetch(new URL(path, server.url)).then(async response => {
    assert.equal(response.status, 200);
    return response.json();
  });
  const post = async (path, payload) => {
    const response = await fetch(new URL(path, server.url), {method: 'POST',
      headers: {'content-type': 'application/json'}, body: JSON.stringify(payload)});
    const body = await response.json();
    assert.equal(response.status, 202, JSON.stringify(body));
  };
  const memory = () => [
    server.db.prepare('SELECT * FROM viewer_memories').all(),
    server.db.prepare('SELECT * FROM memory_jobs').all()
  ];
  const initialMemory = memory();
  for (const [index, [actions, expected]] of [
    [[[1, 0], [0, 1]], ['chat', 'speech', 'fusion']],
    [[[0, 1], [1, 0]], ['speech', 'chat', 'fusion']],
    [[[1, 1]], ['chat', 'speech', 'fusion']]
  ].entries()) {
    const {id} = seedSession(server.db, {id: `ses_source_order_${index}`, messageCount: 4, viewerCount: 2,
      roomId: 'abcdefghijk', simulated: false});
    saveLocalSubtitles(server.db, id, {text: 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nA speaker', language: 'en'});
    const transcripts = `api/sessions/${id}/transcripts`;
    const report = () => get(`api/ai/sessions/${id}/report`);
    calls.length = 0;
    for (const [chat, speech] of actions) {
      const plan = await get(`${transcripts}/plan?chat=${chat}&speech=${speech}`);
      if (plan.analyzeChat) {
        await post('api/ai/analyze/run', {sessionId: id, configId: config.id, locale: 'en',
          mode: 'session', consent: true, unifiedSpeech: plan.update ? {} : null});
        await server.analysisRunner.active.get(id)?.promise;
      } else if (plan.update) {
        await post(`${transcripts}/analyze`, {mode: 'subtitle', structured: true,
          transcriptId: plan.transcriptId, configId: config.id, locale: 'en'});
      }
      await Promise.all([...server.transcriptAnalysis.running.values()].map(job => job.task));
      if (actions.length === 2 && calls.length === 1) {
        const only = await report();
        assert.equal(only.readingSources.chat, Boolean(chat));
        assert.equal(Boolean(only.readingSources.voice), Boolean(speech));
        assert.equal(only.readingSources.combined, null);
      }
    }
    assert.deepEqual(calls, expected);
    const current = await report();
    assert.ok(current.speech.chatResultId);
    assert.equal(current.readingSources.chat, true);
    assert.equal(current.report.summary, 'API session summary');
    assert.equal(current.readingSources.voice.report.summary, 'Voice account');
    assert.equal(current.readingSources.voice.chatResultId, null);
    assert.equal(current.readingSources.combined.report.summary, 'Combined account');
    assert.equal(current.readingSources.combined.id, current.speech.id);
    assert.equal(current.readingSources.pendingFusion, false);
    assert.deepEqual(calls, expected);
    assert.equal(current.speech.chatResultId, current.result.id);
    assert.equal((await get(transcripts)).currentReportId, current.speech.id);
    assert.equal((await get(`${transcripts}/plan?chat=1&speech=1`)).update, false);
    assert.deepEqual(memory(), initialMemory);
  }
});

test('paid verified runner can update memory without replacing the session report', async (t) => {
  const temp = createTempDir();
  const server = await startServer({auth: false,
    dataDir: temp.dir,
    port: 0,
    systemLocale: 'en',
    auto: {
      fetchImpl: async (url, options) => {
        const body = JSON.parse(options.body);
        const text = body.messages.map((message) => message.content).join('\n');
        if (text.includes('AUTOMATIC MEMORY CONTRACT')) {
          const refs = [...new Set([...text.matchAll(/"ref":(\d+)/g)].map((match) => Number(match[1])))];
          return Response.json({
            model: body.model,
            choices: [{
              message: {
                content: JSON.stringify({
                  viewers: refs.map((ref) => ({ref, memory: {no_new_information: true, operations: []}}))
                })
              },
              finish_reason: 'stop'
            }],
            usage: {prompt_tokens: 100, completion_tokens: 30, total_tokens: 130}
          });
        }
        return Response.json({
          model: body.model,
          choices: [{message: {content: sessionAnswer({messages: body.messages})}, finish_reason: 'stop'}],
          usage: {prompt_tokens: 100, completion_tokens: 20, total_tokens: 120}
        });
      }
    }
  });
  t.after(async () => {
    await server.close();
    temp.cleanup();
  });
  addBroadcaster(server.db);
  const session = seedSession(server.db, {id: 'ses_v13_memory_api', messageCount: 6, viewerCount: 2, startedAt: T0});
  const config = server.providerConfigStore.create({
    providerId: 'custom',
    regionId: 'custom',
    baseUrl: 'https://example.com/v1',
    modelId: 'paid-model',
    apiKey: 'test-key',
    pricingStatus: 'paid',
    pricing: {inputPerMillion: 1, outputPerMillion: 2, currency: 'USD'}
  });
  server.providerConfigStore.recordTest(config.id, {
    status: 'passed',
    capabilities: {
      network: true, auth: true, text: true, json: true,
      session: true, memory: true, testedAt: new Date().toISOString()
    },
    stages: {}
  });
  // One HTTP click with `mode: both` must run session then memory. This is the
  // path the console uses; a previous mapping treated `both` as session-only.
  const started = await fetch(`${server.url}api/ai/analyze/run`, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({
      sessionId: session.id,
      mode: 'both',
      configId: config.id,
      locale: 'en',
      consent: true,
      confirmBilling: true,
      optInMemory: true,
      budget: {amount: 10, currency: 'USD'}
    })
  });
  const startedText = await started.text();
  assert.equal(started.status, 202, startedText);
  const startedBody = JSON.parse(startedText);
  assert.equal(startedBody.mode, 'combined');
  for (let index = 0; index < 200; index += 1) {
    if (server.analysisRunner.getStatus(session.id).status === 'complete') break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const status = server.analysisRunner.getStatus(session.id);
  assert.equal(status.status, 'complete', JSON.stringify(status));
  assert.equal(status.memoryDone, true);
  assert.ok(status.sessionJobId);
  assert.ok(status.memoryJobId);
  assert.equal(status.memoryJob.memoryCoverage.covered, 2);

  const report = await fetch(`${server.url}api/ai/sessions/${encodeURIComponent(session.id)}/report`).then((response) => response.json());
  assert.equal(report.mode, 'single');
  assert.equal(report.report.summary, 'API session summary');
  assert.equal(report.longTermProfiles.count, 2);
  assert.equal(report.longTermProfiles.items.length, 2);
});

test('a broadcast with no identifiable viewers keeps its session report and skips memory clearly', async (t) => {
  const temp = createTempDir();
  const server = await startServer({auth: false,
    dataDir: temp.dir,
    port: 0,
    systemLocale: 'en',
    auto: {
      fetchImpl: async (url, options) => {
        const body = JSON.parse(options.body);
        return Response.json({
          model: body.model,
          choices: [{message: {content: sessionAnswer()}, finish_reason: 'stop'}],
          usage: {prompt_tokens: 10, completion_tokens: 5, total_tokens: 15}
        });
      }
    }
  });
  t.after(async () => {
    await server.close();
    temp.cleanup();
  });
  addBroadcaster(server.db);
  const session = seedSession(server.db, {
    id: 'ses_v131_no_viewers',
    messageCount: 4,
    viewerCount: 0,
    startedAt: T0
  });
  const config = server.providerConfigStore.create({
    providerId: 'custom',
    regionId: 'custom',
    baseUrl: 'https://example.com/v1',
    modelId: 'paid-model',
    apiKey: 'test-key',
    pricingStatus: 'paid',
    pricing: {inputPerMillion: 1, outputPerMillion: 2, currency: 'USD'}
  });
  server.providerConfigStore.recordTest(config.id, {
    status: 'passed',
    capabilities: {network: true, auth: true, text: true, json: true, session: true, memory: true}
  });
  await server.analysisRunner.start({
    sessionId: session.id,
    locale: 'en',
    mode: 'both',
    configId: config.id,
    consent: true,
    confirmBilling: true,
    optInMemory: true
  });
  for (let index = 0; index < 200; index += 1) {
    if (server.analysisRunner.getStatus(session.id).status === 'complete') break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const status = server.analysisRunner.getStatus(session.id);
  assert.equal(status.status, 'complete', JSON.stringify(status));
  assert.equal(status.sessionReportDone, true);
  assert.equal(status.memorySkipped, true);
  assert.equal(status.memorySkipReason, 'ANALYSIS_MEMORY_NO_VIEWERS');
  assert.equal(status.memoryJobId, null);
  const report = await fetch(`${server.url}api/ai/sessions/${encodeURIComponent(session.id)}/report`).then((response) => response.json());
  assert.equal(report.mode, 'single');
  assert.equal(report.report.summary, 'API session summary');
  assert.equal(server.db.prepare('SELECT COUNT(*) AS n FROM viewer_memories').get().n, 0);

  await server.analysisRunner.start({
    sessionId: session.id,
    locale: 'en',
    mode: 'memory',
    configId: config.id,
    consent: true,
    confirmBilling: true,
    optInMemory: true
  });
  for (let index = 0; index < 200; index += 1) {
    if (server.analysisRunner.getStatus(session.id).status === 'failed') break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const failed = server.analysisRunner.getStatus(session.id);
  assert.equal(failed.status, 'failed', JSON.stringify(failed));
  assert.equal(failed.error.code, 'ANALYSIS_MEMORY_NO_VIEWERS');
});

test('a stale per-task budget field is ignored and never blocks analysis', async (t) => {
  const temp = createTempDir();
  let calls = 0;
  const server = await startServer({auth: false,
    dataDir: temp.dir,
    port: 0,
    systemLocale: 'en',
    auto: {
      fetchImpl: async () => {
        calls += 1;
        return Response.json({choices: [{message: {content: '{}'}, finish_reason: 'stop'}]});
      }
    }
  });
  t.after(async () => {
    await server.close();
    temp.cleanup();
  });
  addBroadcaster(server.db);
  const session = seedSession(server.db, {id: 'ses_v13_budget', messageCount: 4, viewerCount: 2, startedAt: T0});
  const config = server.providerConfigStore.create({
    providerId: 'custom', regionId: 'custom', baseUrl: 'https://example.com/v1',
    modelId: 'paid-model', apiKey: 'test-key', pricingStatus: 'paid',
    pricing: {inputPerMillion: 1, outputPerMillion: 2, currency: 'USD'}
  });
  server.providerConfigStore.recordTest(config.id, {
    status: 'passed',
    capabilities: {network: true, auth: true, text: true, json: true, session: true, memory: true}
  });
  await server.analysisRunner.start({
    sessionId: session.id,
    locale: 'en',
    mode: 'session',
    configId: config.id,
    consent: true,
    confirmBilling: true,
    budget: {amount: 0.0000001, currency: 'USD'}
  });
  for (let index = 0; index < 100; index += 1) {
    const current = server.analysisRunner.getStatus(session.id);
    if (current.status !== 'running') break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const status = server.analysisRunner.getStatus(session.id);
  assert.ok(calls > 0, 'the request is sent; the legacy budget field has no effect');
  assert.notEqual(status.error?.code, 'ANALYSIS_BUDGET_EXCEEDED');
});

test('configured free API runner analyses only one session and saves it', async (t) => {
  const temp = createTempDir();
  const calls = [];
  const server = await startServer({auth: false,
    dataDir: temp.dir,
    port: 0,
    systemLocale: 'en',
    auto: {
      fetchImpl: async (url, options) => {
        calls.push(String(url));
        const body = JSON.parse(options.body);
        return Response.json({
          model: body.model,
          choices: [{message: {content: sessionAnswer({messages: body.messages})}, finish_reason: 'stop'}],
          usage: {prompt_tokens: 100, completion_tokens: 20, total_tokens: 120}
        });
      }
    }
  });
  t.after(async () => {
    await server.close();
    temp.cleanup();
  });
  addBroadcaster(server.db);
  const session = seedSession(server.db, {id: 'ses_v13_api', messageCount: 8, viewerCount: 2, startedAt: T0});
  const config = server.providerConfigStore.create({
    providerId: 'custom',
    regionId: 'custom',
    baseUrl: 'https://example.com/v1',
    modelId: 'free-model',
    apiKey: 'test-key',
    pricingStatus: 'api_free',
    pricing: {inputPerMillion: 0, outputPerMillion: 0, currency: 'USD'}
  });
  server.providerConfigStore.recordTest(config.id, {
    status: 'passed',
    capabilities: {
      network: true,
      auth: true,
      text: true,
      json: true,
      session: true,
      memory: false,
      testedAt: new Date().toISOString()
    },
    stages: {}
  });

  const started = await server.analysisRunner.start({
    sessionId: session.id,
    locale: 'en',
    mode: 'session',
    configId: config.id,
    consent: true
  });
  assert.equal(started.running, true);
  assert.equal(started.mode, 'session');

  for (let index = 0; index < 200; index += 1) {
    if (server.analysisRunner.getStatus(session.id).status === 'complete') break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const status = server.analysisRunner.getStatus(session.id);
  assert.equal(status.status, 'complete', JSON.stringify(status));
  assert.equal(status.sessionReportDone, true);
  assert.equal(status.memoryDone, true);
  assert.equal(status.memoryJobId, null);
  assert.ok(calls.every((url) => url.endsWith('/chat/completions')));

  const report = await fetch(`${server.url}api/ai/sessions/${encodeURIComponent(session.id)}/report`).then((response) => response.json());
  assert.equal(report.mode, 'single');
  assert.equal(report.report.summary, 'API session summary');

  const memory = await fetch(`${server.url}api/ai/analyze/run`, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({
      sessionId: session.id,
      mode: 'memory',
      configId: config.id,
      locale: 'en',
      consent: true,
      optInMemory: true
    })
  });
  assert.equal(memory.status, 409);
  const payload = await memory.json();
  assert.equal(payload.error.code, 'AI_MEMORY_CAPABILITY_REQUIRED');
});
