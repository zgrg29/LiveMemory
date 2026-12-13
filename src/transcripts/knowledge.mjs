import {validateAgainstSchema} from '../ai/import/schema-validator.mjs';
import {transcriptError} from './store.mjs';
import {getResult, listEvidence} from '../storage/repositories/ai-results.mjs';
import {buildSessionAnalysisReport, __internal as analysisReport} from '../analytics/ai/report.mjs';
import {projectReportTimeline, reportTimeline} from './timeline.mjs';
import {SPEECH_LIMITS} from './limits.mjs';

const text = maxLength => ({type: 'string', minLength: 1, maxLength});
const object = properties => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false
});
export const sections = ['topics', 'sentiment', 'disputes', 'highlights'];
const entry = object({
  title: text(SPEECH_LIMITS.title.hard),
  description: text(SPEECH_LIMITS.description.hard),
  confidence: {type: 'number', minimum: 0, maximum: 1},
  cues: {type: 'array', minItems: 1, maxItems: SPEECH_LIMITS.cues, items: {type: 'integer', minimum: 1}}
});
// One analysed chunk or one fusion node. The summary ceiling is the interim
// budget; only the assembled whole-recording report may use the larger final
// budget. Both are far above the old 400-character limit, which normal Japanese
// and Chinese summaries exceeded.
export const speechSchema = object({
  summary: text(SPEECH_LIMITS.summary.hard),
  ...Object.fromEntries(sections.map(section => [section, {type: 'array', maxItems: SPEECH_LIMITS.sectionItems, items: entry}]))
});
const detailedEntry = object({...entry.properties,
  keyPoints: {type: 'array', maxItems: SPEECH_LIMITS.keyPoints, items: text(SPEECH_LIMITS.keyPoint.hard)}});
export const speechExtractionSchema = object({
  ...speechSchema.properties,
  summary: text(SPEECH_LIMITS.segmentSummary.hard),
  ...Object.fromEntries(sections.map(section => [
    section, {...speechSchema.properties[section], items: detailedEntry}
  ]))
});

const diagnosticPath = /^(?:summary|(?:topics|sentiment|disputes|highlights)(?:\[\d{1,4}\](?:\.(?:title|description|confidence|cues|keyPoints)(?:\[\d{1,4}\])?)?)?)$/;

// A request can emit at most two entries per section. A completed report
// assembles validated entries from up to 2048 requests.
function knowledgeSchema(maxItems, summaryMax) {
  const compatibleEntry = {...detailedEntry, required: entry.required};
  return object({
    ...speechSchema.properties,
    summary: text(summaryMax),
    ...Object.fromEntries(sections.map(section => [section, {type: 'array', maxItems, items: compatibleEntry}]))
  });
}
const speechPartSchema = knowledgeSchema(SPEECH_LIMITS.sectionItems, SPEECH_LIMITS.interimSummary.hard);
const fusionPartSchema = knowledgeSchema(SPEECH_LIMITS.sectionItems, SPEECH_LIMITS.summary.hard);
const speechReportSchema = knowledgeSchema(SPEECH_LIMITS.assembledItems, SPEECH_LIMITS.summary.hard);

function invalidKnowledge(code, path = '', params = {}) {
  const error = transcriptError('AUTO_SCHEMA_INVALID');
  error.validation = {...params, code, path: diagnosticPath.test(path) ? path : ''};
  return error;
}

export function normalizeSpeech(value) {
  const normalized = {...value};
  for (const section of sections) {
    if (normalized[section] == null) normalized[section] = [];
    else if (typeof normalized[section] === 'object' && !Array.isArray(normalized[section])) {
      normalized[section] = [normalized[section]];
    }
  }
  return normalized;
}

export function validateSpeech(value, allowedCues, {assembled = false, fusion = false} = {}) {
  const [issue] = validateAgainstSchema(assembled ? speechReportSchema : fusion ? fusionPartSchema : speechPartSchema, value);
  if (issue) throw invalidKnowledge(issue.code, issue.path, issue.params);
  if (!value.summary.trim()) throw invalidKnowledge('SCHEMA_MIN_LENGTH', 'summary', {min: 1, actual: 0});
  for (const section of sections) {
    for (const [index, item] of value[section].entries()) {
      const path = `${section}[${index}]`;
      for (const field of ['title', 'description']) {
        if (!item[field].trim()) {
          throw invalidKnowledge('SCHEMA_MIN_LENGTH', `${path}.${field}`, {min: 1, actual: 0});
        }
      }
      if (item.keyPoints?.some(point => !point.trim())) {
        throw invalidKnowledge('SCHEMA_MIN_LENGTH', `${path}.keyPoints`, {min: 1, actual: 0});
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

export function validateFusion(value, candidates, {assembled = false, requireBothSources = false} = {}) {
  validateSpeech(value, new Set(sections.flatMap(section => candidates[section].map(item => item.id))), {assembled, fusion: true});
  for (const section of sections) {
    const used = new Set();
    const valid = new Map(candidates[section].map(item => [item.id, item.source]));
    for (const [index, item] of value[section].entries()) {
      for (const id of item.cues) {
        if (!valid.has(id) || used.has(id)) throw invalidKnowledge('FUSION_REFERENCE', `${section}[${index}].cues`);
        used.add(id);
      }
      if (requireBothSources && new Set(item.cues.map(id => valid.get(id))).size < 2) {
        throw invalidKnowledge('FUSION_REFERENCE', `${section}[${index}].cues`);
      }
    }
  }
  return value;
}

export function retainSupportedAssociations(value, candidates) {
  // A rejected association never replaces its independent source rows, even
  // if other associations in the node pass. Invalid envelope shapes still
  // go to the node validator and bounded repair.
  return {...value, ...Object.fromEntries(sections.map(section => {
    if (!Array.isArray(value[section]) || value[section].length > speechSchema.properties[section].maxItems) {
      return [section, value[section]];
    }
    const allowed = new Map(candidates[section].map(candidate => [candidate.id, candidate.source]));
    const used = new Set();
    const supported = value[section].filter(item => {
      if (validateAgainstSchema(entry, item).length || !item.title.trim() || !item.description.trim()) return false;
      const ids = [...new Set(item.cues)];
      if (ids.length !== item.cues.length || ids.some(id => !allowed.has(id) || used.has(id)) ||
          new Set(ids.map(id => allowed.get(id))).size !== 2) return false;
      for (const id of ids) used.add(id);
      return true;
    });
    return [section, supported];
  }))};
}

export function currentSpeechRevision(db, sessionId, {combinedOnly = false} = {}) {
  return db.prepare(`
    SELECT j.id, j.locale, j.report, j.created_at AS createdAt, t.id AS transcriptId,
      t.language
    FROM transcript_jobs j JOIN session_transcripts t ON t.id = j.transcript_id
    WHERE j.session_id = ? AND j.status = 'complete'
      AND CASE WHEN json_valid(j.report) THEN json_extract(j.report, '$.format') IN ('speech-v1', 'speech-v2') ELSE 0 END
      AND CASE WHEN ? = 0 THEN 1 WHEN json_valid(j.report) THEN json_type(j.report, '$.fusion') = 'object' ELSE 0 END
    ORDER BY coalesce(json_extract(j.report, '$.updatedAt'), j.created_at) DESC, j.rowid DESC LIMIT 1
  `).get(sessionId, Number(combinedOnly));
}

export function savedSpeechSource(db, sessionId) {
  const rows = db.prepare(`
    SELECT j.id, j.locale, j.transcript_id AS transcriptId, p.digest, t.cue_count AS cueCount,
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
      const allowed = {has: cue => Number.isInteger(cue) && cue >= 1 && cue <= row.cueCount};
      validateSpeech(JSON.parse(row.digest), allowed, {assembled: true});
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

export function speechReport(db, sessionId, {sourceId = null, voiceOnly = false, combinedOnly = false, resolveRefs = true, playbackUrl} = {}) {
  const row = sourceId ? db.prepare(`
    SELECT j.id, j.locale, p.digest AS report, j.created_at AS createdAt,
      t.id AS transcriptId, t.language
    FROM transcript_jobs j
    JOIN transcript_job_parts p ON p.job_id = j.id AND p.part = -2
    JOIN session_transcripts t ON t.id = j.transcript_id AND t.session_id = j.session_id
    WHERE j.session_id = ? AND j.id = ?
  `).get(sessionId, sourceId) : currentSpeechRevision(db, sessionId, {combinedOnly});
  if (!row) return null;
  const cues = resolveRefs ? JSON.parse(db.prepare('SELECT cues_json FROM session_transcripts WHERE id = ?')
    .get(row.transcriptId).cues_json) : null;
  const {summary, fusion, fusionFormat, chatResultId, speechSourceId, updatedAt, ...knowledge} = JSON.parse(row.report);
  const report = {summary};
  let timeline;
  for (const section of sections) {
    report[section] = knowledge[section].map(item => {
      const refs = cues ? [...new Set(item.cues)].sort((a, b) => a - b).map(seq => {
        const cue = cues[seq - 1];
        return {transcriptId: row.transcriptId, seq, mediaMs: cue.startMs, mediaEndMs: cue.endMs, available: true,
          contentAvailable: true, content: cue.text};
      }) : [];
      const mediaStartMs = refs[0]?.mediaMs;
      const mediaEndMs = refs.length ? Math.max(...refs.map(ref => ref.mediaEndMs)) : undefined;
      return {
        title: item.title, summary: item.description, reason: item.description,
        note: item.description, sampleSize: null,
        keyPoints: item.keyPoints ?? [], viewpoints: [], confidence: item.confidence, sourceTypes: ['speech'],
        evidence: 'inferred', refs, mediaStartMs, mediaEndMs
      };
    });
  }
  const chat = !voiceOnly && fusion && chatKnowledge(db, chatResultId, resolveRefs);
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
          const speechItems = sources.filter(source => source.source === 'speech').map(source => source.item);
          return {...(mediaTime ?? sources[0]).item,
            startedAt: chatTime?.item.startedAt, endedAt: chatTime?.item.endedAt,
            mediaStartMs: speechItems.length && resolveRefs ? Math.min(...speechItems.map(entry => entry.mediaStartMs)) : undefined,
            mediaEndMs: speechItems.length && resolveRefs ? Math.max(...speechItems.map(entry => entry.mediaEndMs)) : undefined,
            sourceTypes: [...new Set(sources.map(source => source.source))],
            title: item.title, summary: item.description, note: item.description,
            reason: item.description, confidence: item.confidence, evidence: 'inferred',
            ...(fusionFormat === 2 ? {keyPoints: [...new Set(sources.flatMap(({item: detail}) =>
              [detail.summary, ...(detail.keyPoints ?? [])].filter(Boolean)))]} : {}),
            refs: sources.flatMap(source => source.item.refs ?? [])};
        }),
        ...candidates[section].filter(item => !used.has(item.id)).map(({source, item}) => ({...item, sourceTypes: [source]}))
      ];
    }
    report.summary = fusion.summary;
  }
  if (resolveRefs) {
    timeline = reportTimeline(db, sessionId, row.transcriptId);
    const mediaEnd = cues.reduce((end, cue) => Math.max(end, cue.endMs), 0);
    projectReportTimeline(report, timeline, mediaEnd, playbackUrl);
  }
  return {id: row.id, speechSourceId: speechSourceId ?? row.id, transcriptId: row.transcriptId,
    locale: row.locale, createdAt: updatedAt ?? row.createdAt, language: row.language,
    alignment: timeline?.source ?? null,
    chatResultId: chat ? chatResultId : null, report};
}
