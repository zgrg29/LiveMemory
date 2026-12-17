import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {basename, join, resolve} from 'node:path';
import {manifestLevel} from './pe-manifest.mjs';

const [directory, tag, testedSha] = process.argv.slice(2);
assert.ok(directory && /^v\d+\.\d+\.\d+(?:-(?:rc|dev)\.[1-9]\d*)?$/.test(tag) && /^[a-f0-9]{64}$/.test(testedSha),
  'Usage: node scripts/verify-release-assets.mjs DIRECTORY TAG TESTED_EXE_SHA256');
const root = resolve(directory);
const info = JSON.parse(readFileSync(join(root, 'build-provenance.json'), 'utf8'));
assert.equal(basename(root), `release-${tag}`);
assert.equal(info.releaseTag, tag);
assert.equal(`v${info.version}`, tag.replace(/-rc\.\d+$/, ''));
const commit = execFileSync('git', ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`], {encoding: 'utf8'}).trim();
assert.equal(info.commit, commit);
const assetName = /-dev\.\d+$/.test(tag) ? `LiveMemory-${info.version}.exe` : 'LiveMemory.exe';
const bytes = readFileSync(join(root, assetName));
const sha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(bytes.length, info.executable.size);
assert.equal(sha256, info.executable.sha256);
assert.equal(sha256, testedSha, 'The release EXE must match the acceptance-tested EXE');
assert.equal(readFileSync(join(root, 'SHA256SUMS.txt'), 'utf8'), `${sha256}  ${assetName}\n`);
assert.equal(manifestLevel(bytes), 'requireAdministrator');
assert.equal(info.manifest, 'requireAdministrator');
for (const [key, value] of [['buildId', info.buildId], ['commit', commit], ['version', info.version]]) {
  assert.ok(bytes.includes(Buffer.from(`"${key}": "${value}"`)), `Missing embedded ${key}`);
}
console.log(JSON.stringify({tag, commit, buildId: info.buildId, size: bytes.length, sha256}));
