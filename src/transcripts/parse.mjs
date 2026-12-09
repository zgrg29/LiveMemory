const TIME = '(?:\\d{2,}:)?[0-5]\\d:[0-5]\\d[.,]\\d{3}';
const TIMING = new RegExp(`^(${TIME})[ \\t]+-->[ \\t]+(${TIME})(?:[ \\t].*)?$`);
export const MAX_SUBTITLE_BYTES = 4 * 1024 * 1024;

function clock(text) {
  const [seconds, minutes, hours = 0] = text.replace(',', '.').split(':').reverse();
  return Number(hours) * 3600000 + Number(minutes) * 60000 + Number(seconds.replace('.', ''));
}

export function parseSubtitles(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_SUBTITLE_BYTES || text.includes('\0')) {
    throw new Error('Invalid subtitle size or encoding');
  }
  const blocks = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim().split(/\n\n+/);
  const webvtt = /^WEBVTT(?:[ \t]|$)/.test(blocks[0].split('\n', 1)[0]);
  if (webvtt) blocks.shift();
  const cues = [];
  for (const block of blocks) {
    if (webvtt && /^(?:NOTE(?:\s|$)|STYLE(?:\n|$)|REGION(?:\n|$))/.test(block)) continue;
    const lines = block.split('\n');
    const index = lines[0].includes('-->') ? 0 : 1;
    const timing = TIMING.exec(lines[index] ?? '');
    const content = lines.slice(index + 1).join('\n');
    if (!timing || content.length > 8000 || cues.length >= 50000) {
      throw new Error('Invalid subtitle cue');
    }
    const startMs = clock(timing[1]);
    const endMs = clock(timing[2]);
    if (!Number.isSafeInteger(endMs) || endMs <= startMs) throw new Error('Invalid cue interval');
    // YouTube WebVTT can include timed blank cues that clear the display.
    if (content.trim()) cues.push({startMs, endMs, text: content});
  }
  if (!cues.length) throw new Error('Empty subtitles');
  return cues;
}
