// Match on a disposable string. Offsets returned to the UI always index the
// original UTF-16 string, rounded out to whole graphemes.
const graphemes = new Intl.Segmenter('und', {granularity: 'grapheme'});

export function fold(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ');
}

function offsets(text) {
  const starts = [], ends = [];
  let space = false;
  for (const {segment, index} of graphemes.segment(text)) {
    const end = index + segment.length;
    for (const unit of fold(segment).split('')) {
      if (space && unit === ' ') {
        ends[ends.length - 1] = end;
        continue;
      }
      starts.push(index);
      ends.push(end);
      space = unit === ' ';
    }
  }
  return {starts, ends};
}

export function highlights(text, term, normalized = fold(text)) {
  if (!term || !normalized.includes(term)) return [];
  const {starts, ends} = offsets(text);
  const ranges = [];
  for (let at = normalized.indexOf(term); at >= 0; at = normalized.indexOf(term, at + 1)) {
    const start = starts[at], end = ends[at + term.length - 1];
    const previous = ranges.at(-1);
    if (previous && start <= previous[1]) previous[1] = end;
    else ranges.push([start, end]);
  }
  return ranges;
}

// Only matches that actually straddle the boundary. Both original cues keep
// their own identifiers, text and clocks, even for a compatibility expansion.
export function bridge(left, right, term) {
  if (term.length < 2 || !right || right.startMs < left.startMs ||
      right.startMs - left.endMs > 1500 || right.startMs < left.endMs - 250) return null;
  const a = fold(left.text), b = fold(right.text);
  const window = a.slice(1 - term.length) + b.slice(0, term.length - 1);
  const split = Math.min(a.length, term.length - 1);
  const at = window.indexOf(term);
  if (at < 0 || at >= split || at + term.length <= split) return null;
  const n = split - at;
  const x = offsets(left.text), y = offsets(right.text);
  return [[x.starts[a.length - n], left.text.length], [0, y.ends[term.length - n - 1]]];
}
