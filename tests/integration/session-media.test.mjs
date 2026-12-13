import assert from 'node:assert/strict';
import test from 'node:test';
import {startServer} from '../../src/server/index.mjs';
import {PlatformAdapter} from '../../src/platforms/shared/adapter.mjs';
import {createAnalysisJob} from '../../src/ai/export/job.mjs';
import {importAnalysisResult} from '../../src/ai/import/importer.mjs';
import {parseSubtitles} from '../../src/transcripts/parse.mjs';
import {requireTranscriptSession, saveSubtitleCues, transcriptError} from '../../src/transcripts/store.mjs';
import {wrapPcm} from '../../src/transcripts/whisper.mjs';
import {createTempDir} from '../helpers/temp-dir.mjs';
import {addBroadcaster, makeBatchResult, readBatchPackage, seedSession} from '../helpers/ai-fixtures.mjs';

const vtt = text => `WEBVTT\n\n00:00:01.500 --> 00:00:02.500\n${text}`;
const videoId = 'abcdefghijk';
const broadcasterId = 'bilibili:123';
const analysis = {summary: 'Archive observations', topics: [
  {title: 'Topic', description: 'The stream discusses a game.', confidence: 0.8, cues: [1]}
], sentiment: [], disputes: [], highlights: []};

function fixtureMedia({db}) {
  return {
    platform: 'bilibili',
    describe: session => ({broadcastId: session.id, archiveId: `fixture:${session.id}`, archiveCaptions: true}),
    check(source) {
      if (source.roomId === 'unavailable') throw transcriptError('TRANSCRIPT_INVALID');
      return {state: 'tracks', archiveStartCandidate: source.sessionId.endsWith('first') ? 1 : 2};
    },
    start(source, {authorized}) {
      if (!authorized) throw transcriptError('TRANSCRIPT_INVALID');
      saveSubtitleCues(db, source.sessionId, {
        source: 'fixtureNative', language: 'en', cues: parseSubtitles(vtt(source.archiveId))
      });
    }
  };
}

async function setup(t, {extraMediaAdapters = [fixtureMedia], auth = false} = {}) {
  const temp = createTempDir('session-media-');
  const calls = [];
  let recognitions = 0;
  const server = await startServer({dataDir: temp.dir, port: 0, auth, extraMediaAdapters,
    speechProviders: [{
      id: 'fixture-pcm',
      available: () => true,
      async open() {
        return {
          async recognize(pcm) {
            assert.ok(pcm.equals(Buffer.alloc(32000)));
            recognitions++;
            return {language: 'en', cues: parseSubtitles(vtt('Recognized audio'))};
          },
          async close() {}
        };
      }
    }],
    auto: {fetchImpl: async (_url, {body}) => {
      const input = JSON.parse(JSON.parse(body).messages.at(-1).content);
      calls.push(input);
      const refs = input.captions ? [1] : ['speech', 'chat'].map(source =>
        input.topics.find(item => item.source === source).ref);
      return Response.json({choices: [{finish_reason: 'stop',
        message: {content: JSON.stringify({...analysis, topics: [{...analysis.topics[0], cues: refs}]})}}]});
    }}
  });
  t.after(async () => {await server.close(); temp.cleanup();});
  addBroadcaster(server.db);
  addBroadcaster(server.db, {id: broadcasterId, platform: 'bilibili'});
  const config = server.providerConfigStore.create({providerId: 'openai', regionId: 'global',
    modelId: 'fixture', apiKey: 'test-key', contextLength: 24000});
  async function request(path, expected, {method = 'GET', body} = {}) {
    const binary = Buffer.isBuffer(body);
    const response = await fetch(new URL(path, server.url), {
      method, ...(body === undefined ? {} : {body: binary ? body : JSON.stringify(body),
        headers: {'content-type': binary ? 'application/octet-stream' : 'application/json'}})
    });
    const text = await response.text();
    assert.equal(response.status, expected, `${method} ${path}: ${text}`);
    return JSON.parse(text);
  }
  return {server, config, calls, request, recognitions: () => recognitions};
}

const transcripts = id => `/api/sessions/${id}/transcripts`;
const reportPath = id => `/api/ai/sessions/${id}/report`;
const bilibili = {platform: 'bilibili', broadcasterId, simulated: false};

test('session media scopes archive observations and tracks by recording and platform', async t => {
  const {server, request} = await setup(t);
  const {db} = server;
  const first = seedSession(db, {...bilibili, id: 'ses_first', roomId: videoId});
  const second = seedSession(db, {...bilibili, id: 'ses_second', roomId: videoId});
  const youtube = seedSession(db, {simulated: false, roomId: videoId});
  const unsupported = seedSession(db, {platform: 'twitch', simulated: false, roomId: videoId});
  const simulated = seedSession(db, {...bilibili, simulated: true, roomId: videoId});
  assert.equal(requireTranscriptSession(db, first.id).platform, 'bilibili');
  assert.throws(() => requireTranscriptSession(db, simulated.id), {code: 'TRANSCRIPT_SESSION'});
  const {sessions} = await request('/api/sessions', 200);
  assert.deepEqual(sessions.find(row => row.id === first.id).media,
    {speech: true, archiveCaptions: true, archiveAudio: false});
  assert.equal(sessions.find(row => row.id === unsupported.id).media, null);
  assert.equal(sessions.find(row => row.id === simulated.id).media, null);
  assert.equal((await request(`/api/sessions/${first.id}`, 200)).session.media.speech, true);
  assert.equal(server.sessionMedia.require(youtube.id).source.archiveId, videoId);
  for (const [session, expectedStart] of [[first, 1], [second, 2]]) {
    const path = transcripts(session.id);
    const check = await request(`${path}/check`, 200, {method: 'POST'});
    assert.equal(check.archiveStartCandidate, expectedStart);
    await request(`${path}/transfer`, 202, {method: 'POST', body: {authorized: true, kind: 'autoCaptions'}});
    assert.equal((await request(path, 200)).tracks.length, 1);
  }
  const tracks = db.prepare('SELECT session_id, cues_json FROM session_transcripts ORDER BY session_id').all();
  assert.deepEqual(tracks.map(row => [row.session_id, JSON.parse(row.cues_json)[0].text]),
    [[first.id, `fixture:${first.id}`], [second.id, `fixture:${second.id}`]]);
  assert.deepEqual(db.prepare('SELECT session_id, candidate_start FROM session_archive_observations ORDER BY session_id')
    .all().map(row => [row.session_id, row.candidate_start]), [[first.id, 1], [second.id, 2]]);
  for (const session of [unsupported, simulated]) {
    await request(transcripts(session.id), 404, {method: 'POST', body: {text: vtt('Must not save')}});
    assert.equal((await request(reportPath(session.id), 200)).readingSources, undefined);
  }
  await request(`/api/sessions/${first.id}`, 200, {method: 'DELETE', body: {confirm: true}});
  assert.equal((await request(transcripts(second.id), 200)).tracks.length, 1);
});

test('non-YouTube media reaches caption import, cached PCM recognition, voice and fusion', async t => {
  const {server, config, request, calls, recognitions} = await setup(t);
  const {db} = server;
  const session = seedSession(db, {...bilibili, roomId: 'fixture-not-a-video-id', messageCount: 3});
  const path = transcripts(session.id);
  const {tracks} = await request(path, 200, {method: 'POST', body: {text: vtt('Imported caption'), language: 'en'}});
  assert.equal(tracks[0].source, 'local');
  const audio = wrapPcm(Buffer.alloc(32000));
  for (let attempt = 0; attempt < 2; attempt++) {
    await request(`${path}/speech?engine=fixture-pcm&language=en`, 202, {method: 'POST', body: audio});
    await server.speechJobs.active?.task;
    assert.equal(server.speechJobs.state(session.id).job.status, 'complete');
  }
  assert.equal(recognitions(), 1);
  const {tracks: allTracks} = await request(path, 200);
  const voiceTrack = allTracks.find(track => track.source === 'fixture-pcm');
  assert.ok(voiceTrack);
  const input = {mode: 'subtitle', structured: true, transcriptId: voiceTrack.id, configId: config.id};
  const open = async () => {
    const {jobId} = await request(`${path}/analyze`, 202, {method: 'POST', body: input});
    await server.transcriptAnalysis.running.get(jobId)?.task;
    assert.equal(server.transcriptAnalysis.list(session.id).find(job => job.id === jobId).status, 'complete');
  };
  await open();
  const onlyVoice = (await request(reportPath(session.id), 200)).readingSources.voice;
  const topic = onlyVoice.report.topics[0];
  assert.equal(topic.mediaStartMs, 1500);
  assert.equal(topic.timeline, true);
  assert.equal(topic.playbackUrl, undefined);
  assert.equal(topic.refs[0].content, 'Recognized audio');
  const chatJob = await createAnalysisJob({db, sessionId: session.id, locale: 'en', exportsDir: server.paths.exports});
  const {manifest, messages, viewers} = readBatchPackage(server.paths.exports, chatJob.packages[0]);
  const result = makeBatchResult(manifest, messages, viewers, {viewer_profiles: []});
  importAnalysisResult({db, text: JSON.stringify(result), source: 'paste'});
  await open();
  const {readingSources} = await request(reportPath(session.id), 200);
  assert.equal(readingSources.voice.id, onlyVoice.id);
  const combined = readingSources.combined.report.topics[0];
  assert.ok(combined.refs.some(ref => ref.mediaMs === 1500 && !ref.playbackUrl));
  assert.ok(combined.refs.some(ref => Number.isFinite(ref.occurredAt)));
  assert.equal(calls.filter(input => input.captions).length, 1);
});

test('media failures leave live chat running and the YouTube adapter keeps archive and playback guards', async t => {
  const {server, config, request} = await setup(t);
  const {db} = server;
  let publish;
  class ChatFixture extends PlatformAdapter {
    async start({onEvent}) { publish = onEvent; }
  }
  const live = await server.sessionManager.startPlatform({
    platform: 'bilibili', platformRoomId: 'unavailable', roomTitle: 'Fixture',
    createAdapter: () => new ChatFixture({id: 'fixture-chat', platform: 'bilibili'})
  });
  assert.equal(live.started, true);
  const liveId = live.session.id;
  const ended = seedSession(db, {...bilibili, roomId: 'unavailable'});
  const path = transcripts(ended.id);
  await request(`${path}/check`, 400, {method: 'POST'});
  publish({platform: 'bilibili', event_type: 'chat', external_id: 'test-chat',
    viewer_uid: '123', display_name: 'Fixture', content: 'Chat continues', occurred_at: Date.now()});
  assert.equal((await request(`/api/sessions/${liveId}`, 200)).session.media, null);
  assert.equal(db.prepare('SELECT content FROM events WHERE session_id = ?').get(liveId).content, 'Chat continues');

  const invalid = seedSession(db, {simulated: false, roomId: 'invalid/id'});
  await request(`${transcripts(invalid.id)}/check`, 404, {method: 'POST'});
  const valid = seedSession(db, {simulated: false, roomId: videoId});
  await request(`${transcripts(valid.id)}/transfer`, 400, {method: 'POST', body: {kind: 'auto', authorized: false}});
  const [track] = saveSubtitleCues(db, valid.id, {
    source: 'youtubeAutomatic', language: 'en', cues: parseSubtitles(vtt('Native captions'))
  });
  const job = await request(`${transcripts(valid.id)}/analyze`, 202, {method: 'POST',
    body: {mode: 'subtitle', structured: true, transcriptId: track.id, configId: config.id}});
  await server.transcriptAnalysis.running.get(job.jobId)?.task;
  const {readingSources} = await request(reportPath(valid.id), 200);
  assert.equal(readingSources.voice.report.topics[0].refs[0].playbackUrl,
    `https://www.youtube.com/watch?v=${videoId}&t=1s`);
});

test('production registration keeps non-YouTube media closed and its endpoints authenticated', async t => {
  const {server, request} = await setup(t, {extraMediaAdapters: [], auth: null});
  const session = seedSession(server.db, {...bilibili, roomId: videoId});
  assert.equal(server.sessionMedia.resolve(requireTranscriptSession(server.db, session.id)), null);
  await request(transcripts(session.id), 401);
});
