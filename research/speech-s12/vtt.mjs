import {readFileSync} from 'node:fs';

// Research subset of WebVTT for plain, timed cues in an authorized local export.
export function readVtt(source) {
  const [header, ...blocks] = source.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n(?:[ \t]*\r?\n)+/);
  if (!/^WEBVTT(?:[ \t]|$)/.test(header.split(/\r?\n/, 1)[0])) throw new Error('Missing WEBVTT header');
  function milliseconds(value) {
    const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(value);
    if (!match) throw new Error('Invalid WebVTT timestamp');
    const [, hours = 0, minutes, seconds, fraction] = match;
    return ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 + Number(fraction);
  }
  const cues = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    if (/^(NOTE(?:\s|$)|STYLE$|REGION$)/.test(lines[0])) continue;
    const timingIndex = lines[0].includes('-->') ? 0 : 1;
    const timing = /^(\S+)\s+-->\s+(\S+)(?:\s.*)?$/.exec(lines[timingIndex] ?? '');
    if (!timing) throw new Error('Missing cue timing');
    const startMs = milliseconds(timing[1]);
    const endMs = milliseconds(timing[2]);
    if (!Number.isSafeInteger(endMs) || endMs <= startMs) throw new Error('Invalid cue interval');
    cues.push({startMs, endMs, text: lines.slice(timingIndex + 1).join('\n')});
  }
  return cues;
}

if (process.argv[2] === '--file') {
  const cues = readVtt(readFileSync(process.argv[3], 'utf8'));
  console.log(JSON.stringify({cues: cues.length, firstStartMs: cues[0]?.startMs ?? null,
    lastEndMs: cues.reduce((end, cue) => Math.max(end, cue.endMs), 0)}));
}
