import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {getAsset, getAssetKeys, isSea} from 'node:sea';
import {WHISPER_FILES, WHISPER_MODEL} from './whisper-assets.mjs';

const execute = promisify(execFile);
const ASSET_ROOT = fileURLToPath(new URL('../../speech-assets/', import.meta.url));
export const SAMPLES_PER_SECOND = 16000;

export function pcmFromWave(wave) {
  if (wave.length < 44 || wave.toString('ascii', 0, 4) !== 'RIFF' ||
      wave.toString('ascii', 8, 12) !== 'WAVE' || wave.readUInt32LE(4) + 8 > wave.length) {
    throw new Error('Invalid WAV');
  }
  let validFormat = false;
  let pcm = null;
  const end = wave.readUInt32LE(4) + 8;
  for (let offset = 12; offset + 8 <= end;) {
    const type = wave.toString('ascii', offset, offset + 4);
    const size = wave.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > end) throw new Error('Invalid WAV block');
    if (type === 'fmt ') {
      validFormat = size >= 16 && wave.readUInt16LE(start) === 1 &&
        wave.readUInt16LE(start + 2) === 1 && wave.readUInt32LE(start + 4) === SAMPLES_PER_SECOND &&
        wave.readUInt16LE(start + 12) === 2 && wave.readUInt16LE(start + 14) === 16;
    } else if (type === 'data') {
      pcm = wave.subarray(start, start + size);
    }
    offset = start + size + size % 2;
  }
  if (!validFormat || !pcm?.length || pcm.length % 2) throw new Error('Requires mono PCM16 at 16 kHz');
  return pcm;
}

export function wrapPcm(pcm) {
  const out = Buffer.alloc(44);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + pcm.length, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(SAMPLES_PER_SECOND, 24);
  out.writeUInt32LE(SAMPLES_PER_SECOND * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([out, pcm]);
}

export class WhisperSpeechProvider {
  id = 'whisper.cpp-1.8.3-base-q5_1';
  source = 'whisper';

  constructor({assetRoot = ASSET_ROOT} = {}) {
    this.assetRoot = assetRoot;
    this.embedded = isSea();
  }

  available() {
    if (process.platform !== 'win32') return false;
    const embedded = this.embedded ? new Set(getAssetKeys()) : null;
    return Object.keys(WHISPER_FILES).every(name => embedded
      ? embedded.has(`speech-assets/${name}`) : existsSync(join(this.assetRoot, name)));
  }

  async open(cache) {
    const work = await mkdtemp(join(cache, 'speech-'));
    const close = () => rm(work, {recursive: true, force: true});
    try {
      for (const [name, expected] of Object.entries(WHISPER_FILES)) {
        const asset = this.embedded
          ? Buffer.from(getAsset(`speech-assets/${name}`))
          : await readFile(join(this.assetRoot, name));
        if (createHash('sha256').update(asset).digest('hex') !== expected) {
          throw new Error('Speech asset integrity check failed');
        }
        await writeFile(join(work, name), asset, {flag: 'wx'});
      }
      const exe = join(work, 'whisper-cli.exe');
      const systemRoot = process.env.SystemRoot;
      return {
        close,
        recognize: async (pcm, language, signal) => {
          const input = join(work, 'input.wav');
          const output = join(work, 'result');
          await rm(`${output}.json`, {force: true});
          await writeFile(input, wrapPcm(pcm));
          await execute(exe, [
            '-m', WHISPER_MODEL, '-f', 'input.wav',
            '-l', language, '-t', '4', '-ng', '-oj', '-of', 'result'
          ], {
            cwd: dirname(exe), windowsHide: true, signal, timeout: 240000, maxBuffer: 512 * 1024,
            env: {SystemRoot: systemRoot, PATH: join(systemRoot, 'System32'), TEMP: work, TMP: work}
          });
          const result = JSON.parse(await readFile(`${output}.json`, 'utf8'));
          const duration = Math.floor(pcm.length * 1000 / (SAMPLES_PER_SECOND * 2));
          const cues = result.transcription.flatMap(row => {
            const startMs = row.offsets.from;
            const endMs = Math.min(duration, row.offsets.to);
            if (![startMs, endMs].every(Number.isSafeInteger) || startMs < 0 || endMs <= startMs) return [];
            const text = String(row.text ?? '').trim();
            return text ? [{startMs, endMs, text}] : [];
          });
          return {cues, language: result.result?.language ?? null};
        }
      };
    } catch (error) {
      await close().catch(() => {});
      throw error;
    }
  }
}
