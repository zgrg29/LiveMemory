import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {join, resolve} from 'node:path';

import {setTimeout as sleep} from 'node:timers/promises';
import {openDatabase, closeDatabase} from '../src/storage/database/connection.mjs';
import {MIGRATIONS} from '../src/storage/database/migrations/index.mjs';
import {createSession, endSession} from '../src/storage/repositories/sessions.mjs';
import {VIDEO_ID_PATTERN} from '../src/platforms/youtube/link.mjs';
import {prepareTestExe} from './test-exe-copy.mjs';
import {archiveComponentCache} from '../src/transcripts/archive-component.mjs';

const [shippingExe, publicArchive, authorizedSpeech] = process.argv.slice(2);
const videoId = publicArchive && publicArchive !== '-' ? publicArchive : 'abcdefghijk';
if (!shippingExe || !VIDEO_ID_PATTERN.test(videoId)) {
  throw new Error('Usage: node scripts/verify-transcripts-exe.mjs EXE [AUTHORIZED_JAPANESE_VIDEO_ID_OR_DASH AUTHORIZED_WAV]');
}
const scratch = resolve(process.env.LIVEMEMORY_EXE_TEST_ROOT || 'tests/.tmp');
mkdirSync(scratch, {recursive: true});
const root = mkdtempSync(join(scratch, 'lm 归档 日本語 é-'));
const data = join(root, '用户 数据');
const working = join(root, '工作 フォルダー');
const profile = join(root, 'Local App Data');
mkdirSync(working);
mkdirSync(profile);
const bootstrap = join(root, 'bootstrap.url');
const exe = prepareTestExe({source: resolve(shippingExe), target: join(root, 'Portable 検証.exe')});
const db = openDatabase({file: join(data, 'database', 'livememory.db')});
db.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)');
const targetSchema = MIGRATIONS.at(-1).version;
for (const migration of MIGRATIONS.filter(step => step.version < targetSchema)) {
  db.exec('BEGIN');
  migration.up(db);
  db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(migration.version, migration.name, Date.now());
  db.exec('COMMIT');
}
const session = createSession(db, {platform: 'youtube', platformRoomId: videoId, startedAt: Date.now() - 40000});
endSession(db, session.id);
closeDatabase(db);

const app = spawn(exe, ['--no-open', '--data-dir', data, '--lang', 'en'], {
  cwd: working, windowsHide: true, stdio: 'ignore', env: {
    SystemRoot: process.env.SystemRoot, PATH: join(process.env.SystemRoot, 'System32'),
    LOCALAPPDATA: profile, USERPROFILE: root,
    LIVE_MEMORY_TEST_BOOTSTRAP_FILE: bootstrap, LIVE_MEMORY_DATA_DIR: data, TEMP: root, TMP: root
  }
});
let launchError;
app.on('error', error => { launchError = error; });
async function waitFor(poll, timeout = 90000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (launchError) throw launchError;
    if (app.exitCode !== null) throw new Error(`EXE exited with code ${app.exitCode}`);
    const value = await poll();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('Verification timed out');
    await sleep(350);
  }
}

try {
  const tokenUrl = new URL(await waitFor(() => existsSync(bootstrap) && readFileSync(bootstrap, 'utf8').trim()));
  const url = tokenUrl.origin;
  const token = new URLSearchParams(tokenUrl.hash.slice(1)).get('lm_bootstrap');
  const auth = await fetch(url + '/api/auth/session', {
    method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({token})
  });
  assert.equal(auth.status, 200);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const path = `/api/sessions/${session.id}/transcripts`;
  assert.equal((await fetch(url + path)).status, 401);
  async function call(suffix, body, method = 'POST', isBinary = false) {
    const headers = {cookie};
    if (body !== undefined) headers['content-type'] = isBinary ? 'application/octet-stream' : 'application/json';
    const response = await fetch(url + path + suffix, {
      method, headers, body: body === undefined || isBinary ? body : JSON.stringify(body)
    });
    const json = await response.json();
    assert.ok(response.ok, `${suffix} HTTP ${response.status}: ${json.error?.code}`);
    return json;
  }
  const health = await (await fetch(url + '/api/health')).json();
  const before = await call('', undefined, 'GET');
  assert.equal(before.transfer.enabled, true, 'A standalone x64 EXE must expose archive retrieval without a sidecar');
  assert.equal(before.tracks.length, 0);
  assert.equal(before.speech.engines.length, 1);
  assert.equal(readdirSync(join(data, 'backups')).filter(name => name.startsWith(`before-schema-${targetSchema}-`)).length, 1);
  const fixture = {text: '1\n00:00:01,000 --> 00:00:02,500\nAuthorized synthetic cue', language: 'en'};
  const imported = await call('', fixture);
  assert.equal(imported.tracks[0].cueCount, 1);
  assert.equal((await call('', fixture)).tracks.length, 1);
  console.log(JSON.stringify({buildId: health.buildId, version: health.version, auth: 'pass',
    migrationBackup: 'pass', localImport: 'pass'}));

  if (publicArchive && publicArchive !== '-') {
    const cached = archiveComponentCache(join(data, 'cache'));
    assert.equal(existsSync(cached), false);
    const archive = await call('/check', {});
    assert.equal(archive.state, 'tracks');
    await call('/transfer', {kind: 'captions', language: 'ja', authorized: true});
    const captions = await waitFor(async () => {
      const result = await call('', undefined, 'GET');
      return result.transfer.job?.status !== 'running' && result;
    });
    assert.equal(captions.transfer.job.status, 'complete', JSON.stringify(captions.transfer.job));
    const track = captions.tracks.find(item => item.source === 'youtubeAutomatic' && item.language === 'ja');
    assert.ok(track?.cueCount > 0);
    console.log(JSON.stringify({youtubeCaptions: 'pass', automaticCues: track.cueCount}));
    assert.equal(existsSync(cached), true);
    rmSync(cached);
    await call('/transfer', {kind: 'audio', language: 'ja', authorized: true});
    const audio = await waitFor(async () => {
      const result = await call('', undefined, 'GET');
      return result.transfer.job?.status !== 'running' && result;
    }, 240000);
    assert.equal(audio.transfer.job.status, 'complete', JSON.stringify(audio.transfer.job));
    assert.equal(existsSync(cached), true);
    assert.equal(audio.transfer.job.recoveryAttempted, true);
    const download = await fetch(url + path + '/audio?language=ja', {headers: {cookie}});
    assert.equal(download.status, 200);
    const bytes = (await download.arrayBuffer()).byteLength;
    console.log(JSON.stringify({youtube: 'pass', automaticCues: track.cueCount, audioBytes: bytes}));
  }

  if (authorizedSpeech) {
    const appRoots = readdirSync(join(data, 'app'), {withFileTypes: true}).filter(entry => entry.isDirectory());
    assert.equal(appRoots.length, 1);
    const extractedWhisper = join(data, 'app', appRoots[0].name, 'speech-assets', 'whisper-cli.exe');
    rmSync(extractedWhisper);
    await call('/speech?engine=whisper.cpp-1.8.3-base-q5_1&language=ja', readFileSync(authorizedSpeech), 'POST', true);
    const complete = await waitFor(async () => {
      const result = await call('', undefined, 'GET');
      return result.speech.job?.status !== 'running' && result;
    });
    assert.equal(complete.speech.job.status, 'complete');
    const speech = complete.tracks.find(track => track.source === 'whisper');
    assert.ok(speech?.cueCount > 0);
    console.log(JSON.stringify({whisper: 'pass', generatedCues: speech.cueCount, extractedCliRemoved: true}));
  }
  console.log(JSON.stringify({testedExeSha256: createHash('sha256').update(readFileSync(shippingExe)).digest('hex')}));
} finally {
  if (app.exitCode === null && !launchError) {
    const exited = new Promise(done => app.once('exit', done));
    app.kill();
    await Promise.race([exited, sleep(5000)]);
  }
  try { rmSync(root, {recursive: true, force: true}); } catch { /* test child may still hold a file */ }
}
