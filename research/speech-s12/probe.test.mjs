import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync, rmdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {inspectWatchPage, inspectPlayer} from './watch.mjs';
import {inventory, projectMediaCue} from './session.mjs';

const id = 'abcdefghijk';
const archive = {
  playabilityStatus: {status: 'OK'},
  videoDetails: {videoId: id, lengthSeconds: '7890'},
  microformat: {playerMicroformatRenderer: {
    liveBroadcastDetails: {startTimestamp: '2026-01-01T00:00:00Z', endTimestamp: '2026-01-01T02:11:30Z'}
  }}
};

test('archive metadata classifies track kinds and excludes signed URLs', () => {
  const page = {...archive, captions: {playerCaptionsTracklistRenderer: {captionTracks: [
    {languageCode: 'ja', kind: 'asr', baseUrl: 'secret'},
    {languageCode: 'en', name: {simpleText: 'a {quoted} "name"'}, baseUrl: 'secret'}
  ]}}, streamingData: {adaptiveFormats: [{mimeType: 'audio/mp4', url: 'secret'}, {mimeType: 'video/mp4'}]}};
  const result = inspectWatchPage('var ytInitialPlayerResponse = ' + JSON.stringify(page) + ';{}', id);
  assert.equal(result.state, 'archive_reported');
  assert.deepEqual(result.captionTracks, [
    {language: 'ja', type: 'automatic'}, {language: 'en', type: 'non_asr_unverified'}
  ]);
  assert.equal(result.audioOnlyFormats, 1);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});

test('a missing track, a live broadcast, and an unknown response remain distinct', () => {
  assert.deepEqual(inspectPlayer(archive, id).captionTracks, []);
  assert.equal(inspectPlayer({...archive, videoDetails: {videoId: id, isLive: true}}, id).state, 'live');
  assert.equal(inspectPlayer(archive, '00000000000').state, 'id_mismatch');
  assert.equal(inspectWatchPage('consent or transient page', id).state, 'unknown_response');
  assert.equal(inspectPlayer({playabilityStatus: {status: 'LOGIN_REQUIRED'}}, id).state, 'playability_unconfirmed');
});

test('projection requires continuous media and explicit uncertainty', () => {
  const cue = {startMs: 1250, endMs: 3300};
  const anchor = {mediaZeroUtcMs: Date.UTC(2026, 0, 1), uncertaintyMs: 700, continuous: true};
  assert.deepEqual(projectMediaCue(cue, anchor), {
    confidence: 'bounded', earliestUtcMs: anchor.mediaZeroUtcMs + 550, latestUtcMs: anchor.mediaZeroUtcMs + 4000
  });
  assert.deepEqual(projectMediaCue(cue, {...anchor, continuous: false}), {confidence: 'unmapped'});
  assert.deepEqual(projectMediaCue(cue, null), {confidence: 'unmapped'});
  assert.throws(() => projectMediaCue({startMs: 2, endMs: 1}, anchor), /Invalid cue/);
});

test('local WebVTT preserves overlaps, original language, and hours', async () => {
  const {readVtt} = await import('./vtt.mjs');
  const data = 'WEBVTT\r\n\r\nNOTE sample\r\n\r\nfirst\r\n01:00:00.010 --> 01:00:02.000 align:start\r\n字幕\r\n\r\n01:00:01.000 --> 01:00:03.000\r\nCaption';
  assert.deepEqual(readVtt(data), [
    {startMs: 3600010, endMs: 3602000, text: '字幕'},
    {startMs: 3601000, endMs: 3603000, text: 'Caption'}
  ]);
  assert.throws(() => readVtt('WEBVTT\n\n00:01.000 --> 00:00.000\nInvalid'), /Invalid cue interval/);
});

test('snapshot inventory matches recorded broadcasts and returns no chat text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lm-s12-test-'));
  try {
    const path = join(dir, 'fixture.db');
    const db = new DatabaseSync(path);
    try {
      db.exec(`
        CREATE TABLE sessions (id, platform_room_id, started_at, platform_started_at,
          ended_at, status, ai_status, platform, simulated);
        CREATE TABLE events (session_id, occurred_at, received_at, event_type, content);
        INSERT INTO sessions VALUES
          ('real', 'abcdefghijk', 100, NULL, 1000, 'ended', 'imported', 'youtube', 0),
          ('other', 'abcdefghijk', 120, NULL, 2000, 'ended', 'none', 'twitch', 0),
          ('simulated', 'abcdefghijk', 150, NULL, 3000, 'ended', 'none', 'youtube', 1);
        INSERT INTO events VALUES
          ('real', 30, 110, 'chat', 'private source text'),
          ('real', 300, 310, 'chat', NULL),
          ('real', 100, 400, 'gift', 'excluded'),
          ('other', 20, 120, 'chat', 'excluded');
      `);
    } finally {
      db.close();
    }
    const rows = inventory(path);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].videoId, id);
    assert.deepEqual({...rows[0].chat}, {
      total: 2, text: 1, sameClock: 0, firstAt: 30, lastAt: 300, minLagMs: 10, maxLagMs: 80
    });
    assert.doesNotMatch(JSON.stringify(rows), /private source text|excluded/);
  } finally {
    rmSync(join(dir, 'fixture.db'), {force: true});
    rmdirSync(dir);
  }
});
