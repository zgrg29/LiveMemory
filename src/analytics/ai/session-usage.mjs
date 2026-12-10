const tokenFields = ['inputTokens', 'outputTokens', 'cachedInputTokens', 'cacheWriteInputTokens', 'reasoningTokens', 'retryTokens'];

function combine(entries) {
  const result = {requests: 0, unknownUsageRequests: 0, missingRecords: 0, pricedRequests: 0, estimatedCost: {}};
  for (const entry of entries) {
    if (!entry) {
      result.missingRecords++;
      continue;
    }
    result.requests += entry.requests ?? 0;
    result.unknownUsageRequests += entry.unknownUsageRequests ?? entry.requests ?? 0;
    result.pricedRequests += entry.pricedRequests ?? 0;
    result.missingRecords += entry.missingRecords ?? 0;
    for (const field of tokenFields) {
      if (Number.isFinite(entry[field])) result[field] = (result[field] ?? 0) + entry[field];
    }
    for (const [currency, amount] of Object.entries(entry.estimatedCost ?? {})) {
      result.estimatedCost[currency] = (result.estimatedCost[currency] ?? 0) + amount;
    }
  }
  return result;
}

function normalize(row) {
  if (!row.usage) return null;
  const usage = JSON.parse(row.usage);
  return {
    ...usage,
    requests: usage.attempts ?? usage.requests,
    unknownUsageRequests: usage.unknownUsageAttempts ?? 0,
    pricedRequests: usage.cost ? usage.requests : 0,
    estimatedCost: usage.cost ? {[usage.cost.currency]: usage.cost.amount} : {}
  };
}

export function sessionAnalysisUsage(db, sessionId) {
  const chatJobs = db.prepare(`
    SELECT usage_json AS usage, analysis_mode AS mode FROM ai_jobs WHERE session_id = ? AND analysis_mode <> 'memory'
  `).all(sessionId);
  // A legacy combined job cannot reliably separate viewer-memory requests from
  // session analysis. Count its missing attribution without allocating its cost.
  const chat = combine(chatJobs.map(row => row.mode === 'session' ? normalize(row) : null));
  const translation = combine(db.prepare(`
    SELECT usage_json AS usage FROM ai_translation_runs WHERE session_id = ?
  `).all(sessionId).map(normalize));
  const speech = [];
  const fusion = [];
  const unallocated = [];
  for (const row of db.prepare(`
    SELECT p.digest AS usage, json_extract(m.digest, '$.chatResultId') IS NOT NULL AS hasFusion
    FROM transcript_jobs j
    LEFT JOIN transcript_job_parts p ON p.job_id = j.id AND p.part = -4
    LEFT JOIN transcript_job_parts m ON m.job_id = j.id AND m.part = -1
    WHERE j.session_id = ?
  `).all(sessionId)) {
    const usage = JSON.parse(row.usage);
    if (usage?.stages) {
      speech.push(...Object.entries(usage.stages).filter(([stage]) => stage !== 'fusion').map(([, stats]) => stats));
      if (usage.stages.fusion) fusion.push(usage.stages.fusion);
      const staged = combine(Object.values(usage.stages));
      if (usage.requests > staged.requests) {
        speech.push(null);
        const prior = {requests: usage.requests - staged.requests,
          unknownUsageRequests: Math.max(0, (usage.unknownUsageRequests ?? usage.requests) - staged.unknownUsageRequests)};
        for (const field of tokenFields) {
          if (Number.isFinite(usage[field])) prior[field] = Math.max(0, usage[field] - (staged[field] ?? 0));
        }
        unallocated.push(prior);
      }
    } else if (row.hasFusion && usage?.requests !== 0) {
      // Pre-attribution speech jobs can contain both phases.
      fusion.push(null);
      speech.push(null);
      if (usage) unallocated.push(usage);
    } else speech.push(usage);
  }
  const categories = {chat, voice: combine(speech), combined: combine(fusion), translation};
  return {...categories, total: combine([...Object.values(categories), ...unallocated])};
}
