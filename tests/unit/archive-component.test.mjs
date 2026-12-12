import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {archiveComponentCache, prepareArchiveComponent} from '../../src/transcripts/archive-component.mjs';

const bytes = Buffer.from('pinned archive component fixture');
const component = {
  url: 'https://github.com/example/releases/download/1/yt-dlp.exe',
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex')
};

async function cacheFor(t) {
  const root = await mkdtemp(join(tmpdir(), 'LM 空白 日本語-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return root;
}

test('archive component downloads once, ignores obsolete files and recovers missing or corrupt cache', async t => {
  const root = await cacheFor(t);
  const file = archiveComponentCache(root, component);
  await writeFile(join(root, 'yt-dlp.exe'), 'old sidecar');
  await mkdir(join(root, 'archive-component-interrupted'));
  let downloads = 0;
  let recoveries = 0;
  const prepare = () => prepareArchiveComponent(root, {component, onRecovery: () => recoveries++,
    fetchImpl: async () => { downloads++; return new Response(bytes); }});
  assert.deepEqual(await prepare(), bytes);
  assert.deepEqual(await prepare(), bytes);
  assert.equal(downloads, 1);
  await writeFile(file, Buffer.alloc(bytes.length));
  assert.deepEqual(await prepare(), bytes);
  await rm(file);
  assert.deepEqual(await prepare(), bytes);
  assert.deepEqual(await readFile(file), bytes);
  assert.equal(downloads, 3);
  assert.equal(recoveries, 3);
});

test('archive component rejects wrong redirects, content and unavailable downloads without caching', async t => {
  const root = await cacheFor(t);
  for (const [response, code] of [
    [Response.redirect('https://unrelated.example/tool.exe'), 'ARCHIVE_COMPONENT_DOWNLOAD'],
    [new Response('', {status: 403}), 'ARCHIVE_COMPONENT_DOWNLOAD'],
    [new Response(bytes.subarray(1)), 'ARCHIVE_COMPONENT_INTEGRITY'],
    [new Response(Buffer.alloc(bytes.length)), 'ARCHIVE_COMPONENT_INTEGRITY'],
    [new Response(Buffer.alloc(bytes.length + 1)), 'ARCHIVE_COMPONENT_INTEGRITY']
  ]) {
    await assert.rejects(prepareArchiveComponent(root, {component, fetchImpl: async () => response}),
      {componentCode: code});
  }
  await assert.rejects(readFile(archiveComponentCache(root, component)), {code: 'ENOENT'});
});

test('parallel initializers publish only verified bytes and accept the official asset redirect', async t => {
  const root = await cacheFor(t);
  const fetchImpl = async (target, options) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    if (target === component.url) return Response.redirect('https://release-assets.githubusercontent.com/component');
    assert.equal(target.origin, 'https://release-assets.githubusercontent.com');
    return new Response(bytes);
  };
  const prepare = () => prepareArchiveComponent(root, {component, fetchImpl});
  assert.deepEqual(await Promise.all([prepare(), prepare()]), [bytes, bytes]);
  assert.deepEqual(await readFile(archiveComponentCache(root, component)), bytes);
});

test('archive component reports storage failure without using a replacement path', async t => {
  const root = await cacheFor(t);
  const file = archiveComponentCache(root, component);
  await mkdir(file);
  await assert.rejects(prepareArchiveComponent(root, {component, fetchImpl: async () => new Response(bytes)}),
    {componentCode: 'ARCHIVE_COMPONENT_STORAGE'});
});
