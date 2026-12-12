import test from 'node:test';
import assert from 'node:assert/strict';
import {validateAgainstSchema} from '../../src/ai/import/schema-validator.mjs';
import {codePointLength, sliceCodePoints} from '../../src/shared/text.mjs';
import {SPEECH_LIMITS, lengthInstruction, summaryLimit} from '../../src/transcripts/limits.mjs';
import {normalizeSpeechShape, normalizeText} from '../../src/transcripts/repair.mjs';
import {compressOverlongFields} from '../../src/transcripts/repair.mjs';
import {structuredResponse} from '../../src/transcripts/response.mjs';
import {transcriptError} from '../../src/transcripts/store.mjs';

const schema = maxLength => ({type: 'object', properties: {summary: {type: 'string', maxLength}},
  required: ['summary'], additionalProperties: false});
const provider = {providerId: 'deepseek', baseUrl: 'https://api.deepseek.com', modelId: 'deepseek-flash',
  contextLength: 16000, supportsStructuredOutputs: false};
const reply = content => new Response(JSON.stringify({choices: [
  {finish_reason: 'stop', message: {content: JSON.stringify(content)}},
  {finish_reason: 'stop', message: {content: ''}}
].slice(0, 1)}), {headers: {'content-type': 'application/json'}});

test('JSON Schema length uses Unicode code points, not UTF-16 units', () => {
  assert.equal(codePointLength('😀😀😀😀😀'), 5);
  assert.equal('😀😀😀😀😀'.length, 10);
  assert.equal(validateAgainstSchema(schema(5), {summary: '😀😀😀😀😀'}).length, 0);
  assert.equal(validateAgainstSchema(schema(5), {summary: '😀😀😀😀😀😀'})[0].code, 'SCHEMA_MAX_LENGTH');
  assert.equal(sliceCodePoints('😀😀😀', 2), '😀😀');
});

test('speech limits keep a target/soft/hard margin and only rose from the old 400/220 limits', () => {
  for (const limit of [SPEECH_LIMITS.summary, SPEECH_LIMITS.segmentSummary, SPEECH_LIMITS.interimSummary,
    SPEECH_LIMITS.title, SPEECH_LIMITS.description, SPEECH_LIMITS.keyPoint]) {
    assert.ok(limit.target < limit.soft);
    assert.ok(limit.soft < limit.hard);
  }
  assert.ok(SPEECH_LIMITS.summary.hard >= 3000);
  assert.ok(SPEECH_LIMITS.description.hard > 220);
  assert.match(lengthInstruction(SPEECH_LIMITS.summary), /990-1500/);
  assert.equal(summaryLimit('final'), SPEECH_LIMITS.summary);
  assert.equal(summaryLimit('segment'), SPEECH_LIMITS.segmentSummary);
});

test('a 600-character Japanese final summary is valid under the new limit but not the old 400 limit', () => {
  const summary = 'あ'.repeat(600);
  assert.equal(validateAgainstSchema(schema(SPEECH_LIMITS.summary.hard), {summary}).length, 0);
  assert.equal(validateAgainstSchema(schema(400), {summary})[0].params.actual, 600);
});

test('deterministic shape repair caps arrays, merges duplicates and preserves input order', () => {
  const value = {summary: 'Summary', topics: [
    {title: 'A', description: 'First', confidence: 0.6, cues: [1, 1, 2, 3, 4, 5, 6, 7],
      keyPoints: ['p1', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6']},
    {title: 'A', description: 'First', confidence: 0.9, cues: [8]},
    {title: 'B', description: 'Second', confidence: 0.5, cues: [9]},
    {title: 'C', description: 'Third', confidence: 0.4, cues: [10]}
  ], sentiment: null, disputes: [], highlights: []};
  const before = JSON.stringify(value);
  const normalized = normalizeSpeechShape(value);
  assert.equal(JSON.stringify(value), before, 'input is not mutated');
  assert.equal(normalized.topics.length, 2);
  assert.deepEqual(normalized.topics.map(item => item.title), ['A', 'B']);
  assert.deepEqual(normalized.topics[0].cues, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(normalized.topics[0].keyPoints, ['p1', 'p2', 'p3', 'p4', 'p5']);
  assert.deepEqual(normalized.sentiment, []);
});

test('text normalization removes only adjacent duplicate sentences', () => {
  assert.equal(normalizeText('One. Two. Two. Three. Two.'), 'One. Two. Three. Two.');
  assert.equal(normalizeText('同じ。同じ。違う。'), '同じ。違う。');
});

test('a targeted compression request repairs only the overlong field and counts as a retry', async () => {
  const calls = [];
  const fetchImpl = async (_url, {body}) => {
    const request = JSON.parse(body);
    calls.push(request);
    if (request.messages[1].content.includes('"fields"')) {
      return reply({fields: [{path: 'summary', text: '短い要約'.repeat(20)}]});
    }
    return reply({fields: [{path: 'summary', text: 'x'.repeat(600)}]});
  };
  const limit = {target: 200, soft: 300, hard: 400};
  const value = {summary: 'x'.repeat(600)};
  const repaired = await compressOverlongFields({
    value,
    fields: [{path: 'summary', text: value.summary, length: 600, limit}],
    provider,
    request: {apiKey: 'fixture', fetchImpl, messages: [
      {role: 'system', content: 'Compress'}, {role: 'user', content: '{}'}
    ], maxTokens: 1000},
    recordAttempt: () => {},
    attempt: 1
  });
  assert.ok(repaired.summary.length <= limit.hard);
  assert.equal(calls.length, 1);
});

test('structuredResponse uses field-aware repair instead of a second blind schema retry', async () => {
  const calls = [];
  const fetchImpl = async (_url, {body}) => {
    const request = JSON.parse(body);
    calls.push(request);
    if (request.messages[1].content.includes('"fields"')) {
      return reply({fields: [{path: 'summary', text: 'Short summary'}]});
    }
    return reply({summary: 'x'.repeat(600)});
  };
  const limit = {target: 100, soft: 200, hard: 300};
  const validate = value => {
    if (value.summary.length > limit.hard) {
      const error = transcriptError('AUTO_SCHEMA_INVALID');
      error.validation = {code: 'SCHEMA_MAX_LENGTH', path: 'summary', max: limit.hard,
        actual: value.summary.length};
      throw error;
    }
    return value;
  };
  const result = await structuredResponse({
    provider,
    request: {apiKey: 'fixture', fetchImpl, responseSchema: schema(300), maxTokens: 500,
      signal: new AbortController().signal,
      messages: [{role: 'system', content: 'Return JSON'}, {role: 'user', content: 'Input'}]},
    validate,
    progress: {retries: 0},
    recordAttempt: () => {},
    repair: async ({value: raw, error, attempt}) => {
      const {compressOverlongFields} = await import('../../src/transcripts/repair.mjs');
      const merged = await compressOverlongFields({
        value: raw,
        fields: [{path: 'summary', text: raw.summary, length: raw.summary.length, limit}],
        provider,
        request: {apiKey: 'fixture', fetchImpl, messages: [
          {role: 'system', content: 'Compress'}, {role: 'user', content: '{}'}
        ], maxTokens: 500},
        recordAttempt: () => {},
        attempt
      });
      return merged;
    }
  });
  assert.equal(result.summary, 'Short summary');
  assert.equal(calls.length, 2);
  assert.ok(calls[1].messages[1].content.includes('"fields"'));
});
