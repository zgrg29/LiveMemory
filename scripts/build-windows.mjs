import {mkdir, mkdtemp, readFile, writeFile, copyFile, stat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {APP_VERSION} from '../src/shared/app-info.mjs';
import {ARCHIVE_COMPONENT} from '../src/transcripts/archive-component.mjs';
import {WHISPER_FILES} from '../src/transcripts/whisper-assets.mjs';
import {manifestLevel, setManifestLevel, setVersionInfo} from './pe-manifest.mjs';

/**
 * Build LiveMemory.exe with Node's Single Executable Application support.
 *
 * Why SEA: the app intentionally has no runtime dependencies, and SQLite is the
 * built-in node:sqlite module, so the official node.exe already contains every
 * runtime piece. No native modules are rebuilt on the user's machine.
 *
 * The visible console window is a product requirement, so the PE subsystem is
 * forced to CUI and the Authenticode certificate of node.exe is dropped before
 * the blob is injected.
 */
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
if (JSON.parse(await readFile('package.json', 'utf8')).version !== APP_VERSION) {
  throw new Error('Application and package versions disagree');
}

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('Building LiveMemory.exe requires Windows x64 Node.js');
}

await mkdir('build', {recursive: true});
const staging = await mkdtemp(path.resolve('build', 'windows-'));
const formal = process.argv.includes('--release');
const asInvoker = process.argv.includes('--as-invoker');
const releaseTag = process.argv.find(arg => arg.startsWith('--release-tag='))?.slice('--release-tag='.length)
  ?? `v${APP_VERSION}`;
if (releaseTag !== `v${APP_VERSION}` &&
    !new RegExp(`^v${APP_VERSION.replaceAll('.', '\\.')}-rc\\.[1-9][0-9]*$`).test(releaseTag)) {
  throw new Error('Release tag must match the product version');
}
if (formal && asInvoker) throw new Error('Release builds require the administrator manifest');
const manifestTarget = asInvoker ? 'asInvoker' : 'requireAdministrator';
const git = args => execFileSync('git', args, {encoding: 'utf8'}).trimEnd();
const commit = git(['rev-parse', 'HEAD']);
if (formal && git(['status', '--porcelain', '--untracked-files=all'])) {
  throw new Error('Release builds require a clean, committed checkout');
}
const speechSource = process.env.LIVEMEMORY_WHISPER_ASSETS;
if (formal && !speechSource) throw new Error('Release builds require verified Whisper assets');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const nodeVersion = '24.24.0';
const nodeUrl = `https://nodejs.org/dist/v${nodeVersion}/win-x64/node.exe`;
const nodeHash = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e';
async function pinnedInput({file, url, sha256}) {
  let bytes;
  if (file) {
    bytes = await readFile(file);
  } else {
    const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(120000)});
    if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  if (hash(bytes) !== sha256) throw new Error(`SHA-256 mismatch: ${url}`);
  return bytes;
}
const runtime = path.join(staging, 'node.exe');
await writeFile(runtime, await pinnedInput({
  file: process.env.LIVEMEMORY_NODE_EXE, url: nodeUrl, sha256: nodeHash
}), {flag: 'wx'});

// postject is a build-only tool; pin the archive checksum from the reference
// project so a compromised registry response cannot inject code into the build.
const archive = path.join(staging, 'postject.tgz');
const POSTJECT_URL = 'https://registry.npmjs.org/postject/-/postject-1.0.0-alpha.6.tgz';
const POSTJECT_SHA256 = 'd1447b53e87d49ddaf7fb3350c870afafa72760eca47f6d5cce4cefd537e7d92';

await writeFile(archive, await pinnedInput({
  file: process.env.LIVEMEMORY_POSTJECT_TGZ, url: POSTJECT_URL, sha256: POSTJECT_SHA256
}), {flag: 'wx'});
const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
execFileSync(tar,
  ['-xf', archive, '-C', staging], {stdio: 'inherit'});

const searchModules = [
  'src/analytics/search/content.mjs',
  'src/analytics/search/worker.mjs',
  'src/server/content-search.mjs',
  'src/shared/platforms.mjs',
  'src/shared/search-text.mjs',
  'src/web/js/pages/content-search.js',
  'src/web/js/pages/history-dates.js'
];
const files = git(['ls-files', '-z', '--', 'src']).split('\0').filter(Boolean);
// Include only these reviewed modules in a pre-commit development build.
// The formal path still reads exclusively from the clean commit archive.
if (!formal) {
  for (const file of searchModules) if (!files.includes(file)) files.push(file);
}
const assetSources = new Map();
let inputs = root;
if (formal) {
  inputs = path.join(staging, 'source');
  await mkdir(inputs);
  const sourceArchive = path.join(staging, 'source.tar');
  git(['archive', '--format=tar', `--output=${sourceArchive}`, commit, 'src', 'scripts/sea-bootstrap.cjs', 'THIRD_PARTY_NOTICES.md']);
  execFileSync(tar, ['-xf', sourceArchive, '-C', inputs], {stdio: 'inherit'});
}
if (speechSource) {
  for (const [name, expected] of Object.entries(WHISPER_FILES)) {
    const logical = `speech-assets/${name}`;
    const source = path.resolve(speechSource, name);
    const bytes = await readFile(source);
    if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error(`Invalid speech asset: ${name}`);
    const snapshot = path.join(staging, name);
    await writeFile(snapshot, bytes, {flag: 'wx'});
    assetSources.set(logical, snapshot);
    files.push(logical);
  }
  assetSources.set('speech-assets/THIRD_PARTY_NOTICES.md', path.join(inputs, 'THIRD_PARTY_NOTICES.md'));
  files.push('speech-assets/THIRD_PARTY_NOTICES.md');
}
files.sort();

/**
 * These modules are the reliability fix. A build that does not contain them
 * must fail here instead of producing another "version looks right" EXE.
 */
const REQUIRED_MODULES = [
  ...searchModules,
  'src/ai/api/runner.mjs',
  'src/ai/aggregate/hierarchy.mjs',
  'src/ai/providers/adapters.mjs',
  'src/ai/providers/session.mjs',
  'src/ai/batching/tokens.mjs',
  'src/ai/runtime/stream.mjs',
  'src/ai/runtime/attempt.mjs',
  'src/ai/runtime/scheduler.mjs',
  'src/ai/translation/service.mjs',
  'src/ai/translation/protocol.mjs',
  'src/ai/translation/fields.mjs',
  'src/server/auth.mjs',
  'src/launcher/console-broker.mjs',
  'src/server/backup/archive.mjs',
  'src/server/backup/create.mjs',
  'src/server/backup/inspect.mjs',
  'src/server/backup/journal.mjs',
  'src/server/backup/restore.mjs',
  'src/server/backup-jobs.mjs',
  'src/platforms/shared/credential-store.mjs',
  'src/platforms/twitch/adapter.mjs',
  'src/platforms/twitch/client.mjs',
  'src/platforms/twitch/irc.mjs',
  'src/platforms/twitch/link.mjs',
  'src/platforms/twitch/mapper.mjs',
  'src/platforms/twitch/service.mjs',
  'src/platforms/douyin/adapter.mjs',
  'src/platforms/douyin/browser-login.mjs',
  'src/platforms/douyin/client.mjs',
  'src/platforms/douyin/cookie-store.mjs',
  'src/platforms/douyin/link.mjs',
  'src/platforms/douyin/login.mjs',
  'src/platforms/douyin/messages.mjs',
  'src/platforms/douyin/protobuf.mjs',
  'src/platforms/douyin/service.mjs',
  'src/platforms/douyin/sign.mjs',
  'src/platforms/douyin/vendor/sign.js',
  'src/platforms/tiktok/client.mjs',
  'src/platforms/tiktok/errors.mjs',
  'src/platforms/tiktok/legacy-cleanup.mjs',
  'src/platforms/tiktok/link.mjs',
  'src/platforms/tiktok/local-adapter.mjs',
  'src/platforms/tiktok/messages.mjs',
  'src/platforms/tiktok/protobuf.mjs',
  'src/platforms/tiktok/service.mjs',
  'src/platforms/tiktok/state.mjs',
  'src/platforms/tiktok/webcast.mjs',
  'src/platforms/kick/adapter.mjs',
  'src/platforms/kick/errors.mjs',
  'src/platforms/kick/http.mjs',
  'src/platforms/kick/link.mjs',
  'src/platforms/kick/messages.mjs',
  'src/platforms/kick/service.mjs',
  'src/platforms/kick/transport.mjs',
  'src/platforms/kuaishou/adapter.mjs',
  'src/platforms/kuaishou/errors.mjs',
  'src/platforms/kuaishou/http.mjs',
  'src/platforms/kuaishou/link.mjs',
  'src/platforms/kuaishou/messages.mjs',
  'src/platforms/kuaishou/policy.mjs',
  'src/platforms/kuaishou/service.mjs',
  'src/platforms/kuaishou/status.mjs',
  'src/platforms/kuaishou/transport.mjs',
  'src/monitoring/detectors/kick.mjs',
  'src/monitoring/detectors/kuaishou.mjs',
  'src/monitoring/detectors/twitch.mjs',
  'src/monitoring/detectors/douyin.mjs',
  'src/monitoring/detectors/tiktok.mjs',
  'src/web/js/auth.js',
  'src/web/js/pages/help.js',
  'src/server/index.mjs',
  'src/transcripts/archive.mjs',
  'src/transcripts/media.mjs',
  'src/transcripts/youtube-media.mjs',
  'src/transcripts/archive-component.mjs',
  'src/transcripts/parse.mjs',
  'src/transcripts/whisper.mjs',
  'src/transcripts/youtube-transfer.mjs',
  'src/transcripts/analysis.mjs',
  'src/transcripts/limits.mjs',
  'src/transcripts/repair.mjs',
  'src/transcripts/response.mjs',
  'src/storage/repositories/ai-translations.mjs',
  'src/storage/repositories/ai-aggregate-nodes.mjs',
  'src/shared/build-info.mjs'
];
for (const required of REQUIRED_MODULES) {
  if (!files.includes(required)) throw new Error(`required module missing from build: ${required}`);
}

const fileHashes = {};
const bootstrapFile = 'scripts/sea-bootstrap.cjs';
const bootstrapData = await readFile(path.join(inputs, bootstrapFile));
const bootstrapHash = createHash('sha256')
  .update(bootstrapFile)
  .update(bootstrapData)
  .digest('hex');
const sourceHash = createHash('sha256');
for (const file of files) {
  const data = await readFile(assetSources.get(file) ?? path.join(inputs, file));
  fileHashes[file] = createHash('sha256').update(data).digest('hex');
  sourceHash.update(file).update(data);
}
sourceHash.update(bootstrapFile).update(bootstrapData);
const sourceDigest = sourceHash.digest('hex');
const assetHash = sourceDigest.slice(0, 20);
const shortCommit = commit.slice(0, 7);
const builtAt = (formal ? new Date(git(['show', '-s', '--format=%cI', commit])) : new Date()).toISOString();
/**
 * The build identity is the content hash, not the commit prefix: a later docs
 * commit must not make an existing binary look like a different build. The Git
 * commit is still recorded separately for traceability.
 */
const buildId = hash(`${sourceDigest}:${nodeHash}:${POSTJECT_SHA256}`).slice(0, 12);
const buildInfo = {
  version: APP_VERSION,
  commit,
  shortCommit,
  builtAt,
  sourceHash: sourceDigest,
  bootstrapHash,
  assetHash,
  buildId,
  node: nodeVersion,
  files: files.length + 1,
  requiredModules: REQUIRED_MODULES
};
const infoFile = path.join(staging, 'build-info.json');
await writeFile(infoFile, `${JSON.stringify(buildInfo, null, 2)}\n`);
fileHashes['build-info.json'] = createHash('sha256')
  .update(await readFile(infoFile))
  .digest('hex');
files.push('build-info.json');

const assets = {};
for (const file of files) {
  if (file === 'build-info.json') continue;
  assets[file] = assetSources.get(file) ?? path.join(inputs, file);
}
const manifest = {
  version: APP_VERSION,
  hash: assetHash,
  files,
  fileHashes,
  build: {
    version: APP_VERSION,
    commit,
    shortCommit,
    builtAt,
    sourceHash: sourceDigest,
    bootstrapHash,
    assetHash,
    buildId,
    requiredModules: REQUIRED_MODULES
  }
};
assets['manifest'] = path.join(staging, 'manifest.json');
await writeFile(assets['manifest'], JSON.stringify(manifest));
assets['build-info.json'] = infoFile;
const config = path.join(staging, 'sea-config.json');
const blob = path.join(staging, 'sea.blob');
await writeFile(config, JSON.stringify({
  main: bootstrapFile,
  output: blob,
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
  assets
}));

const env = {...process.env, NODE_OPTIONS: '', NODE_PATH: ''};
execFileSync(runtime, ['--experimental-sea-config', config], {cwd: inputs, stdio: 'inherit', env});
const binary = await readFile(runtime);
if (hash(binary) !== nodeHash) throw new Error('Node runtime changed during the build');
const assetName = /-dev\.\d+$/.test(releaseTag) ? `LiveMemory-${APP_VERSION}.exe` : 'LiveMemory.exe';
const output = process.env.LIVEMEMORY_BUILD_OUTPUT ||
  (formal ? `dist/release-${releaseTag}/${assetName}` : asInvoker ? 'dist/LiveMemory-asInvoker.exe' : 'dist/LiveMemory.exe');
const exe = path.join(staging, 'LiveMemory.exe');
setManifestLevel(binary, manifestTarget);
setVersionInfo(binary, APP_VERSION);
if (manifestLevel(binary) !== manifestTarget) {
  throw new Error(`failed to apply ${manifestTarget} manifest`);
}

// PE layout: DOS header -> PE header -> optional header.
const peOffset = binary.readUInt32LE(0x3c);
const optionalHeader = peOffset + 24;
const magic = binary.readUInt16LE(optionalHeader);
const dataDirectoryOffset = optionalHeader + (magic === 0x20b ? 112 : 96);
const subsystemOffset = optionalHeader + 68;
binary.writeUInt16LE(3, subsystemOffset); // IMAGE_SUBSYSTEM_WINDOWS_CUI

// Remove the certificate table entry and the attached signature before patching.
const certificateEntry = dataDirectoryOffset + 4 * 8;
const certificateOffset = binary.readUInt32LE(certificateEntry);
const certificateSize = binary.readUInt32LE(certificateEntry + 4);
binary.fill(0, certificateEntry, certificateEntry + 8);
const unsigned = certificateOffset && certificateOffset + certificateSize === binary.length
  ? binary.subarray(0, certificateOffset)
  : binary;
await writeFile(exe, unsigned);

const {inject} = createRequire(import.meta.url)(path.join(staging, 'package', 'dist', 'api.js'));
const payload = await readFile(blob);
await inject(exe, 'NODE_SEA_BLOB', payload, {
  sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'
});

const {size} = await stat(exe);
const exeBytes = await readFile(exe);
const sha256 = createHash('sha256').update(exeBytes).digest('hex');
if (!exeBytes.includes(payload)) throw new Error('Final executable is missing the exact SEA payload');
/**
 * Prove the injected blob actually carries this build, not just that the build
 * script ran. The manifest and the required module names are plain strings in
 * the SEA asset table; both must be present in the final EXE.
 */
for (const needle of [
  buildId,
  ...searchModules,
  'src/ai/batching/tokens.mjs',
  'src/ai/runtime/stream.mjs',
  'src/server/backup/restore.mjs',
  'src/platforms/douyin/vendor/sign.js',
  'src/platforms/douyin/adapter.mjs',
  'src/platforms/kick/adapter.mjs',
  'src/platforms/kick/service.mjs',
  'src/platforms/kick/transport.mjs',
  'src/platforms/kuaishou/adapter.mjs',
  'src/platforms/kuaishou/policy.mjs',
  'src/platforms/kuaishou/service.mjs',
  'src/platforms/kuaishou/transport.mjs',
  'src/monitoring/detectors/kick.mjs',
  'src/monitoring/detectors/kuaishou.mjs',
  'restore-journal.json'
]) {
  if (!exeBytes.includes(Buffer.from(needle, 'utf8'))) {
    throw new Error(`built EXE does not contain expected build marker: ${needle}`);
  }
}
if (manifestLevel(exeBytes) !== manifestTarget) {
  throw new Error(`final EXE manifest is not ${manifestTarget}`);
}
const outputDir = path.dirname(output);
if (formal) {
  if (path.basename(output) !== assetName) throw new Error(`Release asset must be named ${assetName}`);
  if (path.basename(outputDir) !== `release-${releaseTag}`) throw new Error('Release directory must match the release tag');
  for (const [name, digest] of Object.entries(WHISPER_FILES)) {
    const key = `speech-assets/${name}`;
    const bytes = await readFile(assetSources.get(key));
    if (fileHashes[key] !== digest || !payload.includes(Buffer.from(key)) || !payload.includes(bytes)) {
      throw new Error(`Missing or invalid embedded Whisper component: ${name}`);
    }
  }
  await mkdir(path.dirname(outputDir), {recursive: true});
  await mkdir(outputDir);
} else {
  await mkdir(outputDir, {recursive: true});
}
await copyFile(exe, output, formal ? constants.COPYFILE_EXCL : 0);
await copyFile(infoFile, 'build/build-info.json');
if (formal) {
  await writeFile(path.join(outputDir, 'SHA256SUMS.txt'), `${sha256}  ${assetName}\n`, {flag: 'wx'});
  await writeFile(path.join(outputDir, 'build-provenance.json'), JSON.stringify({
    ...buildInfo,
    product: 'LiveMemory',
    releaseTag,
    manifest: manifestTarget,
    executable: {size, sha256},
    tooling: {
      node: {version: nodeVersion, url: nodeUrl, sha256: nodeHash},
      postject: {version: '1.0.0-alpha.6', url: POSTJECT_URL, sha256: POSTJECT_SHA256},
      buildHost: {platform: process.platform, architecture: process.arch, node: process.versions.node}
    },
    dependencies: {
      archive: {...ARCHIVE_COMPONENT, delivery: 'pinned-upstream-download'},
      whisper: {version: '1.8.3', url: 'https://github.com/ggml-org/whisper.cpp/releases/tag/v1.8.3', files: WHISPER_FILES,
        delivery: 'embedded-static-cli', buildRecipe: 'scripts/build-whisper-windows.mjs',
        modelRevision: '5359861c739e955e79d9a303bcbc70fb988958b1'}
    },
    assetHashes: fileHashes
  }, null, 2) + '\n', {flag: 'wx'});
}
console.log(`Built ${output}`);
console.log(`  size:    ${(size / 1024 / 1024).toFixed(1)} MB`);
console.log(`  sha256:  ${sha256}`);
console.log(`  buildId: ${buildId}`);
console.log(`  commit:  ${commit ?? 'unknown'}`);
console.log(`  builtAt: ${builtAt}`);
console.log(`  source:  ${sourceDigest}`);
console.log(`  assets:  ${files.length} files, asset hash ${assetHash}`);
console.log(`  modules: ${REQUIRED_MODULES.length} required reliability modules present`);
console.log(`  embedded build marker: verified`);
console.log(`  manifest: ${manifestLevel(exeBytes)}`);
