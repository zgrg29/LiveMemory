import {createHash} from 'node:crypto';
import {mkdtemp, open, rename, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export const ARCHIVE_COMPONENT = Object.freeze({
  name: 'yt-dlp',
  version: '2026.10.26',
  url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.10.26/yt-dlp.exe',
  size: 23575744,
  sha256: 'f5389d3698ecde4ef06f4e6b1ce0294fe9ac1396228c8990b8d3416d6d177a7d'
});

export function componentError(code, cause) {
  return Object.assign(new Error(code, {cause}), {componentCode: code});
}

export function archiveComponentCache(cache, component = ARCHIVE_COMPONENT) {
  return join(cache, `yt-dlp-${component.sha256}.exe`);
}

const matches = (bytes, component) => bytes.length === component.size &&
  createHash('sha256').update(bytes).digest('hex') === component.sha256;

async function readPinned(file, component) {
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (info.isFile() && info.size === component.size) {
      const bytes = Buffer.alloc(component.size);
      const {bytesRead} = await handle.read(bytes, 0, bytes.length, 0);
      if (bytesRead === bytes.length && matches(bytes, component)) return bytes;
    }
    return null;
  } finally {
    await handle.close();
  }
}

async function downloadPinned(component, fetchImpl, signal) {
  const commands = {credentials: 'omit', redirect: 'manual', signal};
  let response = await fetchImpl(component.url, commands);
  if (response.status === 302) {
    await response.body?.cancel();
    const target = new URL(response.headers.get('location'), component.url);
    if (target.origin !== 'https://release-assets.githubusercontent.com' || target.username || target.password) {
      throw componentError('ARCHIVE_COMPONENT_DOWNLOAD');
    }
    response = await fetchImpl(target, commands);
  }
  try {
    if (response.status !== 200 || !response.body) throw componentError('ARCHIVE_COMPONENT_DOWNLOAD');
    const bytes = Buffer.alloc(component.size);
    let offset = 0;
    for await (const chunk of response.body) {
      if (offset + chunk.length > bytes.length) throw componentError('ARCHIVE_COMPONENT_INTEGRITY');
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (offset !== bytes.length || !matches(bytes, component)) throw componentError('ARCHIVE_COMPONENT_INTEGRITY');
    return bytes;
  } finally {
    if (response.body && !response.body.locked) await response.body.cancel().catch(() => {});
  }
}

// Return verified bytes, never a path to executable code supplied by the user.
export async function prepareArchiveComponent(cache, {
  signal, onRecovery = () => {}, component = ARCHIVE_COMPONENT, fetchImpl = fetch
} = {}) {
  const file = archiveComponentCache(cache, component);
  try {
    const cached = await readPinned(file, component);
    if (cached) return cached;
  } catch (error) {
    if (error.code !== 'ENOENT') throw componentError('ARCHIVE_COMPONENT_STORAGE', error);
  }
  onRecovery();
  let bytes;
  try {
    const timeout = AbortSignal.timeout(120000);
    bytes = await downloadPinned(component, fetchImpl, signal ? AbortSignal.any([signal, timeout]) : timeout);
    signal?.throwIfAborted();
  } catch (error) {
    throw error.componentCode ? error : componentError('ARCHIVE_COMPONENT_DOWNLOAD', error);
  }
  let staging;
  try {
    staging = await mkdtemp(join(cache, 'archive-component-'));
    const candidate = join(staging, 'download');
    await writeFile(candidate, bytes, {flag: 'wx'});
    await rename(candidate, file);
  } catch (error) {
    // A concurrent initializer may already have installed the same component.
    if (!await readPinned(file, component).catch(() => null)) throw componentError('ARCHIVE_COMPONENT_STORAGE', error);
  } finally {
    if (staging) await rm(staging, {recursive: true, force: true}).catch(() => {});
  }
  return bytes;
}
