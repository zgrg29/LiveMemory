import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {manifestLevel, readManifest, setManifestLevel, setVersionInfo} from '../../scripts/pe-manifest.mjs';

test('the manifest helper can still produce an asInvoker test copy', {skip: process.platform !== 'win32'}, () => {
  const buffer = readFileSync(process.execPath);
  const original = readManifest(buffer).text;
  assert.match(original, /<assembly/);
  assert.ok(['asInvoker', 'highestAvailable', 'requireAdministrator'].includes(manifestLevel(buffer)));
  const changed = setManifestLevel(buffer, 'asInvoker');
  assert.match(changed, /level="asInvoker"/);
  assert.equal(manifestLevel(buffer), 'asInvoker');
  const manifest = readManifest(buffer);
  assert.ok(manifest.size > 0);
  assert.ok(manifest.capacity >= manifest.size);
});

test('the Windows build script rejects asInvoker releases and verifies the final EXE', () => {
  const build = readFileSync(new URL('../../scripts/build-windows.mjs', import.meta.url), 'utf8');
  assert.match(build, /if \(formal && asInvoker\) throw new Error/);
  assert.match(build, /const manifestTarget = asInvoker \? 'asInvoker' : 'requireAdministrator'/);
  assert.match(build, /setManifestLevel\(binary, manifestTarget\)/);
  assert.match(build, /final EXE manifest is not \$\{manifestTarget\}/);
  assert.match(build, /manifestLevel\(exeBytes\) !== manifestTarget/);
});

test('product version metadata preserves the manifest', {skip: process.platform !== 'win32'}, () => {
  const buffer = readFileSync(process.execPath);
  const before = readManifest(buffer).text;
  setVersionInfo(buffer, '1.2.3');
  assert.ok(buffer.includes(Buffer.from('LiveMemory.exe\0', 'utf16le')));
  assert.ok(buffer.includes(Buffer.from('1.2.3\0', 'utf16le')));
  assert.equal(readManifest(buffer).text, before);
});
