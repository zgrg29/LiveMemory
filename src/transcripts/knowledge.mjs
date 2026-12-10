import {validateAgainstSchema} from '../ai/import/schema-validator.mjs';
import {transcriptError} from './store.mjs';
import {getResult, listEvidence} from '../storage/repositories/ai-results.mjs';
import {buildSessionAnalysisReport, __internal as analysisReport} from '../analytics/ai/report.mjs';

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

export function currentSpeechRevision(db, sessionId) {
  return db.prepare(`
    SELECT j.id, j.locale, j.report, j.created_at AS createdAt, t.id AS transcriptId,
      t.language
    FROM transcript_jobs j JOIN session_transcripts t ON t.id = j.transcript_id
    WHERE j.session_id = ? AND j.status = 'complete'
      AND CASE WHEN json_valid(j.report) THEN json_extract(j.report, '$.format') = 'speech-v1' ELSE 0 END
    ORDER BY coalesce(json_extract(j.report, '$.updatedAt'), j.created_at) DESC, j.rowid DESC LIMIT 1
  `).get(sessionId);
}

export function savedSpeechSource(db, sessionId) {
  const rows = db.prepare(`
    SELECT j.id, j.locale, j.transcript_id AS transcriptId, p.digest, t.cues_json AS cues,
      json_extract(m.digest, '$.speechSourceId') AS sourceId
    FROM transcript_jobs j
    JOIN transcript_job_parts m ON m.job_id = j.id AND m.part = -1
    JOIN transcript_job_parts p ON p.job_id = j.id AND p.part = -2
    JOIN session_transcripts t ON t.id = j.transcript_id AND t.session_id = j.session_id
    WHERE j.session_id = ? AND j.mode = 'subtitle'
    ORDER BY j.created_at DESC, j.rowid DESC
  `).all(sessionId);
  for (const row of rows) {
    try {
      const cues = JSON.parse(row.cues);
      validateSpeech(JSON.parse(row.digest), new Set(cues.map((_, index) => index + 1)));
    } catch {
      continue;
    }
    const original = rows.find(item => item.id === row.sourceId) ??
      rows.findLast(item => item.transcriptId === row.transcriptId && item.digest === row.digest);
    return {id: original.id, transcriptId: row.transcriptId, locale: original.locale};
  }
  return null;
}

export function sourcePlan(db, sessionId, {chat, speech, rerunChat = false, rerunSpeech = false}) {
  const chatResultId = buildSessionAnalysisReport(db, sessionId, {translationInputOnly: true})?.result?.id ?? null;
  const speechSource = savedSpeechSource(db, sessionId);
  const current = currentSpeechRevision(db, sessionId);
  const published = current && JSON.parse(current.report);
  const analyzeChat = Boolean(chat && (rerunChat || !chatResultId));
  const analyzeSpeech = Boolean(speech && (rerunSpeech || !speechSource));
  const hasSpeech = Boolean(speechSource || analyzeSpeech);
  const hasChat = Boolean(chatResultId || analyzeChat);
  const update = hasSpeech && (analyzeSpeech || !published || analyzeChat ||
    (published.speechSourceId ?? current.id) !== speechSource?.id ||
    (published.fusion ? published.chatResultId : null) !== chatResultId);
  return {chatResultId, speechSource, currentId: current?.id ?? null, analyzeChat, analyzeSpeech, update, fuse: update && hasChat,
    transcriptId: speechSource?.transcriptId ?? db.prepare(`
      SELECT id FROM session_transcripts WHERE session_id = ? ORDER BY id DESC LIMIT 1
    `).get(sessionId)?.id ?? null};
}

export function speechReport(db, sessionId, {sourceId = null, voiceOnly = false} = {}) {
  const row = sourceId ? db.prepare(`
    SELECT j.id, j.locale, p.digest AS report, j.created_at AS createdAt,
      t.id AS transcriptId, t.language
    FROM transcript_jobs j
    JOIN transcript_job_parts p ON p.job_id = j.id AND p.part = -2
    JOIN session_transcripts t ON t.id = j.transcript_id AND t.session_id = j.session_id
    WHERE j.session_id = ? AND j.id = ?
  `).get(sessionId, sourceId) : currentSpeechRevision(db, sessionId);
  if (!row) return null;
  const cues = JSON.parse(db.prepare('SELECT cues_json FROM session_transcripts WHERE id = ?')
    .get(row.transcriptId).cues_json);
  const {summary, fusion, chatResultId, speechSourceId, updatedAt, ...knowledge} = JSON.parse(row.report);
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
  const chat = !voiceOnly && fusion && chatKnowledge(db, chatResultId, true);
  if (chat) {
    const candidates = fusionCandidates(report, chat);
    for (const section of sections) {
      const used = new Set(fusion[section].flatMap(item => item.cues));
      const byId = new Map(candidates[section].map(item => [item.id, item]));
      report[section] = [
        ...fusion[section].map(item => {
          const sources = item.cues.map(id => byId.get(id));
          const chatTime = sources.find(source => source.source === 'chat' && source.item.startedAt);
          const mediaTime = sources.find(source => source.source === 'speech');
          return {...(mediaTime ?? sources[0]).item,
            startedAt: chatTime?.item.startedAt, endedAt: chatTime?.item.endedAt,
            sourceTypes: [...new Set(sources.map(source => source.source))],
            title: item.title, summary: item.description, note: item.description,
            reason: item.description, confidence: item.confidence, evidence: 'inferred',
            refs: sources.flatMap(source => source.item.refs ?? [])};
        }),
        ...candidates[section].filter(item => !used.has(item.id)).map(item => item.item)
      ];
    }
    report.summary = fusion.summary;
  }
  return {id: row.id, speechSourceId: speechSourceId ?? row.id, transcriptId: row.transcriptId,
    locale: row.locale, createdAt: updatedAt ?? row.createdAt, language: row.language,
    chatResultId: chat ? chatResultId : null, report};
}
