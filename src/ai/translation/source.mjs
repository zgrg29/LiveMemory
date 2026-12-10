import {buildSessionAnalysisReport} from '../../analytics/ai/report.mjs';
import {savedSpeechSource, speechReport} from '../../transcripts/knowledge.mjs';
import {TRANSLATION_VERSION} from './fields.mjs';

export function speechTranslationPayload(sessionId, view, speech) {
  return {
    session: {id: sessionId},
    result: {id: `${view}:${speech.id}`, locale: speech.locale},
    report: speech.report,
    translatorVersion: `${TRANSLATION_VERSION}:${view}:${speech.id}`,
    speechView: true
  };
}

export function readTranslationSource(db, sessionId, view) {
  if (view === 'chat') return buildSessionAnalysisReport(db, sessionId, {translationInputOnly: true});
  if (view === 'voice') {
    const source = savedSpeechSource(db, sessionId);
    const speech = source
      ? speechReport(db, sessionId, {sourceId: source.id, resolveRefs: false})
      : speechReport(db, sessionId, {voiceOnly: true, resolveRefs: false});
    return speech && speechTranslationPayload(sessionId, view, speech);
  }
  if (view === 'combined') {
    const speech = speechReport(db, sessionId, {combinedOnly: true, resolveRefs: false});
    return speech?.chatResultId ? speechTranslationPayload(sessionId, view, speech) : null;
  }
  return null;
}
