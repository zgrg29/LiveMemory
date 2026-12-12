/**
 * Speech/summary text budgets.
 *
 * One source of truth for the JSON Schema limits, the prompt targets, the
 * deterministic repair and the local compression request. Before this module,
 * the final speech summary had a hard 400-character schema limit while the
 * prompt also asked for "at most 400 characters": the model had no margin, and
 * a normal 41-minute Japanese stream produces roughly 550-700 characters. Every
 * final merge was therefore rejected with SCHEMA_MAX_LENGTH and retried with the
 * same prompt until the job failed.
 *
 * The three values have distinct jobs:
 *   - target: what the prompt asks for in normal reports (readability);
 *   - soft:   a warning-level ceiling. Content above it is compressed when it
 *             is still inside the hard limit;
 *   - hard:   the JSON Schema ceiling. It protects the database and the renderer
 *             from runaway output, not report quality.
 *
 * All three are measured in Unicode code points (JSON Schema semantics), not
 * UTF-16 code units. Japanese/Chinese and emoji therefore get the same effective
 * budget as English.
 *
 * Compatibility: these values only ever rise. Results saved under the old
 * 400/220-character limits remain valid, and cached intermediate summaries keep
 * their original text. No database migration is required.
 */
export const SPEECH_PROMPT_VERSION = 'lm-speech-v3';

export const SPEECH_LIMITS = Object.freeze({
  /** Whole-recording final summary (merge tree root / fused report). */
  summary: Object.freeze({target: 1500, soft: 2200, hard: 3000}),
  /** A single analysed chunk of the transcript (about 3-8 minutes). */
  segmentSummary: Object.freeze({target: 420, soft: 640, hard: 900}),
  /** One node of the bounded summary tree. */
  interimSummary: Object.freeze({target: 360, soft: 640, hard: 900}),
  title: Object.freeze({target: 120, soft: 220, hard: 300}),
  description: Object.freeze({target: 280, soft: 500, hard: 700}),
  keyPoint: Object.freeze({target: 80, soft: 160, hard: 240}),
  /** Per-request array caps. Exceeding them is repaired, never fatal. */
  sectionItems: 2,
  cues: 6,
  keyPoints: 5,
  /** Assembled report caps (program-owned; not a model request limit). */
  assembledItems: 4096
});

/** Prompt text for a length budget, e.g. "aim for 900-1500 characters". */
export function lengthInstruction(limit, {recommended = true} = {}) {
  const low = Math.max(1, Math.min(limit.target, Math.floor(limit.soft * 0.45)));
  const range = recommended && low < limit.target ? `${low}-${limit.target}` : `${limit.target}`;
  return `aim for ${range} characters and never exceed ${limit.soft}`;
}

/** The schema limit for a field, by context. */
export function summaryLimit(kind = 'final') {
  if (kind === 'final') return SPEECH_LIMITS.summary;
  if (kind === 'segment') return SPEECH_LIMITS.segmentSummary;
  return SPEECH_LIMITS.interimSummary;
}

/**
 * Collect the string fields that exceed their hard limit, in a stable order.
 * Only summary/title/description/keyPoints are repairable text; evidence,
 * enums and required-field presence are never "fixed" by trimming.
 */
export function overlongTextFields(value, {limitKind = 'final'} = {}) {
  const fields = [];
  const add = (path, text, limit) => {
    if (typeof text !== 'string') return;
    const length = [...text].length;
    if (length > limit.hard) fields.push({path, text, length, limit});
  };
  add('summary', value?.summary, summaryLimit(limitKind));
  for (const section of ['topics', 'sentiment', 'disputes', 'highlights']) {
    const items = Array.isArray(value?.[section]) ? value[section] : [];
    items.forEach((item, index) => {
      if (!item || typeof item !== 'object') return;
      add(`${section}[${index}].title`, item.title, SPEECH_LIMITS.title);
      add(`${section}[${index}].description`, item.description, SPEECH_LIMITS.description);
      if (Array.isArray(item.keyPoints)) {
        item.keyPoints.forEach((point, pointIndex) =>
          add(`${section}[${index}].keyPoints[${pointIndex}]`, point, SPEECH_LIMITS.keyPoint));
      }
    });
  }
  return fields;
}
