import {validateAgainstSchema} from '../ai/import/schema-validator.mjs';
import {transcriptError} from './store.mjs';
import {getResult, listEvidence} from '../storage/repositories/ai-results.mjs';
import {__internal as analysisReport} from '../analytics/ai/report.mjs';

const text = {type: 'string', minLength: 1, maxLength: 220};
const object = properties => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false
});
export const sections = ['topics', 'sentiment', 'disputes', 'highlights'];
const entry = object({
  title: text,
  description: text,
  confidence: {type: 'number', minimum: 0, maximum: 1},
  cues: {type: 'array', minItems: 1, maxItems: 4, items: {type: 'integer', minimum: 1}}
});
export const speechSchema = object({
  summary: {...text, maxLength: 400},
  ...Object.fromEntries(sections.map(section => [section, {type: 'array', maxItems: 2, items: entry}]))
});

const diagnosticPath = /^(?:summary|(?:topics|sentiment|disputes|highlights)(?:\[\d{1,3}\](?:\.(?:title|description|confidence|cues)(?:\[\d{1,3}\])?)?)?)$/;

function invalidKnowledge(code, path = '') {
  const error = transcriptError('AUTO_SCHEMA_INVALID');
  error.validation = {code, path: diagnosticPath.test(path) ? path : ''};
  return error;
}

export function normalizeSpeech(value) {
  const normalized = {...value};
  for (const section of sections) {
    if (normalized[section] == null) normalized[section] = [];
  }
  return normalized;
}

export function validateSpeech(value, allowedCues) {
  const [issue] = validateAgainstSchema(speechSchema, value);
  if (issue) throw invalidKnowledge(issue.code, issue.path);
  if (!value.summary.trim()) throw invalidKnowledge('SCHEMA_MIN_LENGTH', 'summary');
  for (const section of sections) {
    for (const [index, item] of value[section].entries()) {
      const path = `${section}[${index}]`;
      for (const field of ['title', 'description']) {
        if (!item[field].trim()) throw invalidKnowledge('SCHEMA_MIN_LENGTH', `${path}.${field}`);
      }
      const badCue = item.cues.findIndex(cue => !allowedCues.has(cue));
      if (badCue >= 0) throw invalidKnowledge('EVIDENCE_OUTSIDE_INPUT', `${path}.cues[${badCue}]`);
    }
  }
  return value;
}

export function chatKnowledge(db, resultId, resolveRefs = false) {
  const row = getResult(db, resultId, {includeJson: true});
  if (!row) return null;
  return analysisReport.decorate(db, row.result, resolveRefs ? listEvidence(db, resultId) : [], {resolveRefs});
}

export function fusionCandidates(speech, chat) {
  let id = 0;
  return Object.fromEntries(sections.map(section => [section, [
    ...speech[section].map((item, index) => ({item, index, source: 'speech'})),
    ...chat[section].map((item, index) => ({item, index, source: 'chat'}))
  ].map(candidate => ({...candidate, id: ++id}))]));
}

export function validateFusion(value, candidates) {
  validateSpeech(value, new Set(sections.flatMap(section => candidates[section].map(item => item.id))));
  for (const section of sections) {
    const used = new Set();
    const valid = new Set(candidates[section].map(item => item.id));
    for (const [index, item] of value[section].entries()) {
      for (const id of item.cues) {
        if (!valid.has(id) || used.has(id)) throw invalidKnowledge('FUSION_REFERENCE', `${section}[${index}].cues`);
        used.add(id);
      }
    }
  }
  return value;
}

export function speechReport(db, sessionId) {
  const row = db.prepare(`
    SELECT j.id, j.locale, j.report, j.created_at AS createdAt, t.id AS transcriptId,
      t.language, t.cues_json AS cues
    FROM transcript_jobs j JOIN session_transcripts t ON t.id = j.transcript_id
    WHERE j.session_id = ? AND j.status = 'complete'
      AND CASE WHEN json_valid(j.report) THEN json_extract(j.report, '$.format') = 'speech-v1' ELSE 0 END
    ORDER BY j.created_at DESC, j.rowid DESC LIMIT 1
  `).get(sessionId);
  if (!row) return null;
  const cues = JSON.parse(row.cues);
  const {summary, fusion, chatResultId, ...knowledge} = JSON.parse(row.report);
  const report = {summary};
  for (const section of sections) {
    report[section] = knowledge[section].map(item => {
      const refs = [...new Set(item.cues)].sort((a, b) => a - b).map(seq => {
        const cue = cues[seq - 1];
        return {transcriptId: row.transcriptId, seq, mediaMs: cue.startMs, mediaEndMs: cue.endMs, available: true,
          contentAvailable: true, content: cue.text};
      });
      const mediaStartMs = refs[0].mediaMs;
      const mediaEndMs = Math.max(...refs.map(ref => ref.mediaEndMs));
      return {
        title: item.title, summary: item.description, reason: item.description,
        note: item.description, sampleSize: null,
        keyPoints: [], viewpoints: [], confidence: item.confidence,
        evidence: 'inferred', refs, mediaStartMs, mediaEndMs
      };
    });
  }
  const chat = fusion && chatKnowledge(db, chatResultId, true);
  if (chat) {
    const candidates = fusionCandidates(report, chat);
    for (const section of sections) {
      const used = new Set(fusion[section].flatMap(item => item.cues));
      const byId = new Map(candidates[section].map(item => [item.id, item.item]));
      report[section] = [
        ...fusion[section].map(item => {
          const sources = item.cues.map(id => byId.get(id));
          const timed = sources.find(source => source.mediaStartMs !== undefined) ?? sources[0];
          return {...timed, title: item.title, summary: item.description, note: item.description,
            reason: item.description, confidence: item.confidence, evidence: 'inferred',
            refs: sources.flatMap(source => source.refs ?? [])};
        }),
        ...candidates[section].filter(item => !used.has(item.id)).map(item => item.item)
      ];
    }
    report.summary = fusion.summary;
  }
  return {id: row.id, transcriptId: row.transcriptId, locale: row.locale, createdAt: row.createdAt, language: row.language,
    chatResultId: chat ? chatResultId : null, report};
}
