const SAMPLE_RATE = 16000;
const MAX_BYTES = 256 * 1024 * 1024;

export async function prepareSpeechWave(file) {
  if (!file || file.size > MAX_BYTES) throw new Error('Invalid media size');
  // Long normalized WAV files can stream directly without decoding in the browser.
  const head = new DataView(await file.slice(0, 36).arrayBuffer());
  if (head.byteLength >= 36 && head.getUint32(0) === 0x52494646 &&
      head.getUint32(8) === 0x57415645 && head.getUint32(12) === 0x666d7420 &&
      head.getUint16(20, true) === 1 && head.getUint16(22, true) === 1 &&
      head.getUint32(24, true) === SAMPLE_RATE && head.getUint16(34, true) === 16) return file;
  if (file.size > 64 * 1024 * 1024) throw new Error('Media exceeds browser decode limit');
  const context = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
  const audio = await context.decodeAudioData(await file.arrayBuffer());
  if (audio.length * 2 + 44 > MAX_BYTES) throw new Error('Decoded media exceeds PCM limit');
  const pcm = new ArrayBuffer(audio.length * 2 + 44);
  const wave = new DataView(pcm);
  wave.setUint32(0, 0x52494646);
  wave.setUint32(4, pcm.byteLength - 8, true);
  wave.setUint32(8, 0x57415645);
  wave.setUint32(12, 0x666d7420);
  wave.setUint32(16, 16, true);
  wave.setUint16(20, 1, true);
  wave.setUint16(22, 1, true);
  wave.setUint32(24, SAMPLE_RATE, true);
  wave.setUint32(28, SAMPLE_RATE * 2, true);
  wave.setUint16(32, 2, true);
  wave.setUint16(34, 16, true);
  wave.setUint32(36, 0x64617461);
  wave.setUint32(40, pcm.byteLength - 44, true);
  const channels = Array.from({length: audio.numberOfChannels}, (_, i) => audio.getChannelData(i));
  for (let n = 0; n < audio.length; n++) {
    let sample = 0;
    for (const channel of channels) sample += channel[n];
    sample = Math.max(-1, Math.min(1, sample / channels.length));
    wave.setInt16(44 + 2 * n, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return pcm;
}
