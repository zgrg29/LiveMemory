import {createReadStream, existsSync, mkdirSync, statSync, statfsSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {sendJson, sendText, readJsonBody} from './http.mjs';
import {pipeline} from 'node:stream/promises';
import {listTranscripts, saveLocalSubtitles, transcriptError, updateAlignment} from '../transcripts/store.mjs';
import {currentSpeechRevision, savedSpeechSource, sourcePlan, speechReport} from '../transcripts/knowledge.mjs';
import {applyReportTranslation} from '../ai/translation/apply.mjs';
import {speechTranslationPayload} from '../ai/translation/source.mjs';
import {projectReportTimeline, reportTimeline} from '../transcripts/timeline.mjs';
import {sessionAnalysisUsage} from '../analytics/ai/session-usage.mjs';
import {AppError, ERROR_CODES} from '../shared/errors.mjs';
import {
  AI_OUTPUT_LOCALES,
  AVAILABLE_LOCALES,
  aiOutputLocale,
  defaultLocaleFor,
  localeDescriptors,
  normalizeLocale,
  resolveAiOutputPreference,
  resolveLocale
} from '../shared/locale.mjs';
import {
  serializeBatch,
  serializeBroadcasterRow,
  serializeEvent,
  serializeJob,
  serializePackage,
  serializeResult,
  serializeSessionRow,
  serializeViewerRow
} from './serializers.mjs';
import {getSession, listSessions} from '../storage/repositories/sessions.mjs';
import {listEvents, contentStats, listViewerSessionMessages} from '../storage/repositories/events.mjs';
import {buildSessionSummary} from '../analytics/sessions/summary.mjs';
import {buildSessionLeaderboard, LEADERBOARD_LIMIT} from '../analytics/sessions/leaderboard.mjs';
import {
  HISTORY_MAX_LIMIT,
  HISTORY_PAGE_SIZE,
  searchHistory
} from '../analytics/sessions/history-search.mjs';
import {archiveSession, deleteSessionRecord, stopSessionRecording} from './session-admin.mjs';
import {buildViewerProfile} from '../analytics/viewers/profile.mjs';
import {groupCurrencyTotals} from '../analytics/payments/totals.mjs';
import {
  getViewer,
  listViewers,
  sessionCurrencyTotals,
  setViewerFocused,
  sessionSupportBySessionIds,
  viewerSessionStats,
  viewerSupportByViewerIds
} from '../storage/repositories/viewers.mjs';
import {
  broadcasterAudienceSummary,
  broadcasterSupportByViewerIds,
  broadcasterSupportTotals,
  currentBroadcasterId,
  getBroadcaster,
  listBroadcasterViewers,
  listBroadcasters,
  listUnassignedViewers,
  unassignedOverview,
  unassignedSupportByViewerIds
} from '../storage/repositories/broadcasters.mjs';
import {listPackages} from '../storage/repositories/ai-packages.mjs';
import {ANALYSIS_PROTOCOL} from '../ai/export/package.mjs';
import {publicCatalog, getProvider, getRegion} from '../ai/providers/catalog.mjs';
import {discoverModels} from '../ai/providers/discovery.mjs';
import {validateBaseUrl, sameBaseUrl} from '../ai/providers/url-safety.mjs';
import {normalizeDiscoveryWorkspace} from '../ai/providers/store.mjs';
import {verifyProviderConfig} from '../ai/providers/verify.mjs';
import {normalizePricing} from '../ai/providers/pricing.mjs';
import {AnalysisPermissionError} from '../ai/api/runner.mjs';
import {ANALYSIS_MODE} from '../ai/constants.mjs';
import {createId} from '../shared/ids.mjs';
import {
  getJob,
  listJobBatches,
  listJobs
} from '../storage/repositories/ai-jobs.mjs';
import {getResult, listResults} from '../storage/repositories/ai-results.mjs';
import {
  getMemory,
  getMemoryBatch,
  getMemoryJob,
  listMemoryBatches
} from '../storage/repositories/viewer-memory.mjs';
import {
  buildMemoryJobView,
  buildMemoryOverviewView,
  buildViewerMemoryView,
  listMemoryJobViews,
  listMemorySourceSessions
} from '../memory/view.mjs';
import {mergeSessionIntoMemory} from '../memory/local.mjs';
import {createMemoryUpdateJob} from '../memory/export.mjs';
import {validateMemoryImport} from '../memory/validate.mjs';
import {importMemoryUpdate} from '../memory/importer.mjs';
import {buildMemoryInstructions, memoryInstructionVersion} from '../memory/prompt.mjs';
import {
  deleteViewerMemory,
  memoryRetentionStatus,
  pruneStaleMemories
} from '../memory/maintenance.mjs';
import {reviewMemoryFact, rollbackMemory} from '../memory/store.mjs';
import {
  MAX_MEMORY_IMPORT_BYTES,
  MEMORY_PROTOCOL,
  MEMORY_SCHEMA_VERSION,
  MEMORY_PROMPT_VERSION
} from '../memory/constants.mjs';
import {computeJobStatus, recomputeSessionAiStatus} from '../ai/tasks/status.mjs';
import {buildSessionAnalysisReport} from '../analytics/ai/report.mjs';
import {
  RESULT_SCHEMA_VERSION
} from '../ai/constants.mjs';
import {currentSchemaVersion, LATEST_SCHEMA_VERSION} from '../storage/database/migrations/index.mjs';
import {databaseSizeBytes} from '../storage/database/connection.mjs';
import {readDataLocation} from '../shared/data-location.mjs';
import {relocateDataDir, validateTarget, __internal as relocationInternal} from './relocation.mjs';
import {openFolder, pickFile, pickFolder} from './native-dialog.mjs';
import {backupDirectory, clearData, clearPreview, createDatabaseBackup} from './maintenance.mjs';
import {
  BACKUP_EXCLUDED,
  BACKUP_EXTENSION,
  BACKUP_INCLUDED,
  BACKUP_LIMITS,
  RESTORE_CONFIRM_WORD
} from './backup/constants.mjs';
import {createBackup, normalizeBackupDestination} from './backup/create.mjs';
import {inspectBackup} from './backup/inspect.mjs';
import {restoreBackup} from './backup/restore.mjs';
import {APP_NAME, APP_VERSION, APP_HOMEPAGE} from '../shared/app-info.mjs';
import {toApiError as youtubeError} from '../platforms/youtube/service.mjs';
import {toApiError as kickToApiError} from '../platforms/kick/service.mjs';
import {toApiError as kuaishouToApiError} from '../platforms/kuaishou/service.mjs';
import {sessionIdRequiredError} from '../shared/recording.mjs';

/**
 * Route table. Every handler is async, returns void and writes the response
 * itself; thrown AppErrors are converted by the HTTP layer.
 */

const SPEEDS = {calm: 1600, normal: 750, busy: 320};

function statusPayload(deps) {
  const {paths, db, settingsStore, sessionManager, startedAt} = deps;
  const monitoringStatus = deps.monitoring ? deps.monitoring.status() : null;
  return {
    server: {
      name: APP_NAME,
      version: deps.buildInfo?.version ?? APP_VERSION,
      buildId: deps.buildInfo?.buildId ?? null,
      commit: deps.buildInfo?.commit ?? null,
      shortCommit: deps.buildInfo?.shortCommit ?? null,
      builtAt: deps.buildInfo?.builtAt ?? null,
      buildMode: deps.buildInfo?.mode ?? null,
      buildVerified: deps.buildInfo?.verified ?? null,
      port: deps.getPort(),
      startedAt,
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000)
    },
    platform: sessionManager.status(),
    database: {
      ok: true,
      schemaVersion: currentSchemaVersion(db),
      sizeBytes: databaseSizeBytes(paths.databaseFile)
    },
    data: {dir: paths.root},
    storage: {mode: settingsStore.get().storageMode},
    ai: {automated: true, export: false, import: false, protocol: ANALYSIS_PROTOCOL, schemaVersion: RESULT_SCHEMA_VERSION},
    memory: {
      enabled: true,
      protocol: MEMORY_PROTOCOL,
      schemaVersion: MEMORY_SCHEMA_VERSION,
      promptVersion: MEMORY_PROMPT_VERSION
    },
    bilibili: deps.bilibili ? deps.bilibili.status() : null,
    youtube: deps.youtube ? deps.youtube.status() : null,
    monitoring: monitoringStatus
      ? {
        enabled: true,
        summary: monitoringStatus.summary,
        policy: monitoringStatus.policy
      }
      : null
  };
}

function installedLocales(deps) {
  return Array.isArray(deps.availableLocales) && deps.availableLocales.length > 0
    ? deps.availableLocales
    : AVAILABLE_LOCALES;
}

/** Language metadata for the selectors; it never contains a second list. */
function localePayload(deps) {
  const available = installedLocales(deps);
  return {
    default: defaultLocaleFor(available),
    system: deps.systemLocale ?? null,
    available: localeDescriptors(available),
    // AI output/translation languages are a capability subset of the interface
    // registry (`aiOutput`), not a second list: P40 shipped ten interface
    // languages while prompts still exist for three.
    aiOutput: localeDescriptors(AI_OUTPUT_LOCALES)
  };
}

function effectiveSettings(deps) {
  const settings = deps.settingsStore.get();
  const available = installedLocales(deps);
  const uiLocale = resolveLocale(settings.locale, deps.systemLocale, {available});
  return {
    settings,
    effective: {
      locale: uiLocale,
      systemLocale: deps.systemLocale,
      theme: settings.theme,
      storageMode: settings.storageMode,
      // The AI output language is its own preference (L2). `follow-ui` resolves
      // to the effective interface language; an explicit code stays fixed even
      // when the interface language changes. It is only a *default for new
      // tasks*: an existing task keeps the language stored on its job row.
      aiOutputLocale: resolveAiOutputPreference(settings.aiOutputLocale, {
        uiLocale,
        systemLocale: deps.systemLocale
      })
    }
  };
}

/**
 * Concrete AI output language for a NEW task.
 *
 * An explicit request wins (validated against the AI output set), otherwise the
 * stored preference is used, and `follow-ui` follows the effective interface
 * language. Whatever the input, the result is a language with real prompts.
 */
function newTaskAiLocale(deps, requested) {
  const normalized = normalizeLocale(requested);
  if (normalized && normalized !== 'system') return aiOutputLocale(normalized);
  const settings = deps.settingsStore.get();
  const available = installedLocales(deps);
  const uiLocale = resolveLocale(settings.locale, deps.systemLocale, {available});
  return resolveAiOutputPreference(settings.aiOutputLocale, {
    uiLocale,
    systemLocale: deps.systemLocale
  });
}

function notFound(code = ERROR_CODES.NOT_FOUND, messageKey = 'errors.notFound') {
  return new AppError(code, {messageKey, httpStatus: 404});
}

/**
 * Map one provider-store failure to a specific, user-actionable error.
 *
 * The previous implementation returned `errors.aiProviderConfigInvalid` for
 * every code, including file-permission and locked-file failures. The UI could
 * therefore only say "API configuration is invalid" even when the configuration
 * was valid and the local credential file could not be written. Domain
 * validation keeps its stable code but gets its own message key; local storage
 * failures are never reported as a bad API configuration.
 */
function providerConfigError(error) {
  // AppError instances already carry the right status/message (for example the
  // 404 for a missing config id or the 409 for a config in use). Re-wrapping
  // them would turn a correct 404 into a save failure.
  if (error instanceof AppError) return error;
  const code = String(error?.code ?? '');
  if (code === 'AI_PROVIDER_CONFIG_IN_USE' || code === 'CONFIG_IN_USE') {
    return new AppError('AI_PROVIDER_CONFIG_IN_USE', {
      messageKey: 'errors.aiProviderConfigInUse',
      httpStatus: 409
    });
  }
  const known = {
    PROVIDER_UNKNOWN: ['AI_PROVIDER_UNKNOWN', 'errors.aiProviderUnknown', 400],
    REGION_UNKNOWN: ['AI_PROVIDER_REGION_UNKNOWN', 'errors.aiProviderRegionUnknown', 400],
    BASE_URL_REQUIRED: ['AI_PROVIDER_BASE_URL_REQUIRED', 'errors.aiProviderBaseUrlRequired', 400],
    BASE_URL_INVALID: ['AI_PROVIDER_BASE_URL_INVALID', 'errors.aiProviderBaseUrlInvalid', 400],
    URL_INVALID: ['AI_PROVIDER_BASE_URL_INVALID', 'errors.aiProviderBaseUrlInvalid', 400],
    URL_SCHEME: ['AI_PROVIDER_BASE_URL_INVALID', 'errors.aiProviderBaseUrlInvalid', 400],
    URL_HOST: ['AI_PROVIDER_BASE_URL_INVALID', 'errors.aiProviderBaseUrlInvalid', 400],
    URL_CREDENTIALS: ['AI_PROVIDER_BASE_URL_INVALID', 'errors.aiProviderBaseUrlInvalid', 400],
    URL_FRAGMENT: ['AI_PROVIDER_BASE_URL_INVALID', 'errors.aiProviderBaseUrlInvalid', 400],
    URL_PRIVATE: ['AI_PROVIDER_PRIVATE_URL', 'errors.aiProviderPrivateUrl', 400],
    URL_PRIVATE_DNS: ['AI_PROVIDER_PRIVATE_URL', 'errors.aiProviderPrivateUrl', 400],
    URL_METADATA: ['AI_PROVIDER_PRIVATE_URL', 'errors.aiProviderPrivateUrl', 400],
    URL_LOCAL: ['AI_PROVIDER_LOCAL_URL', 'errors.aiProviderLocalUrl', 400],
    URL_INSECURE: ['AI_PROVIDER_INSECURE_URL', 'errors.aiProviderInsecureUrl', 400],
    BASE_URL_NOT_ALLOWED: ['AI_PROVIDER_BASE_URL_NOT_ALLOWED', 'errors.aiProviderBaseUrlNotAllowed', 400],
    MODEL_REQUIRED: ['AI_PROVIDER_MODEL_REQUIRED', 'errors.aiProviderModelRequired', 400],
    API_KEY_REQUIRED: ['AI_PROVIDER_KEY_REQUIRED', 'errors.aiProviderKeyRequired', 400],
    API_KEY_REQUIRED_FOR_REGION: ['AI_PROVIDER_REGION_KEY_REQUIRED', 'errors.aiProviderKeyRequiredForChange', 400],
    API_KEY_TOO_LARGE: ['AI_PROVIDER_KEY_INVALID', 'errors.aiProviderKeyInvalid', 400],
    API_KEY_INVALID: ['AI_PROVIDER_KEY_INVALID', 'errors.aiProviderKeyInvalid', 400],
    PRICING_REQUIRED: ['AI_PROVIDER_PRICING_INVALID', 'errors.aiProviderPricingInvalid', 400],
    PRICING_INVALID: ['AI_PROVIDER_PRICING_INVALID', 'errors.aiProviderPricingInvalid', 400],
    FREE_PRICING_UNVERIFIED: ['AI_PROVIDER_PRICING_INVALID', 'errors.aiProviderPricingInvalid', 400],
    CREDENTIAL_STORE_INVALID: ['AI_PROVIDER_CREDENTIAL_STORE_UNREADABLE', 'errors.aiProviderCredentialStoreUnreadable', 500],
    CREDENTIAL_STORE_UNREADABLE: ['AI_PROVIDER_CREDENTIAL_STORE_UNREADABLE', 'errors.aiProviderCredentialStoreUnreadable', 500],
    CREDENTIAL_KEY_INVALID: ['AI_PROVIDER_CREDENTIAL_STORE_UNREADABLE', 'errors.aiProviderCredentialStoreUnreadable', 500],
    CREDENTIAL_KEY_MISSING: ['AI_PROVIDER_CREDENTIAL_STORE_UNREADABLE', 'errors.aiProviderCredentialStoreUnreadable', 500],
    CREDENTIAL_KEY_UNREADABLE: ['AI_PROVIDER_CREDENTIAL_STORE_UNREADABLE', 'errors.aiProviderCredentialStoreUnreadable', 500],
    CREDENTIAL_BACKEND_UNAVAILABLE: ['AI_PROVIDER_CREDENTIAL_BACKEND_UNAVAILABLE', 'errors.aiProviderCredentialBackendUnavailable', 503],
    CREDENTIAL_BACKEND_TIMEOUT: ['AI_PROVIDER_CREDENTIAL_BACKEND_UNAVAILABLE', 'errors.aiProviderCredentialBackendUnavailable', 503],
    CREDENTIAL_BACKEND_UNSUPPORTED: ['AI_PROVIDER_CREDENTIAL_BACKEND_UNAVAILABLE', 'errors.aiProviderCredentialBackendUnavailable', 503],
    CREDENTIAL_BACKEND_ACCESS_DENIED: ['AI_PROVIDER_CREDENTIAL_ACCESS_DENIED', 'errors.aiProviderCredentialAccessDenied', 500],
    CREDENTIAL_BACKEND_WRITE_FAILED: ['AI_PROVIDER_CREDENTIAL_WRITE_FAILED', 'errors.aiProviderCredentialWriteFailed', 500],
    CREDENTIAL_BACKEND_READ_FAILED: ['AI_PROVIDER_CREDENTIAL_WRITE_FAILED', 'errors.aiProviderCredentialWriteFailed', 500],
    CREDENTIAL_BACKEND_INVALID_RESPONSE: ['AI_PROVIDER_CREDENTIAL_WRITE_FAILED', 'errors.aiProviderCredentialWriteFailed', 500],
    CREDENTIAL_BACKEND_INVALID_REQUEST: ['AI_PROVIDER_CREDENTIAL_WRITE_FAILED', 'errors.aiProviderCredentialWriteFailed', 500],
    CREDENTIAL_BACKEND_INVALID_REFERENCE: ['AI_PROVIDER_CREDENTIAL_WRITE_FAILED', 'errors.aiProviderCredentialWriteFailed', 500],
    CREDENTIAL_BACKEND_CORRUPT: ['AI_PROVIDER_CREDENTIAL_CORRUPT', 'errors.aiProviderCredentialCorrupt', 500],
    CREDENTIAL_BACKEND_VERIFY_FAILED: ['AI_PROVIDER_CREDENTIAL_WRITE_FAILED', 'errors.aiProviderCredentialWriteFailed', 500],
    CREDENTIAL_VALUE_TOO_LARGE: ['AI_PROVIDER_KEY_INVALID', 'errors.aiProviderKeyTooLarge', 400],
    EACCES: ['AI_PROVIDER_CREDENTIAL_PERMISSION', 'errors.aiProviderCredentialPermission', 500],
    EPERM: ['AI_PROVIDER_CREDENTIAL_PERMISSION', 'errors.aiProviderCredentialPermission', 500],
    EBUSY: ['AI_PROVIDER_FILE_LOCKED', 'errors.aiProviderFileLocked', 409],
    ETXTBSY: ['AI_PROVIDER_FILE_LOCKED', 'errors.aiProviderFileLocked', 409],
    EROFS: ['AI_PROVIDER_READ_ONLY', 'errors.aiProviderReadOnly', 500],
    ENOSPC: ['AI_PROVIDER_DISK_FULL', 'errors.aiProviderDiskFull', 507],
    EDQUOT: ['AI_PROVIDER_DISK_FULL', 'errors.aiProviderDiskFull', 507],
    ENOENT: ['AI_PROVIDER_DATA_DIR_MISSING', 'errors.aiProviderDataDirMissing', 500],
    AI_PROVIDER_CONFIG_UNREADABLE: ['AI_PROVIDER_CONFIG_UNREADABLE', 'errors.aiProviderConfigUnreadable', 500],
    AI_PROVIDER_CONFIG_VERSION_UNSUPPORTED: ['AI_PROVIDER_CONFIG_UNREADABLE', 'errors.aiProviderConfigUnreadable', 500]
  };
  const [outCode, messageKey, httpStatus] = known[code]
    ?? ['AI_PROVIDER_SAVE_FAILED', 'errors.aiProviderSaveFailed', 500];
  const details = {reason: code || 'UNKNOWN'};
  if (error?.path) details.path = String(error.path);
  if (error?.backend) details.backend = String(error.backend);
  if (error?.spawnCode) details.spawnCode = String(error.spawnCode);
  if (error?.scriptError) details.scriptError = String(error.scriptError);
  if (Number.isFinite(Number(error?.win32))) details.win32 = Number(error.win32);
  if (error?.details && typeof error.details === 'object' && !Array.isArray(error.details)) {
    if (error.details.backend) details.backend = String(error.details.backend);
    details.diagnostic = error.details;
  }
  return new AppError(outCode, {
    messageKey,
    details,
    httpStatus,
    cause: error
  });
}

function analysisError(error) {
  const map = {
    CONSENT_REQUIRED: ['AI_CONSENT_REQUIRED', 'errors.aiConsentRequired', 400],
    MEMORY_CAPABILITY_REQUIRED: ['AI_MEMORY_CAPABILITY_REQUIRED', 'errors.aiCapabilityRequired', 409],
    SESSION_CAPABILITY_REQUIRED: ['AI_SESSION_CAPABILITY_REQUIRED', 'errors.aiCapabilityRequired', 409],
    PROVIDER_CONFIG_NOT_FOUND: ['AI_PROVIDER_CONFIG_NOT_FOUND', 'errors.aiProviderConfigNotFound', 404],
    PROVIDER_CONFIG_REQUIRED: ['AI_PROVIDER_CONFIG_REQUIRED', 'errors.aiProviderConfigRequired', 400],
    MODEL_REQUIRED: ['AI_PROVIDER_MODEL_REQUIRED', 'errors.aiProviderModelRequired', 400],
    ALREADY_RUNNING: ['AI_ALREADY_RUNNING', 'errors.aiAlreadyRunning', 409],
    CONFIG_CHANGED: ['AI_PROVIDER_CONFIG_CHANGED', 'errors.aiProviderConfigChanged', 409],
    NOTHING_TO_RESUME: ['AI_NOTHING_TO_RESUME', 'errors.aiNothingToResume', 409],
    INVALID_MODE: ['AI_INVALID_MODE', 'errors.badRequest', 400]
  };
  if (error instanceof AnalysisPermissionError || map[error?.code]) {
    const [code, messageKey, httpStatus] = map[error.code] ?? ['AI_ANALYSIS_DENIED', 'errors.aiAnalysisDenied', 403];
    return new AppError(code, {
      messageKey,
      details: error.details ?? null,
      httpStatus,
      cause: error
    });
  }
  return error;
}

/**
 * Translation errors are user-fixable configuration/locale problems; they must
 * never be reported as an analysis failure. The saved report remains readable.
 */
function translationError(error) {
  if (error instanceof AppError) return error;
  const map = {
    TRANSLATION_LOCALE_INVALID: ['TRANSLATION_LOCALE_INVALID', 'errors.translationLocaleInvalid', 400],
    TRANSLATION_NOT_NEEDED: ['TRANSLATION_NOT_NEEDED', 'errors.translationNotNeeded', 409],
    TRANSLATION_CONSENT_REQUIRED: ['TRANSLATION_CONSENT_REQUIRED', 'errors.translationConsentRequired', 400],
    TRANSLATION_PROVIDER_REQUIRED: ['TRANSLATION_PROVIDER_REQUIRED', 'errors.translationProviderRequired', 400],
    TRANSLATION_PROVIDER_NOT_FOUND: ['TRANSLATION_PROVIDER_NOT_FOUND', 'errors.translationProviderNotFound', 404],
    TRANSLATION_CREDENTIAL_MISSING: ['TRANSLATION_CREDENTIAL_MISSING', 'errors.translationCredentialMissing', 400],
    TRANSLATION_NO_TEXT: ['TRANSLATION_NO_TEXT', 'errors.translationNoText', 409],
    TRANSLATION_ALREADY_RUNNING: ['TRANSLATION_ALREADY_RUNNING', 'errors.translationAlreadyRunning', 409],
    TRANSLATION_SESSION_NOT_FOUND: ['TRANSLATION_SESSION_NOT_FOUND', 'errors.sessionNotFound', 404]
  };
  const [code, messageKey, httpStatus] = map[error?.code]
    ?? ['TRANSLATION_FAILED', 'errors.translationFailed', 500];
  return new AppError(code, {
    messageKey,
    details: error?.details ?? null,
    httpStatus,
    cause: error
  });
}

function freeBytesFor(directory) {
  try {
    const stats = statfsSync(directory);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return null;
  }
}

function defaultDataDir(env) {
  if (env.LOCALAPPDATA) return join(env.LOCALAPPDATA, 'LiveMemory');
  if (env.APPDATA) return join(env.APPDATA, 'LiveMemory');
  return null;
}

/** Everything the settings page needs to describe and move the data folder. */
function storageLocation(deps) {
  const pointer = readDataLocation({env: deps.env});
  const dataDir = deps.paths.root;
  const pointerMatches = pointer && resolve(pointer.dataDir) === resolve(dataDir);
  const fallbackDefault = defaultDataDir(deps.env);
  const isDefault = fallbackDefault && resolve(fallbackDefault) === resolve(dataDir);
  const sessions = deps.db.prepare('SELECT COUNT(*) AS count FROM sessions').get();
  const viewers = deps.db.prepare('SELECT COUNT(*) AS count FROM viewers').get();
  const events = deps.db.prepare('SELECT COUNT(*) AS count FROM events').get();
  const live = deps.db.prepare("SELECT id FROM sessions WHERE status = 'live' LIMIT 1").get();
  return {
    dataDir,
    source: pointerMatches ? 'pointer' : (isDefault ? 'default' : 'override'),
    pointerFile: pointer?.pointerFile ?? null,
    pointerUpdatedAt: pointer?.updatedAt ?? null,
    writable: true,
    freeBytes: freeBytesFor(dataDir),
    requiredBytes: relocationInternal.managedSize(deps.paths),
    managedBytes: relocationInternal.managedSize(deps.paths),
    databaseBytes: databaseSizeBytes(deps.paths.databaseFile),
    dirs: {
      data: dataDir,
      exports: deps.paths.exports,
      backups: deps.paths.backups,
      logs: deps.paths.logs
    },
    backupDir: backupDirectory({env: deps.env}),
    counts: {
      sessions: Number(sessions?.count ?? 0),
      viewers: Number(viewers?.count ?? 0),
      events: Number(events?.count ?? 0)
    },
    recording: Boolean(live),
    activeSessionId: live?.id ?? null
  };
}

function defaultBackupFileName(now = Date.now()) {
  const date = new Date(now);
  const pad = (value) => String(value).padStart(2, '0');
  return `LiveMemory-Backup-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}${BACKUP_EXTENSION}`;
}

function backupStatusPayload(deps) {
  const sessions = deps.db.prepare('SELECT COUNT(*) AS count FROM sessions').get();
  const viewers = deps.db.prepare('SELECT COUNT(*) AS count FROM viewers').get();
  const events = deps.db.prepare('SELECT COUNT(*) AS count FROM events').get();
  const live = deps.db.prepare("SELECT id FROM sessions WHERE status = 'live' LIMIT 1").get();
  const running = deps.backupJobs?.running() ?? null;
  return {
    dataDir: deps.paths.root,
    backupDir: backupDirectory({env: deps.env}),
    extension: BACKUP_EXTENSION,
    defaultFileName: defaultBackupFileName(),
    counts: {
      sessions: Number(sessions?.count ?? 0),
      viewers: Number(viewers?.count ?? 0),
      events: Number(events?.count ?? 0)
    },
    recording: Boolean(live),
    activeSessionId: live?.id ?? null,
    encryption: false,
    credentialsIncluded: false,
    included: BACKUP_INCLUDED,
    excluded: BACKUP_EXCLUDED,
    limits: {maxArchiveBytes: BACKUP_LIMITS.maxArchiveBytes},
    busy: running
  };
}

function assertNoBackupJob(deps) {
  if (deps.backupJobs?.running()) {
    throw new AppError('BACKUP_BUSY', {
      messageKey: 'errors.backupBusy',
      details: {operation: 'maintenance'},
      httpStatus: 409
    });
  }
}

function requireBackupFilePath(value, {mustExist = false} = {}) {
  const raw = String(value ?? '').trim();
  if (!raw || raw.length > 4096 || raw.includes('\u0000')) {
    throw new AppError('BACKUP_PATH_INVALID', {messageKey: 'errors.backupPathInvalid', httpStatus: 400});
  }
  if (!/^[a-zA-Z]:[\\/]|^\//.test(raw) || /^\\\\/.test(raw)) {
    throw new AppError('BACKUP_PATH_INVALID', {
      messageKey: 'errors.backupPathInvalid',
      details: {reason: 'not-local-absolute'},
      httpStatus: 400
    });
  }
  const target = resolve(raw);
  if (!target.toLowerCase().endsWith(BACKUP_EXTENSION)) {
    throw new AppError('BACKUP_PATH_INVALID', {
      messageKey: 'errors.backupPathInvalid',
      details: {reason: 'extension', expected: BACKUP_EXTENSION},
      httpStatus: 400
    });
  }
  if (mustExist && !existsSync(target)) {
    throw new AppError('BACKUP_FILE_NOT_FOUND', {
      messageKey: 'errors.backupFileNotFound',
      details: {path: target},
      httpStatus: 404
    });
  }
  return target;
}

/**
 * Lightweight overview of one active recording. Full timelines and leaderboards
 * stay on their own endpoints so a tab refresh never scans every event row.
 */
function liveRecordingOverview(deps, recording) {
  const row = getSession(deps.db, recording.sessionId);
  return {
    sessionId: recording.sessionId,
    platform: recording.platform,
    platformRoomId: recording.platformRoomId,
    roomTitle: recording.roomTitle,
    broadcasterName: recording.broadcasterName,
    broadcasterId: recording.broadcasterId ?? null,
    broadcasterIdentity: recording.broadcasterIdentity ?? 'unresolved',
    monitorTargetId: recording.monitorTargetId ?? row?.monitor_target_id ?? null,
    simulated: Boolean(recording.simulated),
    startedAt: recording.startedAt,
    platformStartedAt: recording.platformStartedAt ?? null,
    connection: {
      state: recording.connection,
      detail: recording.detail ?? null
    },
    meta: recording.meta ?? null,
    status: row?.status ?? 'live',
    platformStatus: row?.platform_status ?? recording.platformStatus ?? null,
    platformStatusAt: row?.platform_status_at ?? recording.platformStatusAt ?? null,
    lastLiveSeenAt: row?.last_live_seen_at ?? recording.lastLiveSeenAt ?? null,
    platformEndedAt: row?.platform_ended_at ?? recording.platformEndedAt ?? null,
    platformEndQuality: row?.platform_end_quality ?? recording.platformEndQuality ?? null,
    messageCount: Number(row?.message_count ?? 0),
    uniqueViewerCount: Number(row?.unique_viewer_count ?? 0),
    unidentifiedMessageCount: Number(row?.unidentified_message_count ?? 0),
    paymentEventCount: Number(row?.payment_event_count ?? 0),
    lastEventAt: row?.last_event_at ?? null,
    support: groupCurrencyTotals(sessionCurrencyTotals(deps.db, recording.sessionId))
  };
}

function readTopLimit(url, fallback = 5) {
  const raw = Number(url.searchParams.get('topLimit'));
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  return Math.min(Math.max(Math.trunc(raw), 1), LEADERBOARD_LIMIT);
}

/**
 * A viewer row inside one broadcaster scope. `scoped` never includes activity
 * from another channel; `lifetime` is the explicit global total.
 */
function scopedViewerRow(row, support = []) {
  const base = serializeViewerRow({
    ...row,
    session_count: row.lifetime_session_count,
    message_count: row.lifetime_message_count,
    payment_event_count: row.lifetime_payment_event_count
  });
  return {
    ...base,
    lifetime: {
      messageCount: base.messageCount,
      paymentEventCount: base.paymentEventCount,
      sessionCount: base.sessionCount
    },
    scoped: {
      messageCount: Number(row.scoped_message_count ?? 0),
      paymentEventCount: Number(row.scoped_payment_event_count ?? 0),
      sessionCount: Number(row.scoped_session_count ?? 0),
      firstSeenAt: row.scoped_first_seen_at ?? null,
      lastSeenAt: row.scoped_last_seen_at ?? null,
      support: groupCurrencyTotals(support)
    }
  };
}

/** Bodies are optional on the small command endpoints. */
async function readOptionalJson(req) {
  const contentType = String(req.headers['content-type'] ?? '');
  if (!contentType.toLowerCase().includes('application/json')) return {};
  return readJsonBody(req);
}

/** Platform failures become stable, translatable API errors. */
function bilibiliError(error) {
  if (error instanceof AppError) return error;
  const code = error?.code ?? 'UNKNOWN';
  if (code === 'AUTH' || code === 'AUTH_REQUIRED') {
    return new AppError('BILIBILI_AUTH', {messageKey: 'errors.bilibiliAuth', httpStatus: 401, cause: error});
  }
  if (code === 'ROOM_NOT_FOUND' || code === 'ROOM_INVALID') {
    return new AppError('ROOM_NOT_FOUND', {messageKey: 'errors.roomNotFound', httpStatus: 404, cause: error});
  }
  if (code === 'NETWORK' || code === 'HTTP' || code === 'BAD_RESPONSE') {
    return new AppError('BILIBILI_NETWORK', {messageKey: 'errors.bilibiliNetwork', httpStatus: 502, cause: error});
  }
  return new AppError('BILIBILI_ERROR', {messageKey: 'errors.bilibiliError', httpStatus: 502, cause: error});
}

/** Twitch failures are already mapped by TwitchService; keep the cause visible. */
function twitchError(error) {
  if (error instanceof AppError) return error;
  return new AppError('TWITCH_ERROR', {
    messageKey: 'errors.twitchError',
    httpStatus: 502,
    cause: error
  });
}

/** Douyin failures are mapped by DouyinService (including login states). */
function douyinError(error) {
  if (error instanceof AppError) return error;
  return new AppError('DOUYIN_ERROR', {
    messageKey: 'errors.douyinError',
    httpStatus: 502,
    cause: error
  });
}

/** TikTok failures (link, room, signer, login gate) are mapped by TikTokService. */
function tiktokError(error) {
  if (error instanceof AppError) return error;
  return new AppError('TIKTOK_ERROR', {
    messageKey: 'errors.tiktokError',
    httpStatus: 502,
    cause: error
  });
}

/** Kick failures are mapped by KickService (link, room, blocked, socket). */
function kickError(error) {
  return kickToApiError(error);
}

/** Kuaishou failures keep the permission/room/status distinction. */
function kuaishouError(error) {
  return kuaishouToApiError(error);
}

export function createRouter(routes, deps) {
  const compiled = routes.map((route) => {
    const names = [];
    const pattern = route.path.replace(/:[A-Za-z_]+/g, (token) => {
      names.push(token.slice(1));
      return '([^/]+)';
    });
    return {method: route.method, regex: new RegExp(`^${pattern}$`), names, handler: route.handler};
  });

  return async function route(req, res, url) {
    for (const item of compiled) {
      const match = item.regex.exec(url.pathname);
      if (!match) continue;
      if (item.method !== req.method) continue;
      const params = {};
      item.names.forEach((name, index) => {
        params[name] = decodeURIComponent(match[index + 1]);
      });
      await item.handler({req, res, url, params, deps});
      return true;
    }
    return false;
  };
}

export function buildRoutes() {
  return [
    {
      method: 'POST',
      path: '/api/sessions/:id/transcripts/transfer',
      handler: async ({req, res, params, deps}) => {
        const body = await readJsonBody(req);
        const {adapter, source, session} = deps.sessionMedia.require(params.id);
        if (!adapter.start) throw transcriptError('TRANSCRIPT_INVALID');
        adapter.start(source, body, session);
        sendJson(res, 202, {accepted: true});
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/transcripts/transfer/cancel',
      handler: ({res, params, deps}) => {
        const {adapter, source} = deps.sessionMedia.require(params.id);
        if (!adapter.cancel) throw transcriptError('TRANSCRIPT_JOB', 404);
        adapter.cancel(source);
        sendJson(res, 202, {accepted: true});
      }
    },
    {
      method: 'GET',
      path: '/api/sessions/:id/transcripts/audio',
      handler: async ({res, params, deps, url}) => {
        const {adapter, source} = deps.sessionMedia.require(params.id);
        if (!adapter.openAudio) throw transcriptError('TRANSCRIPT_MISSING', 404);
        const audio = await adapter.openAudio(source, url.searchParams.get('language'));
        res.writeHead(200, {
          'Content-Type': audio.contentType, 'Content-Length': audio.length,
          'Content-Disposition': 'attachment',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        });
        await pipeline(audio.stream, res).catch(() => {});
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/transcripts/speech',
      handler: async ({req, res, params, deps, url}) => {
        deps.sessionMedia.require(params.id);
        await deps.speechJobs.submit(req, params.id, {
          engine: url.searchParams.get('engine'),
          language: url.searchParams.get('language') || 'auto'
        });
        sendJson(res, 202, {accepted: true});
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/transcripts/speech/cancel',
      handler: ({res, params, deps}) => {
        deps.sessionMedia.require(params.id);
        deps.speechJobs.cancel(params.id);
        sendJson(res, 202, {accepted: true});
      }
    },
    {
      method: 'GET',
      path: '/api/speech/engines',
      handler: ({res, deps}) => sendJson(res, 200, {engines: deps.speechJobs.engines()})
    },
    {
      method: 'GET',
      path: '/api/sessions/:id/transcripts',
      handler: ({res, params, deps}) => {
        const {adapter, source, session} = deps.sessionMedia.require(params.id);
        sendJson(res, 200, {
          captureStatus: session.status,
          platformStartedAt: session.platform_started_at,
          capabilities: deps.sessionMedia.capabilities(session),
          alignment: 'unmapped',
          tracks: listTranscripts(deps.db, params.id),
          speech: deps.speechJobs.state(params.id),
          transfer: adapter.state?.(source) ?? {enabled: false, job: null, audioReady: false},
          jobs: deps.transcriptAnalysis.list(params.id),
          currentReportId: currentSpeechRevision(deps.db, params.id)?.id ?? null,
          speechSourceId: savedSpeechSource(deps.db, params.id)?.id ?? null,
          canRebuildReport: deps.transcriptAnalysis.canRebuild(params.id),
          usage: sessionAnalysisUsage(deps.db, params.id)
        });
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/transcripts/check',
      handler: async ({res, params, deps}) => {
        sendJson(res, 200, await deps.sessionMedia.check(params.id));
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/transcripts',
      handler: async ({req, res, params, deps}) => {
        deps.sessionMedia.require(params.id);
        const body = await readJsonBody(req, {limit: 8 * 1024 * 1024});
        sendJson(res, 200, {tracks: saveLocalSubtitles(deps.db, params.id, body)});
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/transcripts/alignment',
      handler: async ({req, res, params, deps}) => {
        deps.sessionMedia.require(params.id);
        updateAlignment(deps.db, params.id, await readJsonBody(req));
        sendJson(res, 200, {tracks: listTranscripts(deps.db, params.id)});
      }
    },
    {
      method: 'GET',
      path: '/api/sessions/:id/transcripts/plan',
      handler: ({res, params, url, deps}) => {
        deps.sessionMedia.require(params.id);
        const selected = key => url.searchParams.get(key) === '1';
        sendJson(res, 200, sourcePlan(deps.db, params.id, {
          chat: selected('chat'), speech: selected('speech'),
          rerunChat: selected('rerunChat'), rerunSpeech: selected('rerunSpeech')
        }));
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/transcripts/analyze',
      handler: async ({req, res, params, deps}) => {
        const body = await readJsonBody(req);
        deps.sessionMedia.require(params.id);
        const jobId = deps.transcriptAnalysis.start(params.id, body, newTaskAiLocale(deps, body.locale));
        if (body.structured === true && deps.analysisRunner?.state.get(params.id)?.unifiedSpeech) {
          deps.analysisRunner.state.set(params.id, {unifiedSpeech: null});
        }
        sendJson(res, 202, {jobId});
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/transcripts/rebuild-report',
      handler: ({res, params, deps}) => {
        deps.sessionMedia.require(params.id);
        const jobId = deps.transcriptAnalysis.rebuild(params.id);
        sendJson(res, 200, {jobId});
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/transcripts/cancel',
      handler: async ({req, res, params, deps}) => {
        const {jobId} = await readJsonBody(req);
        deps.sessionMedia.require(params.id);
        deps.transcriptAnalysis.cancel(params.id, jobId);
        sendJson(res, 202, {jobId});
      }
    },

    {
      method: 'GET',
      path: '/api/health',
      handler: ({res, deps}) => {
        sendJson(res, 200, {
          status: 'ok',
          name: APP_NAME,
          version: deps.buildInfo?.version ?? APP_VERSION,
          buildId: deps.buildInfo?.buildId ?? null,
          commit: deps.buildInfo?.commit ?? null,
          port: deps.getPort(),
          startedAt: deps.startedAt
        });
      }
    },
    {
      method: 'GET',
      path: '/api/auth/status',
      handler: ({req, res, deps}) => {
        const auth = deps.auth?.authenticate(req) ?? {ok: false};
        if (!auth.ok) deps.auth?.recordRejection(auth.reason ?? 'unauthorized');
        sendJson(res, 200, {
          authenticated: Boolean(auth.ok),
          ...(auth.reason === 'invalid' ? {invalid: true} : {})
        });
      }
    },
    {
      method: 'POST',
      path: '/api/auth/session',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req, {limit: 8 * 1024});
        const result = deps.auth?.exchange(body.token) ?? {ok: false, reason: 'no-auth-service'};
        if (!result.ok) {
          deps.auth?.recordRejection(`bootstrap-${result.reason}`);
          sendJson(res, 401, {error: {code: 'AUTH_REQUIRED', messageKey: 'errors.authRequired'}});
          return;
        }
        deps.logger?.info({event: 'auth.session.created'});
        sendJson(res, 200, {authenticated: true}, {'Set-Cookie': result.cookies});
      }
    },
    {
      method: 'GET',
      path: '/api/bootstrap',
      handler: ({req, res, deps}) => {
        const cookies = deps.auth?.browserCookies(req);
        sendJson(res, 200, {
          app: {
            name: APP_NAME,
            version: deps.buildInfo?.version ?? APP_VERSION,
            homepage: APP_HOMEPAGE,
            startedAt: deps.startedAt,
            build: deps.buildInfo ? {
              buildId: deps.buildInfo.buildId,
              commit: deps.buildInfo.commit,
              shortCommit: deps.buildInfo.shortCommit,
              builtAt: deps.buildInfo.builtAt,
              assetHash: deps.buildInfo.assetHash,
              sourceHash: deps.buildInfo.sourceHash,
              mode: deps.buildInfo.mode,
              verified: deps.buildInfo.verified
            } : null
          },
          ...effectiveSettings(deps),
          locales: localePayload(deps),
          status: statusPayload(deps),
          capabilities: {
            // Six released real live platforms, plus the Kuaishou preview whose
            // live H5 collection is disabled until written permission exists.
            // Simulation remains an internal test fixture (`/api/simulate/*`).
            platforms: [
              {id: 'bilibili', label: 'Bilibili Live', state: 'available'},
              {
                id: 'youtube',
                label: 'YouTube Live',
                state: 'available',
                mode: 'web',
                requiresApiKey: false,
                requiresLogin: false,
                requiresCookie: false
              },
              {
                id: 'twitch',
                label: 'Twitch',
                state: 'available',
                mode: 'anonymous-irc',
                requiresLogin: false
              },
              {id: 'douyin', label: 'Douyin Live', state: 'available'},
              {
                id: 'tiktok',
                label: 'TikTok Live',
                state: 'available',
                mode: 'local-webcast',
                unofficial: true,
                requiresLogin: false,
                requiresPaidService: false
              },
              {
                id: 'kick',
                label: 'Kick',
                state: 'available',
                mode: 'anonymous-centrifugo',
                unofficial: true,
                requiresLogin: false,
                requiresApiKey: false,
                requiresPaidService: false,
                requiresBrowser: false,
                events: ['chat', 'emote', 'gift', 'membership']
              },
              {
                id: 'kuaishou',
                label: 'Kuaishou Live',
                // Preview: parsing/UI/storage/AI/monitoring are integrated, but
                // live H5 collection is disabled until written permission is
                // recorded. Never advertise this as a released platform.
                state: 'preview',
                mode: 'anonymous-h5',
                unofficial: true,
                authorizationRequired: true,
                captureEnabled: false,
                requiresLogin: false,
                requiresApiKey: false,
                requiresPaidService: false,
                requiresBrowser: false,
                events: ['chat'],
                gifts: 'not-observed',
                likes: 'not-observed'
              }
            ],
            ai: {automated: true, export: false, import: false, schemaVersion: RESULT_SCHEMA_VERSION},
            memory: {
              enabled: true,
              protocol: MEMORY_PROTOCOL,
              schemaVersion: MEMORY_SCHEMA_VERSION,
              promptVersion: MEMORY_PROMPT_VERSION
            },
            monitoring: {enabled: Boolean(deps.monitoring), requiresApiKey: false, requiresLogin: false},
            backup: {export: false, import: false}
          }
        }, cookies ? {'Set-Cookie': cookies} : null);
      }
    },
    {
      method: 'GET',
      path: '/api/status',
      handler: ({res, deps}) => sendJson(res, 200, statusPayload(deps))
    },
    {
      method: 'GET',
      path: '/api/settings',
      handler: ({res, deps}) => sendJson(res, 200, effectiveSettings(deps))
    },
    {
      method: 'PATCH',
      path: '/api/settings',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req);
        deps.settingsStore.update(body);
        deps.logger?.info({event: 'settings.updated', keys: Object.keys(body)});
        sendJson(res, 200, effectiveSettings(deps));
      }
    },
    {
      method: 'GET',
      path: '/api/sessions',
      handler: ({res, url, deps}) => {
        const limit = Number(url.searchParams.get('limit') ?? 50);
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const platform = url.searchParams.get('platform');
        const broadcasterId = url.searchParams.get('broadcasterId');
        const unassigned = url.searchParams.get('scope') === 'unassigned';
        const includeArchived = url.searchParams.get('includeArchived') === '1';
        const archivedOnly = url.searchParams.get('archivedOnly') === '1';
        const rows = listSessions(deps.db, {
          limit,
          offset,
          platform,
          broadcasterId,
          unassigned,
          includeArchived,
          archivedOnly
        });
        const support = sessionSupportBySessionIds(deps.db, rows.map((row) => row.id));
        sendJson(res, 200, {
          sessions: rows.map((row) => ({...serializeSessionRow(row), support: support.get(row.id) ?? [],
            media: deps.sessionMedia.capabilities(row)}))
        });
      }
    },
    {
      method: 'GET',
      path: '/api/live/recordings',
      handler: ({res, deps}) => {
        const manager = deps.sessionManager.status();
        const recordings = deps.sessionManager.listRecordings()
          .map((recording) => liveRecordingOverview(deps, recording));
        sendJson(res, 200, {
          recordings,
          count: recordings.length,
          connection: manager.connection,
          activeCount: manager.activeCount
        });
      }
    },
    {
      method: 'POST',
      path: '/api/live/recordings/:sessionId/stop',
      handler: async ({res, params, deps}) => {
        // Same service as the history page: one stop implementation, one set of
        // rules. Only the addressed session is stopped.
        const result = await stopSessionRecording({deps, sessionId: params.sessionId});
        sendJson(res, 200, {
          stopped: Boolean(result.stopped),
          session: serializeSessionRow(result.session)
        });
      }
    },
    {
      method: 'GET',
      path: '/api/history/search',
      handler: ({res, url, deps}) => {
        const limit = Number(url.searchParams.get('limit') ?? HISTORY_PAGE_SIZE);
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const payload = searchHistory(deps.db, {
          query: url.searchParams.get('q') ?? '',
          scope: url.searchParams.get('scope') ?? 'all',
          platform: url.searchParams.get('platform'),
          status: url.searchParams.get('status'),
          from: url.searchParams.get('from'),
          to: url.searchParams.get('to'),
          includeArchived: url.searchParams.get('includeArchived') === '1',
          archivedOnly: url.searchParams.get('archivedOnly') === '1',
          limit: Math.min(Math.max(limit || HISTORY_PAGE_SIZE, 1), HISTORY_MAX_LIMIT),
          offset
        });
        sendJson(res, 200, payload);
      }
    },
    {
      method: 'GET',
      path: '/api/sessions/current',
      handler: ({res, deps}) => {
        const active = deps.sessionManager.listRecordings().at(-1) ?? null;
        if (!active) {
          sendJson(res, 200, {session: null});
          return;
        }
        sendJson(res, 200, {session: buildSessionSummary(deps.db, active.sessionId, {topLimit: 5})});
      }
    },
    {
      method: 'GET',
      path: '/api/sessions/:id/top-viewers',
      handler: ({res, url, params, deps}) => {
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || LEADERBOARD_LIMIT, 1), LEADERBOARD_LIMIT);
        const query = url.searchParams.get('query') ?? '';
        const leaderboard = buildSessionLeaderboard(deps.db, params.id, {limit, query});
        if (!leaderboard) throw notFound(ERROR_CODES.SESSION_NOT_FOUND, 'errors.sessionNotFound');
        sendJson(res, 200, leaderboard);
      }
    },
    {
      method: 'GET',
      path: '/api/sessions/:id',
      handler: ({res, url, params, deps}) => {
        const summary = buildSessionSummary(deps.db, params.id, {topLimit: readTopLimit(url)});
        if (!summary) throw notFound(ERROR_CODES.SESSION_NOT_FOUND, 'errors.sessionNotFound');
        summary.session.media = deps.sessionMedia.capabilities(getSession(deps.db, params.id));
        sendJson(res, 200, summary);
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/stop',
      handler: async ({res, params, deps}) => {
        const result = await stopSessionRecording({deps, sessionId: params.id});
        sendJson(res, 200, {stopped: Boolean(result.stopped), session: serializeSessionRow(result.session)});
      }
    },
    {
      method: 'POST',
      path: '/api/sessions/:id/archive',
      handler: async ({req, res, params, deps}) => {
        const body = await readOptionalJson(req);
        const archived = body.archived !== false;
        const session = archiveSession({
          db: deps.db,
          sessionId: params.id,
          archived,
          manager: deps.sessionManager
        });
        deps.logger?.info({event: 'session.archived', sessionId: params.id, archived});
        sendJson(res, 200, {session: serializeSessionRow(session)});
      }
    },
    {
      method: 'DELETE',
      path: '/api/sessions/:id',
      handler: async ({req, res, params, deps}) => {
        const body = await readOptionalJson(req);
        const result = await deleteSessionRecord({
          deps,
          sessionId: params.id,
          confirm: body.confirm === true
        });
        sendJson(res, 200, result);
      }
    },
    {
      method: 'GET',
      path: '/api/sessions/:id/viewers/:viewerId',
      handler: ({res, url, params, deps}) => {
        const session = getSession(deps.db, params.id);
        if (!session) throw notFound(ERROR_CODES.SESSION_NOT_FOUND, 'errors.sessionNotFound');
        const viewer = getViewer(deps.db, params.viewerId);
        if (!viewer) throw notFound(ERROR_CODES.VIEWER_NOT_FOUND, 'errors.viewerNotFound');
        const stats = viewerSessionStats(deps.db, params.id, params.viewerId);
        if (!stats) throw notFound(ERROR_CODES.VIEWER_NOT_FOUND, 'errors.viewerNotInSession');
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50), 1), 200);
        const messages = listViewerSessionMessages(deps.db, {
          sessionId: params.id,
          viewerId: params.viewerId,
          limit
        });
        sendJson(res, 200, {
          session: serializeSessionRow(session),
          viewer: serializeViewerRow(viewer),
          participation: stats,
          messages: messages.map(serializeEvent)
        });
      }
    },
    // Internal test fixture only: the simulator is no longer exposed in the
    // product UI, but the integration/EXE suites use it to seed deterministic
    // sessions. Keeping it preserves the test infrastructure; user-visible
    // entry points and the mock UI panel were removed.
    {
      method: 'POST',
      path: '/api/simulate/start',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req);
        const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : 'Simulated stream';
        const speed = typeof body.speed === 'string' && Object.hasOwn(SPEEDS, body.speed) ? body.speed : 'normal';
        const result = await deps.sessionManager.startSimulation({title, intervalMs: SPEEDS[speed]});
        if (!result.started) {
          sendJson(res, 409, {
            error: {
              code: 'SESSION_ACTIVE',
              messageKey: 'errors.sessionActive',
              details: {sessionId: result.session?.id ?? null}
            }
          });
          return;
        }
        sendJson(res, 201, {session: serializeSessionRow(result.session), speed});
      }
    },
    {
      method: 'POST',
      path: '/api/simulate/stop',
      handler: async ({res, deps}) => {
        const result = await deps.sessionManager.stopPlatform('mock', {status: 'ended', reason: 'user'});
        sendJson(res, 200, {session: result.session ? serializeSessionRow(result.session) : null});
      }
    },
    {
      method: 'GET',
      path: '/api/broadcasters',
      handler: ({res, url, deps}) => {
        const query = url.searchParams.get('query') ?? '';
        const limit = Number(url.searchParams.get('limit') ?? 200);
        const rows = listBroadcasters(deps.db, {query, limit});
        sendJson(res, 200, {
          broadcasters: rows.map(serializeBroadcasterRow),
          currentId: currentBroadcasterId(deps.db),
          unassigned: unassignedOverview(deps.db)
        });
      }
    },
    {
      method: 'GET',
      path: '/api/broadcasters/:id',
      handler: ({res, params, deps}) => {
        const audience = broadcasterAudienceSummary(deps.db, params.id);
        if (!audience) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.notFound');
        sendJson(res, 200, {
          broadcaster: serializeBroadcasterRow(audience.broadcaster),
          audience: {
            viewerCount: audience.viewerCount,
            sessionCount: audience.sessionCount,
            messageCount: audience.messageCount,
            paymentEventCount: audience.paymentEventCount,
            newViewers: audience.newViewers,
            returningViewers: audience.returningViewers,
            latestSession: audience.latestSession
          },
          support: groupCurrencyTotals(broadcasterSupportTotals(deps.db, params.id))
        });
      }
    },
    {
      method: 'GET',
      path: '/api/broadcasters/:id/viewers',
      handler: ({res, url, params, deps}) => {
        const broadcaster = getBroadcaster(deps.db, params.id);
        if (!broadcaster) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.notFound');
        const query = url.searchParams.get('query') ?? '';
        const limit = Number(url.searchParams.get('limit') ?? 200);
        const sort = url.searchParams.get('sort') ?? 'messages';
        const rows = listBroadcasterViewers(deps.db, params.id, {query, limit, sort});
        const support = broadcasterSupportByViewerIds(deps.db, params.id, rows.map((row) => row.id));
        sendJson(res, 200, {
          broadcaster: serializeBroadcasterRow(broadcaster),
          summary: broadcasterAudienceSummary(deps.db, params.id),
          support: groupCurrencyTotals(broadcasterSupportTotals(deps.db, params.id)),
          viewers: rows.map((row) => scopedViewerRow(row, support.get(row.id) ?? []))
        });
      }
    },
    {
      method: 'GET',
      path: '/api/viewers',
      handler: ({res, url, deps}) => {
        const query = url.searchParams.get('query') ?? '';
        const limit = Number(url.searchParams.get('limit') ?? 50);
        const platform = url.searchParams.get('platform');
        const broadcasterId = url.searchParams.get('broadcasterId');
        const unassigned = url.searchParams.get('scope') === 'unassigned';
        if (broadcasterId) {
          const broadcaster = getBroadcaster(deps.db, broadcasterId);
          if (!broadcaster) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.notFound');
          const rows = listBroadcasterViewers(deps.db, broadcasterId, {
            query,
            limit,
            sort: url.searchParams.get('sort') ?? 'messages'
          });
          const support = broadcasterSupportByViewerIds(deps.db, broadcasterId, rows.map((row) => row.id));
          sendJson(res, 200, {
            scope: {kind: 'broadcaster', broadcaster: serializeBroadcasterRow(broadcaster)},
            viewers: rows.map((row) => scopedViewerRow(row, support.get(row.id) ?? []))
          });
          return;
        }
        if (unassigned) {
          const rows = listUnassignedViewers(deps.db, {query, limit});
          const support = unassignedSupportByViewerIds(deps.db, rows.map((row) => row.id));
          sendJson(res, 200, {
            scope: {kind: 'unassigned', unassigned: unassignedOverview(deps.db)},
            viewers: rows.map((row) => scopedViewerRow(row, support.get(row.id) ?? []))
          });
          return;
        }
        const rows = listViewers(deps.db, {query, limit, platform});
        const support = viewerSupportByViewerIds(deps.db, rows.map((row) => row.id));
        sendJson(res, 200, {
          scope: {kind: 'all'},
          viewers: rows.map((row) => ({
            ...serializeViewerRow(row),
            support: groupCurrencyTotals(support.get(row.id) ?? [])
          }))
        });
      }
    },
    {
      method: 'GET',
      path: '/api/viewers/:id',
      handler: ({res, url, params, deps}) => {
        const broadcasterId = url.searchParams.get('broadcasterId');
        const unassigned = url.searchParams.get('scope') === 'unassigned';
        const profile = buildViewerProfile(deps.db, params.id, {
          broadcasterId: broadcasterId || null,
          unassigned
        });
        if (!profile) throw notFound(ERROR_CODES.VIEWER_NOT_FOUND, 'errors.viewerNotFound');
        sendJson(res, 200, profile);
      }
    },
    {
      method: 'PATCH',
      path: '/api/viewers/:id',
      handler: async ({req, res, params, deps}) => {
        const body = await readJsonBody(req);
        if (typeof body.focused !== 'boolean') {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        const profile = buildViewerProfile(deps.db, params.id);
        if (!profile) throw notFound(ERROR_CODES.VIEWER_NOT_FOUND, 'errors.viewerNotFound');
        setViewerFocused(deps.db, params.id, body.focused);
        sendJson(res, 200, buildViewerProfile(deps.db, params.id));
      }
    },
    {
      method: 'GET',
      path: '/api/events',
      handler: ({res, url, deps}) => {
        const sessionId = url.searchParams.get('sessionId');
        if (!sessionId) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        const limit = Number(url.searchParams.get('limit') ?? 50);
        const beforeId = url.searchParams.get('beforeId');
        const rows = listEvents(deps.db, {sessionId, limit, beforeId: beforeId ? Number(beforeId) : null});
        sendJson(res, 200, {events: rows.map(serializeEvent)});
      }
    },
    {
      method: 'GET',
      path: '/api/events/stream',
      handler: ({req, res, deps}) => {
        deps.hub.add(req, res);
        // Response stays open until the client disconnects.
      }
    },
    {
      method: 'GET',
      path: '/api/storage',
      handler: ({res, deps}) => {
        const {db, paths, settingsStore} = deps;
        const sessions = db.prepare('SELECT COUNT(*) AS count FROM sessions').get();
        const viewers = db.prepare('SELECT COUNT(*) AS count FROM viewers').get();
        const events = db.prepare('SELECT COUNT(*) AS count FROM events').get();
        const purged = db.prepare('SELECT COUNT(*) AS count FROM events WHERE content_purged_at IS NOT NULL').get();
        sendJson(res, 200, {
          mode: settingsStore.get().storageMode,
          dataDir: paths.root,
          databaseBytes: databaseSizeBytes(paths.databaseFile),
          exportsDir: paths.exports,
          backupsDir: paths.backups,
          counts: {
            sessions: Number(sessions?.count ?? 0),
            viewers: Number(viewers?.count ?? 0),
            events: Number(events?.count ?? 0),
            purgedEvents: Number(purged?.count ?? 0)
          }
        });
      }
    },
    {
      method: 'GET',
      path: '/api/storage/location',
      handler: ({res, deps}) => sendJson(res, 200, storageLocation(deps))
    },
    {
      method: 'POST',
      path: '/api/storage/location/validate',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req);
        const mode = body.mode === 'new' ? 'new' : 'migrate';
        const validation = validateTarget({
          targetDir: body.targetDir,
          sourceDir: deps.paths.root,
          mode,
          env: deps.env,
          sourceBytes: relocationInternal.managedSize(deps.paths)
        });
        sendJson(res, 200, validation);
      }
    },
    {
      method: 'POST',
      path: '/api/storage/location/pick',
      handler: async ({res, deps}) => {
        const selected = await pickFolder({
          workDir: deps.paths.cache,
          initialDir: deps.paths.root,
          logger: deps.logger
        });
        sendJson(res, 200, {path: selected});
      }
    },
    {
      method: 'POST',
      path: '/api/storage/location',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req);
        if (deps.maintenance) {
          throw new AppError('MAINTENANCE', {messageKey: 'errors.maintenance', httpStatus: 503});
        }
        assertNoBackupJob(deps);
        deps.maintenance = true;
        try {
          const result = await relocateDataDir({
            deps,
            targetDir: body.targetDir,
            mode: body.mode === 'new' ? 'new' : 'migrate',
            acceptWarnings: body.acceptWarnings === true,
            env: deps.env
          });
          deps.logger?.info({
            event: 'storage.relocated',
            mode: result.mode,
            from: result.previousDir,
            to: result.dataDir
          });
          sendJson(res, 200, {relocation: result, storage: storageLocation(deps)});
        } finally {
          deps.maintenance = false;
        }
      }
    },
    {
      method: 'POST',
      path: '/api/storage/open',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        const target = String(body.target ?? 'data');
        const directories = {
          data: deps.paths.root,
          exports: deps.paths.exports,
          backups: deps.paths.backups,
          logs: deps.paths.logs
        };
        if (!Object.hasOwn(directories, target)) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        const folder = directories[target];
        const result = await openFolder(folder);
        sendJson(res, 200, {opened: result.opened, path: folder});
      }
    },
    {
      method: 'GET',
      path: '/api/storage/clear/preview',
      handler: ({res, deps}) => sendJson(res, 200, clearPreview(deps.db, deps.paths, {env: deps.env}))
    },
    {
      method: 'POST',
      path: '/api/storage/backup',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        const backup = createDatabaseBackup({db: deps.db, env: deps.env});
        sendJson(res, 201, {backup});
      }
    },
    {
      method: 'GET',
      path: '/api/backup/status',
      handler: ({res, deps}) => sendJson(res, 200, backupStatusPayload(deps))
    },
    {
      method: 'POST',
      path: '/api/backup/pick/save',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        const initialDir = typeof body.initialDir === 'string' && body.initialDir
          ? body.initialDir
          : backupDirectory({env: deps.env});
        const selected = await pickFile({
          mode: 'save',
          workDir: deps.paths.cache,
          initialDir,
          defaultName: typeof body.defaultName === 'string' && body.defaultName
            ? body.defaultName
            : defaultBackupFileName(),
          logger: deps.logger
        });
        sendJson(res, 200, {path: selected});
      }
    },
    {
      method: 'POST',
      path: '/api/backup/pick/open',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        const initialDir = typeof body.initialDir === 'string' && body.initialDir
          ? body.initialDir
          : backupDirectory({env: deps.env});
        const selected = await pickFile({
          mode: 'open',
          workDir: deps.paths.cache,
          initialDir,
          logger: deps.logger
        });
        sendJson(res, 200, {path: selected});
      }
    },
    {
      method: 'POST',
      path: '/api/backup/create',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        let target;
        if (typeof body.path === 'string' && body.path.trim()) {
          target = normalizeBackupDestination(body.path);
        } else {
          const directory = backupDirectory({env: deps.env});
          mkdirSync(directory, {recursive: true});
          target = normalizeBackupDestination(join(directory, defaultBackupFileName()));
        }
        const job = deps.backupJobs.start({
          kind: 'create',
          run: ({signal, progress}) => createBackup({
            db: deps.db,
            paths: deps.paths,
            settings: deps.settingsStore.get(),
            file: target,
            signal,
            onProgress: progress,
            overwrite: body.overwrite === true,
            appVersion: deps.buildInfo?.version ?? APP_VERSION,
            buildInfo: deps.buildInfo ?? null
          })
        });
        deps.logger?.info({event: 'backup.create.started', jobId: job.id, file: target});
        sendJson(res, 202, {job});
      }
    },
    {
      method: 'POST',
      path: '/api/backup/inspect',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req);
        const target = requireBackupFilePath(body.path, {mustExist: true});
        const summary = await inspectBackup({
          file: target,
          now: Date.now(),
          currentSchemaVersion: LATEST_SCHEMA_VERSION
        });
        deps.logger?.info({
          event: 'backup.inspect.ok',
          file: target,
          schemaVersion: summary.schemaVersion,
          counts: summary.counts
        });
        sendJson(res, 200, {backup: summary});
      }
    },
    {
      method: 'POST',
      path: '/api/backup/restore',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req);
        const target = requireBackupFilePath(body.path, {mustExist: true});
        if (body.confirmText !== RESTORE_CONFIRM_WORD) {
          throw new AppError('RESTORE_CONFIRM_REQUIRED', {
            messageKey: 'errors.restoreConfirmRequired',
            details: {expected: RESTORE_CONFIRM_WORD},
            httpStatus: 400
          });
        }
        if (deps.maintenance) {
          throw new AppError('MAINTENANCE', {messageKey: 'errors.maintenance', httpStatus: 503});
        }
        if (deps.backupJobs.running()) {
          throw new AppError('BACKUP_BUSY', {messageKey: 'errors.backupBusy', httpStatus: 409});
        }
        // Block every other write from the moment the request is accepted, not
        // only once the background task starts touching the database.
        deps.maintenance = true;
        try {
          const job = deps.backupJobs.start({
            kind: 'restore',
            run: async ({signal, progress}) => {
              try {
                return await restoreBackup({
                  deps,
                  file: target,
                  confirmText: body.confirmText,
                  signal,
                  logger: deps.logger,
                  onProgress: progress
                });
              } finally {
                deps.maintenance = false;
              }
            }
          });
          sendJson(res, 202, {job});
        } catch (error) {
          deps.maintenance = false;
          throw error;
        }
      }
    },
    {
      method: 'GET',
      path: '/api/backup/jobs/:id',
      handler: ({res, deps, params}) => {
        const job = deps.backupJobs.get(params.id);
        if (!job) {
          throw new AppError('BACKUP_JOB_NOT_FOUND', {
            messageKey: 'errors.backupJobNotFound',
            httpStatus: 404
          });
        }
        sendJson(res, 200, {job});
      }
    },
    {
      method: 'POST',
      path: '/api/backup/jobs/:id/cancel',
      handler: ({res, deps, params}) => {
        const job = deps.backupJobs.cancel(params.id);
        if (!job) {
          throw new AppError('BACKUP_JOB_NOT_FOUND', {
            messageKey: 'errors.backupJobNotFound',
            httpStatus: 404
          });
        }
        sendJson(res, 200, {job});
      }
    },
    {
      method: 'POST',
      path: '/api/backup/open',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        let directory = backupDirectory({env: deps.env});
        if (typeof body.jobId === 'string') {
          const file = deps.backupJobs.fileFor(body.jobId);
          if (file) directory = dirname(file);
        }
        mkdirSync(directory, {recursive: true});
        const result = await openFolder(directory);
        sendJson(res, 200, {opened: result.opened, path: directory});
      }
    },
    {
      method: 'POST',
      path: '/api/storage/clear',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req);
        const mode = body.mode === 'factory' ? 'factory' : (body.mode === 'data' ? 'data' : null);
        if (!mode) {
          throw new AppError('CLEAR_MODE_INVALID', {messageKey: 'errors.clearModeInvalid', httpStatus: 400});
        }
        const expected = mode === 'factory' ? 'RESET' : 'DELETE';
        if (String(body.confirmText ?? '') !== expected) {
          throw new AppError('CONFIRM_TEXT_MISMATCH', {
            messageKey: 'errors.confirmTextMismatch',
            details: {expected},
            httpStatus: 400
          });
        }
        if (deps.maintenance) {
          throw new AppError('MAINTENANCE', {messageKey: 'errors.maintenance', httpStatus: 503});
        }
        assertNoBackupJob(deps);
        deps.maintenance = true;
        try {
          const result = await clearData({
            deps,
            mode,
            backupFirst: body.backupFirst === true,
            env: deps.env
          });
          const effective = effectiveSettings(deps);
          deps.logger?.info({
            event: 'storage.cleared',
            mode,
            backup: Boolean(result.backup),
            sessionsBefore: result.before.sessions,
            eventsBefore: result.before.events
          });
          sendJson(res, 200, {
            clear: result,
            ...effective,
            storage: storageLocation(deps)
          });
        } finally {
          deps.maintenance = false;
        }
      }
    },
    {
      method: 'GET',
      path: '/api/ai/providers',
      handler: ({res, deps}) => {
        sendJson(res, 200, {
          providers: publicCatalog(),
          configs: deps.providerConfigStore ? deps.providerConfigStore.list() : [],
          // A corrupt config file is preserved next to the original; the UI must
          // be able to say so instead of silently showing an empty list.
          loadState: deps.providerConfigStore?.status?.() ?? null
        });
      }
    },
    ...['GET', 'POST'].map((method) => ({
      method,
      path: '/api/ai/providers/models',
      handler: async ({req, res, url, deps}) => {
        const store = deps.providerConfigStore;
        if (!store) {
          throw new AppError('AI_PROVIDER_UNAVAILABLE', {messageKey: 'errors.aiProviderUnavailable', httpStatus: 503});
        }
        const input = method === 'POST' ? await readJsonBody(req) : Object.fromEntries(url.searchParams);
        const saved = input.configId ? store.get(input.configId) : null;
        if (input.configId && !saved) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.aiProviderConfigNotFound');
        const provider = getProvider(input.providerId ?? saved?.providerId);
        const region = provider && getRegion(provider.id, input.regionId ?? saved?.regionId ?? provider.regions[0]?.id);
        if (!region) throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        const custom = provider.custom === true;
        const baseUrl = custom ? String(input.baseUrl ?? saved?.baseUrl ?? '').trim() : region.baseUrl;
        const allowLocalNetwork = custom && (input.allowLocalNetwork ?? saved?.allowLocalNetwork) === true;
        const workspace = normalizeDiscoveryWorkspace(input.discoveryWorkspace ?? saved?.discoveryWorkspace);
        const draftKey = method === 'POST' && typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
        if (Buffer.byteLength(draftKey) > 8192 || /[\r\n\u0000]/.test(draftKey)) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        if (custom) {
          try {
            const endpoint = validateBaseUrl(baseUrl, {allowLocalNetwork});
            if (endpoint.search) throw new Error('Unexpected endpoint query');
          } catch {
            throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
          }
        }
        const sameEndpoint = saved?.providerId === provider.id && saved.regionId === region.id
          && sameBaseUrl(saved.baseUrl, baseUrl);
        const apiKey = draftKey || (sameEndpoint ? store.secret(saved.id) : null);
        const useSavedCache = sameEndpoint && !draftKey && (custom || !saved.credentialReference || apiKey);
        const config = {
          ...(useSavedCache ? saved : null),
          providerId: provider.id, protocol: provider.protocol, regionId: region.id, baseUrl,
          allowLocalNetwork, discoveryWorkspace: workspace
        };
        const result = await discoverModels({
          config, apiKey, directory: join(deps.paths.root, 'cache', 'provider-models'),
          fetchImpl: deps.analysisRunner?.fetchImpl,
          force: method === 'POST' && input.force === true
        });
        sendJson(res, 200, result);
      }
    })),
    {
      method: 'POST',
      path: '/api/ai/providers/configs',
      handler: async ({req, res, deps}) => {
        if (!deps.providerConfigStore) {
          throw new AppError('AI_PROVIDER_UNAVAILABLE', {messageKey: 'errors.aiProviderUnavailable', httpStatus: 503});
        }
        const body = await readJsonBody(req);
        try {
          const source = body.copyModelConfigId ? deps.providerConfigStore.get(body.copyModelConfigId) : null;
          if (body.copyModelConfigId && !source) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.aiProviderConfigNotFound');
          const sameEndpoint = source && source.providerId === body.providerId && source.regionId === body.regionId
            && sameBaseUrl(source.baseUrl, body.baseUrl);
          const config = deps.providerConfigStore.create({
            name: body.name,
            providerId: body.providerId,
            regionId: body.regionId,
            baseUrl: body.baseUrl,
            modelId: body.modelId,
            modelLabel: body.modelLabel,
            pricingStatus: body.pricingStatus,
            pricing: normalizePricing(body.pricing),
            apiKey: body.apiKey || (sameEndpoint ? deps.providerConfigStore.secret(source.id) : null),
            discoveryWorkspace: body.discoveryWorkspace,
            catalogOutputLimit: body.catalogOutputLimit,
            concurrency: body.concurrency,
            timeoutMs: body.timeoutMs,
            batchInputTokens: body.batchInputTokens,
            allowLocalNetwork: body.allowLocalNetwork === true,
            contextLength: body.contextLength
          });
          deps.logger?.info({event: 'ai.provider.config.created', configId: config.id, provider: config.providerId});
          sendJson(res, 201, {config});
        } catch (error) {
          throw providerConfigError(error);
        }
      }
    },
    {
      method: 'PATCH',
      path: '/api/ai/providers/configs/:id',
      handler: async ({req, res, params, deps}) => {
        if (!deps.providerConfigStore) {
          throw new AppError('AI_PROVIDER_UNAVAILABLE', {messageKey: 'errors.aiProviderUnavailable', httpStatus: 503});
        }
        const body = await readJsonBody(req);
        try {
          if (deps.analysisRunner?.isConfigInUse?.(params.id)) {
            throw new AppError('AI_PROVIDER_CONFIG_IN_USE', {
              messageKey: 'errors.aiProviderConfigInUse',
              httpStatus: 409
            });
          }
          const patch = {...body};
          if (Object.prototype.hasOwnProperty.call(body, 'pricing')) {
            patch.pricing = body.pricing === null ? null : normalizePricing(body.pricing);
          }
          const config = deps.providerConfigStore.update(params.id, patch);
          if (!config) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.aiProviderConfigNotFound');
          deps.logger?.info({event: 'ai.provider.config.updated', configId: config.id});
          sendJson(res, 200, {config});
        } catch (error) {
          throw providerConfigError(error);
        }
      }
    },
    {
      method: 'DELETE',
      path: '/api/ai/providers/configs/:id',
      handler: ({res, params, deps}) => {
        if (!deps.providerConfigStore) {
          throw new AppError('AI_PROVIDER_UNAVAILABLE', {messageKey: 'errors.aiProviderUnavailable', httpStatus: 503});
        }
        if (deps.analysisRunner?.isConfigInUse?.(params.id)) {
          throw new AppError('AI_PROVIDER_CONFIG_IN_USE', {
            messageKey: 'errors.aiProviderConfigInUse',
            httpStatus: 409
          });
        }
        if (!deps.providerConfigStore.remove(params.id)) {
          throw notFound(ERROR_CODES.NOT_FOUND, 'errors.aiProviderConfigNotFound');
        }
        deps.logger?.info({event: 'ai.provider.config.removed'});
        sendJson(res, 200, {removed: true});
      }
    },
    {
      method: 'POST',
      path: '/api/ai/providers/configs/:id/default',
      handler: ({res, params, deps}) => {
        if (!deps.providerConfigStore?.setDefault(params.id)) {
          throw notFound(ERROR_CODES.NOT_FOUND, 'errors.aiProviderConfigNotFound');
        }
        sendJson(res, 200, {config: deps.providerConfigStore.getPublic(params.id)});
      }
    },
    {
      method: 'POST',
      path: '/api/ai/providers/configs/:id/test',
      handler: async ({req, res, params, deps}) => {
        if (!deps.providerConfigStore || !deps.analysisRunner) {
          throw new AppError('AI_PROVIDER_UNAVAILABLE', {messageKey: 'errors.aiProviderUnavailable', httpStatus: 503});
        }
        const config = deps.providerConfigStore.get(params.id);
        if (!config) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.aiProviderConfigNotFound');
        const apiKey = deps.providerConfigStore.secret(params.id);
        const result = await verifyProviderConfig({
          config: {
            ...config,
            supportsModelList: getProvider(config.providerId)?.supportsModelList === true,
            // Probe `json_schema` whenever the provider declares the capability,
            // not only after a previous test already recorded it. The old
            // condition was circular: `capabilities.structuredOutputs` is written
            // by this very test, so it could never become true, and the
            // schema-only-once optimization never activated for real users.
            supportsStructuredOutputs: config.supportsStructuredOutputs === true
              || config.capabilities?.structuredOutputs === true
          },
          apiKey,
          fetchImpl: deps.analysisRunner.fetchImpl,
          now: Date.now
        });
        const updated = deps.providerConfigStore.recordTest(params.id, result);
        try {
          deps.db.prepare(`
            INSERT INTO ai_provider_tests (
              id, config_id, provider_id, region_id, model_id, status,
              capabilities_json, stages_json, duration_ms, tested_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            createId('aivt'),
            config.id,
            config.providerId,
            config.regionId,
            config.modelId,
            result.status,
            JSON.stringify(result.capabilities),
            JSON.stringify(result.stages),
            Number(result.durationMs ?? 0),
            Date.parse(result.at)
          );
        } catch (error) {
          deps.logger?.warn?.({event: 'ai.provider.test.audit.failed', code: error?.code ?? 'db'});
        }
        deps.logger?.info?.({
          event: 'ai.provider.tested',
          configId: config.id,
          provider: config.providerId,
          model: config.modelId,
          status: result.status,
          capabilities: result.capabilities
        });
        sendJson(res, 200, {result, config: updated});
      }
    },
    {
      method: 'GET',
      path: '/api/ai/analyze/status',
      handler: ({res, url, deps}) => {
        if (!deps.analysisRunner) {
          throw new AppError('AI_ANALYSIS_UNAVAILABLE', {messageKey: 'errors.aiProviderUnavailable', httpStatus: 503});
        }
        const sessionId = url.searchParams.get('sessionId');
        if (!sessionId) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        sendJson(res, 200, deps.analysisRunner.getStatus(sessionId));
      }
    },
    {
      method: 'POST',
      path: '/api/ai/analyze/run',
      handler: async ({req, res, deps}) => {
        if (!deps.analysisRunner) {
          throw new AppError('AI_ANALYSIS_UNAVAILABLE', {messageKey: 'errors.aiProviderUnavailable', httpStatus: 503});
        }
        const body = await readJsonBody(req);
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null;
        if (!sessionId) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        const summary = buildSessionSummary(deps.db, sessionId);
        if (!summary) throw notFound(ERROR_CODES.SESSION_NOT_FOUND, 'errors.sessionNotFound');
        if (summary.stats.messages === 0) {
          throw new AppError('SESSION_EMPTY', {messageKey: 'errors.sessionEmpty', httpStatus: 409});
        }
        // The interface language and the AI output language are independent.
        // An explicit request wins; otherwise the persisted AI output preference
        // decides (`follow-ui` by default). The value is snapshotted onto the job
        // row by the runner, so later preference/UI changes cannot alter it.
        const locale = newTaskAiLocale(deps, body.locale);
        try {
          let unifiedSpeech = null;
          if (body.unifiedSpeech && body.consent === true) {
            deps.sessionMedia.require(sessionId);
            const plan = sourcePlan(deps.db, sessionId, {chat: false, speech: false});
            unifiedSpeech = {
              transcriptId: plan.transcriptId, mode: 'subtitle', structured: true,
              configId: typeof body.configId === 'string' ? body.configId : null,
              rerun: body.unifiedSpeech.rerun === true
            };
          }
          const status = await deps.analysisRunner.start({
            sessionId,
            locale,
            mode: body.mode === ANALYSIS_MODE.MEMORY
              ? ANALYSIS_MODE.MEMORY
              : (body.mode === 'both' || body.mode === ANALYSIS_MODE.COMBINED
                ? ANALYSIS_MODE.COMBINED
                : ANALYSIS_MODE.SESSION),
            configId: typeof body.configId === 'string' ? body.configId : null,
            consent: body.consent === true,
            rerun: body.rerun === true,
            unifiedSpeech
          });
          deps.logger?.info?.({
            event: 'ai.analysis.accepted',
            sessionId,
            mode: body.mode ?? ANALYSIS_MODE.SESSION,
            configId: body.configId ?? null
          });
          sendJson(res, 202, status);
        } catch (error) {
          throw analysisError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/ai/analyze/pause',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req);
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null;
        if (!sessionId || !deps.analysisRunner) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        sendJson(res, 200, deps.analysisRunner.pause(sessionId));
      }
    },
    {
      method: 'POST',
      path: '/api/ai/analyze/cancel',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req);
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null;
        if (!sessionId || !deps.analysisRunner) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        sendJson(res, 200, deps.analysisRunner.cancel(sessionId));
      }
    },
    {
      method: 'POST',
      path: '/api/ai/analyze/resume',
      handler: async ({req, res, deps}) => {
        if (!deps.analysisRunner) {
          throw new AppError('AI_ANALYSIS_UNAVAILABLE', {messageKey: 'errors.aiProviderUnavailable', httpStatus: 503});
        }
        const body = await readJsonBody(req);
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null;
        if (!sessionId) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        try {
          const status = await deps.analysisRunner.resume(sessionId, {
            consent: body.consent === true
          });
          sendJson(res, 202, status);
        } catch (error) {
          throw analysisError(error);
        }
      }
    },
    {
      method: 'GET',
      path: '/api/ai/jobs',
      handler: ({res, url, deps}) => {
        const sessionId = url.searchParams.get('sessionId');
        const rows = listJobs(deps.db, {sessionId, limit: 100});
        sendJson(res, 200, {
          jobs: rows.map((job) => ({
            ...serializeJob(job, computeJobStatus(deps.db, job)),
            packages: listPackages(deps.db, {jobId: job.id}).map(serializePackage)
          }))
        });
      }
    },
    {
      method: 'GET',
      path: '/api/ai/jobs/:id',
      handler: ({res, params, deps}) => {
        const job = getJob(deps.db, params.id);
        if (!job) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.aiJobNotFound');
        const status = computeJobStatus(deps.db, job);
        const batches = listJobBatches(deps.db, job.id);
        const packages = listPackages(deps.db, {jobId: job.id});
        const packageById = new Map(packages.map((row) => [row.id, row]));
        sendJson(res, 200, {
          job: serializeJob(job, status),
          batches: batches.map((batch) => serializeBatch(batch, packageById.get(batch.packageId) ?? null)),
          packages: packages.map(serializePackage),
          results: listResults(deps.db, job.id).map(serializeResult)
        });
      }
    },
    {
      method: 'GET',
      path: '/api/ai/packages',
      handler: ({res, url, deps}) => {
        const sessionId = url.searchParams.get('sessionId');
        const jobId = url.searchParams.get('jobId');
        const rows = listPackages(deps.db, {sessionId, jobId});
        sendJson(res, 200, {packages: rows.map(serializePackage)});
      }
    },
    {
      method: 'GET',
      path: '/api/ai/sessions/:id/report',
      handler: ({res, params, url, deps}) => {
        const requested = url.searchParams.get('locale');
        const locale = requested ? normalizeLocale(requested) : null;
        if (requested && (!locale || !AI_OUTPUT_LOCALES.includes(locale))) {
          throw new AppError('TRANSLATION_LOCALE_INVALID', {
            messageKey: 'errors.translationLocaleInvalid',
            details: {locale: requested},
            httpStatus: 400
          });
        }
        const report = buildSessionAnalysisReport(deps.db, params.id, {
          locale,
          providers: deps.providerConfigStore?.list() ?? []
        });
        if (!report) throw notFound(ERROR_CODES.SESSION_NOT_FOUND, 'errors.sessionNotFound');
        report.sessionUsage = sessionAnalysisUsage(deps.db, params.id);
        const media = deps.sessionMedia.resolve(getSession(deps.db, params.id));
        const speechSource = savedSpeechSource(deps.db, params.id);
        if (media || speechSource) {
          const playbackUrl = (trackSource, mediaMs) => Number.isFinite(mediaMs) && mediaMs >= 0
            ? media?.adapter.playbackUrl?.(media.source, trackSource, mediaMs) : null;
          const current = speechReport(deps.db, params.id, {playbackUrl});
          const voice = speechSource ? speechReport(deps.db, params.id, {sourceId: speechSource.id, playbackUrl})
            : current?.chatResultId ? speechReport(deps.db, params.id, {voiceOnly: true, playbackUrl}) : current;
          const combined = current?.chatResultId ? current : speechReport(deps.db, params.id, {combinedOnly: true, playbackUrl});
          if (report.report) {
            const trackId = voice?.transcriptId ?? deps.db.prepare(`
              SELECT id FROM session_transcripts WHERE session_id = ? ORDER BY id DESC LIMIT 1
            `).get(params.id)?.id;
            const mediaEnd = trackId == null ? 0 : deps.db.prepare(`
              SELECT max(json_extract(cue.value, '$.endMs')) AS end
              FROM session_transcripts t, json_each(t.cues_json) cue WHERE t.id = ?
            `).get(trackId).end;
            projectReportTimeline(report.report, trackId == null ? null : reportTimeline(deps.db, params.id, trackId), mediaEnd);
          }
          for (const [view, speech] of Object.entries({voice, combined})) {
            if (!speech) continue;
            const payload = speechTranslationPayload(params.id, view, speech);
            speech.translation = applyReportTranslation(deps.db, payload, {
              locale, providers: deps.providerConfigStore?.list() ?? []
            }).translation;
          }
          report.speech = current;
          report.readingSources = {
            chat: Boolean(report.report && report.complete),
            voice,
            combined,
            pendingFusion: Boolean(voice && report.complete && report.result?.id &&
              (combined?.chatResultId !== report.result.id || combined.speechSourceId !== voice.speechSourceId))
          };
        }
        sendJson(res, 200, report);
      }
    },
    {
      method: 'GET',
      path: '/api/ai/sessions/:id/translation',
      handler: async ({res, params, url, deps}) => {
        if (!deps.translationService) {
          throw new AppError('TRANSLATION_UNAVAILABLE', {
            messageKey: 'errors.translationUnavailable',
            httpStatus: 503
          });
        }
        const requested = url.searchParams.get('locale');
        const locale = requested ? normalizeLocale(requested) : null;
        if (!locale || !AI_OUTPUT_LOCALES.includes(locale)) {
          throw new AppError('TRANSLATION_LOCALE_INVALID', {
            messageKey: 'errors.translationLocaleInvalid',
            details: {locale: requested},
            httpStatus: 400
          });
        }
        try {
          sendJson(res, 200, await deps.translationService.getStatus(params.id, locale, url.searchParams.get('view') ?? 'chat'));
        } catch (error) {
          throw translationError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/ai/sessions/:id/translation',
      handler: async ({req, res, params, deps}) => {
        if (!deps.translationService) {
          throw new AppError('TRANSLATION_UNAVAILABLE', {
            messageKey: 'errors.translationUnavailable',
            httpStatus: 503
          });
        }
        const body = await readJsonBody(req);
        const locale = normalizeLocale(body.locale);
        if (!locale || !AI_OUTPUT_LOCALES.includes(locale)) {
          throw new AppError('TRANSLATION_LOCALE_INVALID', {
            messageKey: 'errors.translationLocaleInvalid',
            details: {locale: body.locale ?? null},
            httpStatus: 400
          });
        }
        try {
          const status = await deps.translationService.start({
            sessionId: params.id,
            targetLocale: locale,
            view: body.view ?? 'chat',
            revision: body.revision ?? null,
            configId: typeof body.configId === 'string' ? body.configId : null,
            consent: body.consent === true
          });
          deps.logger?.info?.({
            event: 'ai.translation.accepted',
            sessionId: params.id,
            targetLocale: locale,
            configId: body.configId ?? null
          });
          sendJson(res, 202, status);
        } catch (error) {
          throw translationError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/ai/sessions/:id/translation/cancel',
      handler: async ({req, res, params, deps}) => {
        const body = await readJsonBody(req);
        try {
          deps.translationService.cancel({sessionId: params.id, targetLocale: normalizeLocale(body.locale),
            view: body.view ?? 'chat', revision: body.revision ?? null});
        } catch (error) {
          throw translationError(error);
        }
        sendJson(res, 202, {sessionId: params.id});
      }
    },
    {
      method: 'GET',
      path: '/api/ai/results/:id',
      handler: ({res, params, deps}) => {
        const result = getResult(deps.db, params.id, {includeJson: true});
        if (!result) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.aiResultNotFound');
        sendJson(res, 200, {result: serializeResult(result), raw: result.result});
      }
    },
    {
      method: 'GET',
      path: '/api/ai/results/:id/download',
      handler: ({res, params, deps}) => {
        const result = getResult(deps.db, params.id, {includeJson: true});
        if (!result) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.aiResultNotFound');
        const body = Buffer.from(`${JSON.stringify(result.result, null, 2)}\n`, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': body.length,
          'Content-Disposition': `attachment; filename="livememory-result-${result.id}.json"`,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end(body);
      }
    },
    /* ------------------------------------------------- long-term memory (M7) */
    {
      method: 'GET',
      path: '/api/memory/overview',
      handler: ({res, url, deps}) => {
        const broadcasterId = url.searchParams.get('broadcasterId') || null;
        sendJson(res, 200, {
          ...buildMemoryOverviewView(deps.db, {broadcasterId}),
          sessions: listMemorySourceSessions(deps.db, {broadcasterId, limit: 30}),
          jobs: listMemoryJobViews(deps.db, {broadcasterId, limit: 10}),
          retention: memoryRetentionStatus(deps.db, {broadcasterId})
        });
      }
    },
    {
      method: 'GET',
      path: '/api/memory/sessions',
      handler: ({res, url, deps}) => {
        const broadcasterId = url.searchParams.get('broadcasterId') || null;
        sendJson(res, 200, {
          sessions: listMemorySourceSessions(deps.db, {broadcasterId, limit: 30})
        });
      }
    },
    {
      method: 'POST',
      path: '/api/memory/merge',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null;
        if (!sessionId) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        const result = mergeSessionIntoMemory({
          db: deps.db,
          sessionId,
          apply: body.apply === true,
          viewerIds: Array.isArray(body.viewerIds) ? body.viewerIds : null,
          limit: body.limit ?? 500,
          now: Date.now()
        });
        if (!result.ok) {
          if (result.reason === 'SESSION_NOT_FOUND') {
            throw notFound(ERROR_CODES.SESSION_NOT_FOUND, 'errors.sessionNotFound');
          }
          if (result.reason === 'MEMORY_BROADCASTER_REQUIRED') {
            throw new AppError('MEMORY_BROADCASTER_REQUIRED', {
              messageKey: 'errors.memoryBroadcasterRequired',
              httpStatus: 409
            });
          }
          if (result.reason === 'MEMORY_NO_ANALYSIS') {
            throw new AppError('MEMORY_NO_ANALYSIS', {
              messageKey: 'errors.memoryNoAnalysis',
              httpStatus: 409
            });
          }
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        if (result.apply) {
          deps.logger?.info({
            event: 'memory.session_merged',
            sessionId,
            viewers: result.totals.viewers,
            added: result.totals.added,
            skipped: result.totals.skipped
          });
        }
        sendJson(res, 200, result);
      }
    },
    {
      method: 'POST',
      path: '/api/memory/jobs',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null;
        if (!sessionId) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        // Same language resolution as session analysis: an explicit request
        // wins, otherwise the persisted AI output preference decides. The memory
        // job stores its own language snapshot, independent of the session job.
        const locale = newTaskAiLocale(deps, body.locale);
        let created;
        try {
          created = await createMemoryUpdateJob({
            db: deps.db,
            sessionId,
            locale,
            exportsDir: deps.paths.exports,
            viewerIds: Array.isArray(body.viewerIds) ? body.viewerIds : null,
            viewersPerBatch: body.viewersPerBatch,
            now: Date.now()
          });
        } catch (error) {
          if (error?.code === 'MEMORY_BROADCASTER_REQUIRED') {
            throw new AppError('MEMORY_BROADCASTER_REQUIRED', {
              messageKey: 'errors.memoryBroadcasterRequired',
              httpStatus: 409
            });
          }
          if (error?.code === 'MEMORY_NO_VIEWERS') {
            throw new AppError('MEMORY_NO_VIEWERS', {
              messageKey: 'errors.memoryNoViewers',
              httpStatus: 409
            });
          }
          throw error;
        }
        if (!created) throw notFound(ERROR_CODES.SESSION_NOT_FOUND, 'errors.sessionNotFound');
        deps.logger?.info({
          event: 'memory.job.created',
          jobId: created.job.id,
          sessionId,
          batches: created.job.batchTotal,
          viewers: created.job.viewersTotal
        });
        sendJson(res, 201, buildMemoryJobView(deps.db, {
          ...created.job,
          lastErrorAt: null,
          lastErrorCode: null,
          lastErrorJson: null,
          updatedAt: created.job.createdAt
        }));
      }
    },
    {
      method: 'GET',
      path: '/api/memory/jobs',
      handler: ({res, url, deps}) => {
        sendJson(res, 200, {
          jobs: listMemoryJobViews(deps.db, {
            sessionId: url.searchParams.get('sessionId') || null,
            broadcasterId: url.searchParams.get('broadcasterId') || null,
            limit: 30
          })
        });
      }
    },
    {
      method: 'GET',
      path: '/api/memory/jobs/:id',
      handler: ({res, params, deps}) => {
        const job = getMemoryJob(deps.db, params.id);
        if (!job) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.memoryJobNotFound');
        sendJson(res, 200, buildMemoryJobView(deps.db, job));
      }
    },
    {
      method: 'GET',
      path: '/api/memory/jobs/:id/instructions',
      handler: ({res, url, params, deps}) => {
        const mapped = getMemoryJob(deps.db, params.id);
        if (!mapped) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.memoryJobNotFound');
        const batches = listMemoryBatches(deps.db, mapped.id);
        const requested = Number(url.searchParams.get('batchIndex'));
        const batch = batches.find((row) => row.batchIndex === (Number.isFinite(requested) ? requested : 1))
          ?? batches[0];
        if (!batch) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.memoryJobNotFound');
        const session = getSession(deps.db, mapped.sessionId);
        const text = buildMemoryInstructions(mapped.locale, {
          session: session
            ? {id: session.id, startedAt: session.started_at, endedAt: session.ended_at}
            : null,
          broadcaster: {id: mapped.broadcasterId},
          batch: {
            index: batch.batchIndex,
            total: mapped.batchTotal,
            batchId: batch.batchId,
            taskId: batch.taskId,
            viewerCount: batch.viewerCount
          },
          jobId: mapped.id
        });
        sendJson(res, 200, {
          locale: mapped.locale,
          text,
          promptVersion: mapped.promptVersion,
          protocolVersion: mapped.protocolVersion,
          schemaVersion: mapped.schemaVersion,
          batch: {
            index: batch.batchIndex,
            batchId: batch.batchId,
            taskId: batch.taskId,
            viewerCount: batch.viewerCount,
            messageCount: batch.messageCount
          },
          promptVersionLabel: memoryInstructionVersion(mapped.locale)
        });
      }
    },
    {
      method: 'GET',
      path: '/api/memory/jobs/:id/batches/:index/download',
      handler: ({res, params, deps}) => {
        const batch = getMemoryBatch(deps.db, params.id, Number(params.index));
        if (!batch?.fileName) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.memoryPackageNotFound');
        const absolute = join(deps.paths.exports, batch.fileName);
        if (!existsSync(absolute)) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.memoryPackageNotFound');
        const stat = statSync(absolute);
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Length': stat.size,
          'Content-Disposition': `attachment; filename="${batch.fileName.replace(/"/g, '')}"`,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        });
        createReadStream(absolute).pipe(res);
      }
    },
    {
      method: 'GET',
      path: '/api/memory/viewers/:id',
      handler: ({res, url, params, deps}) => {
        const broadcasterId = url.searchParams.get('broadcasterId') || currentBroadcasterId(deps.db) || null;
        const view = buildViewerMemoryView(deps.db, {broadcasterId, viewerId: params.id});
        if (!view) throw notFound(ERROR_CODES.VIEWER_NOT_FOUND, 'errors.viewerNotFound');
        sendJson(res, 200, view);
      }
    },
    {
      method: 'POST',
      path: '/api/memory/viewers/:id/delete',
      handler: async ({req, res, params, deps}) => {
        const body = await readOptionalJson(req);
        const broadcasterId = body.broadcasterId || currentBroadcasterId(deps.db) || null;
        const result = deleteViewerMemory({
          db: deps.db,
          broadcasterId,
          viewerId: params.id,
          confirm: body.confirm === true,
          now: Date.now()
        });
        if (result.deleted) {
          deps.logger?.info({
            event: 'memory.deleted',
            viewerId: params.id,
            broadcasterId,
            facts: result.factsRemoved,
            versions: result.versionsRemoved
          });
        }
        sendJson(res, 200, result);
      }
    },
    {
      method: 'POST',
      path: '/api/memory/viewers/:id/facts/:factId/review',
      handler: async ({req, res, params, deps}) => {
        const body = await readOptionalJson(req);
        const broadcasterId = body.broadcasterId || currentBroadcasterId(deps.db) || null;
        const memory = getMemory(deps.db, {broadcasterId, viewerId: params.id});
        if (!memory) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.memoryNotFound');
        if (memory.status !== 'active') {
          throw new AppError('MEMORY_DELETED', {messageKey: 'errors.memoryDeleted', httpStatus: 409});
        }
        const result = reviewMemoryFact({
          db: deps.db,
          memoryId: memory.id,
          factId: params.factId,
          action: String(body.action ?? ''),
          now: Date.now()
        });
        if (!result.ok) {
          throw new AppError('MEMORY_REVIEW_FAILED', {
            messageKey: 'errors.memoryReviewFailed',
            details: {reason: result.reason},
            httpStatus: 409
          });
        }
        sendJson(res, 200, {
          ...result,
          view: buildViewerMemoryView(deps.db, {broadcasterId, viewerId: params.id})
        });
      }
    },
    {
      method: 'POST',
      path: '/api/memory/viewers/:id/rollback',
      handler: async ({req, res, params, deps}) => {
        const body = await readOptionalJson(req);
        const broadcasterId = body.broadcasterId || currentBroadcasterId(deps.db) || null;
        const memory = getMemory(deps.db, {broadcasterId, viewerId: params.id});
        if (!memory) throw notFound(ERROR_CODES.NOT_FOUND, 'errors.memoryNotFound');
        const result = rollbackMemory({
          db: deps.db,
          memoryId: memory.id,
          version: Number(body.version),
          now: Date.now()
        });
        if (!result.ok) {
          throw new AppError('MEMORY_ROLLBACK_FAILED', {
            messageKey: 'errors.memoryRollbackFailed',
            details: {reason: result.reason},
            httpStatus: 409
          });
        }
        deps.logger?.info({event: 'memory.rolled_back', memoryId: memory.id, version: result.version});
        sendJson(res, 200, {
          ...result,
          view: buildViewerMemoryView(deps.db, {broadcasterId, viewerId: params.id})
        });
      }
    },
    {
      method: 'POST',
      path: '/api/memory/import/preview',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req, {limit: MAX_MEMORY_IMPORT_BYTES + 64 * 1024});
        if (typeof body.json !== 'string') {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.aiImportTextRequired', httpStatus: 400});
        }
        const preview = validateMemoryImport({
          db: deps.db,
          text: body.json,
          source: body.source === 'file' ? 'file' : 'paste',
          now: Date.now()
        });
        sendJson(res, 200, {
          ok: preview.ok,
          action: preview.action,
          errors: preview.errors,
          warnings: preview.warnings,
          target: preview.target,
          totals: preview.totals,
          plan: preview.plan,
          operations: preview.operations,
          checksum: preview.checksum,
          evidence: {total: preview.evidenceTotal, missing: preview.evidenceMissing},
          requiresVersionConfirm: Boolean(preview.target?.requiresVersionConfirm),
          schemaVersion: preview.target?.schemaVersion ?? null
        });
      }
    },
    {
      method: 'POST',
      path: '/api/memory/import',
      handler: async ({req, res, deps}) => {
        const body = await readJsonBody(req, {limit: MAX_MEMORY_IMPORT_BYTES + 64 * 1024});
        if (typeof body.json !== 'string') {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.aiImportTextRequired', httpStatus: 400});
        }
        const outcome = importMemoryUpdate({
          db: deps.db,
          text: body.json,
          source: body.source === 'file' ? 'file' : 'paste',
          createVersion: body.createVersion === true,
          now: Date.now()
        });
        deps.logger?.info({
          event: 'memory.result_imported',
          jobId: outcome.job?.id ?? null,
          duplicate: outcome.duplicate,
          viewers: outcome.versions?.length ?? 0
        });
        sendJson(res, outcome.duplicate ? 200 : 201, {
          duplicate: outcome.duplicate,
          applied: outcome.applied,
          result: outcome.result,
          versions: outcome.versions ?? [],
          job: outcome.job ? buildMemoryJobView(deps.db, outcome.job) : null,
          totals: outcome.preview?.totals ?? null
        });
      }
    },
    {
      method: 'POST',
      path: '/api/memory/prune',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        const broadcasterId = body.broadcasterId || null;
        const result = pruneStaleMemories({
          db: deps.db,
          broadcasterId,
          olderThanDays: body.olderThanDays,
          dryRun: body.dryRun !== false,
          now: Date.now()
        });
        if (!result.dryRun) {
          deps.logger?.info({event: 'memory.pruned', removed: result.removed, days: result.days});
        }
        sendJson(res, 200, result);
      }
    },
    {
      method: 'GET',
      path: '/api/memory/retention',
      handler: ({res, url, deps}) => {
        sendJson(res, 200, memoryRetentionStatus(deps.db, {
          broadcasterId: url.searchParams.get('broadcasterId') || null
        }));
      }
    },
    {
      method: 'GET',
      path: '/api/monitoring',
      handler: ({res, deps}) => {
        if (!deps.monitoring) {
          throw new AppError('MONITORING_DISABLED', {messageKey: 'errors.monitoringDisabled', httpStatus: 503});
        }
        sendJson(res, 200, deps.monitoring.status());
      }
    },
    {
      method: 'POST',
      path: '/api/monitoring',
      handler: async ({req, res, deps}) => {
        if (!deps.monitoring) {
          throw new AppError('MONITORING_DISABLED', {messageKey: 'errors.monitoringDisabled', httpStatus: 503});
        }
        const body = await readOptionalJson(req);
        const target = await deps.monitoring.createTarget({
          platform: body.platform,
          input: body.input ?? body.url ?? body.roomId ?? body.channelId ?? body.handle,
          enabled: body.autoMonitor !== false && body.enabled !== false
        });
        sendJson(res, 201, {target});
      }
    },
    {
      method: 'PATCH',
      path: '/api/monitoring/:id',
      handler: async ({req, res, deps, params}) => {
        if (!deps.monitoring) {
          throw new AppError('MONITORING_DISABLED', {messageKey: 'errors.monitoringDisabled', httpStatus: 503});
        }
        const body = await readOptionalJson(req);
        const target = await deps.monitoring.updateTarget(params.id, {
          action: body.action ?? null,
          enabled: body.enabled === undefined ? null : body.enabled === true
        });
        sendJson(res, 200, {target});
      }
    },
    {
      method: 'POST',
      path: '/api/monitoring/:id/check',
      handler: async ({req, res, deps, params}) => {
        if (!deps.monitoring) {
          throw new AppError('MONITORING_DISABLED', {messageKey: 'errors.monitoringDisabled', httpStatus: 503});
        }
        await readOptionalJson(req);
        const target = await deps.monitoring.checkNow(params.id);
        sendJson(res, 200, {target});
      }
    },
    {
      method: 'DELETE',
      path: '/api/monitoring/:id',
      handler: async ({req, res, deps, params}) => {
        if (!deps.monitoring) {
          throw new AppError('MONITORING_DISABLED', {messageKey: 'errors.monitoringDisabled', httpStatus: 503});
        }
        const body = await readOptionalJson(req);
        const result = await deps.monitoring.deleteTarget(params.id, {confirm: body.confirm === true});
        sendJson(res, 200, result);
      }
    },
    {
      method: 'GET',
      path: '/api/monitoring/:id/sessions',
      handler: ({res, url, deps, params}) => {
        if (!deps.monitoring) {
          throw new AppError('MONITORING_DISABLED', {messageKey: 'errors.monitoringDisabled', httpStatus: 503});
        }
        const sessions = deps.monitoring.listSessions(params.id, {
          limit: url.searchParams.get('limit') ?? 20
        });
        sendJson(res, 200, {sessions: sessions.map((row) => serializeSessionRow(row))});
      }
    },
    {
      method: 'GET',
      path: '/api/bilibili/status',
      handler: ({res, deps}) => {
        sendJson(res, 200, deps.bilibili.status());
      }
    },    {
      method: 'POST',
      path: '/api/bilibili/login/qrcode',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        try {
          const qr = await deps.bilibili.loginWithQr();
          sendJson(res, 201, {url: qr.url, expiresAt: qr.expiresAt, state: qr.state});
        } catch (error) {
          throw bilibiliError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/bilibili/login/poll',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        try {
          const result = await deps.bilibili.pollLogin();
          sendJson(res, 200, {state: result.state, user: result.user});
        } catch (error) {
          throw bilibiliError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/bilibili/login/logout',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        await deps.bilibili.logout();
        sendJson(res, 200, deps.bilibili.status());
      }
    },
    {
      method: 'POST',
      path: '/api/bilibili/room',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const room = await deps.bilibili.checkRoom(body.roomId);
          sendJson(res, 200, {room});
        } catch (error) {
          throw bilibiliError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/bilibili/connect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.bilibili.connect(body.roomId);
          sendJson(res, 201, {
            session: serializeSessionRow(result.session),
            room: result.room,
            connection: result.connection
          });
        } catch (error) {
          throw bilibiliError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/bilibili/disconnect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        const result = await deps.bilibili.disconnect({sessionId: body.sessionId ?? null});
        if (result.reason === 'session_id_required') {
          throw sessionIdRequiredError({count: result.count, platform: 'bilibili'});
        }
        sendJson(res, 200, {stopped: Boolean(result?.stopped), session: serializeSessionRow(result?.session ?? null)});
      }
    },
    {
      method: 'GET',
      path: '/api/youtube/status',
      handler: ({res, deps}) => {
        sendJson(res, 200, deps.youtube.status());
      }
    },
    {
      method: 'POST',
      path: '/api/youtube/video',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const video = await deps.youtube.checkVideo(body.url ?? body.videoId ?? body.input);
          sendJson(res, 200, {video});
        } catch (error) {
          throw youtubeError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/youtube/connect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.youtube.connect(body.url ?? body.videoId ?? body.input);
          sendJson(res, 201, {
            session: serializeSessionRow(result.session),
            video: result.video,
            connection: result.connection
          });
        } catch (error) {
          throw youtubeError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/youtube/disconnect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.youtube.disconnect({sessionId: body.sessionId ?? null});
          sendJson(res, 200, {stopped: Boolean(result?.stopped), session: serializeSessionRow(result?.session ?? null)});
        } catch (error) {
          throw youtubeError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/youtube/retention/apply',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        const result = deps.youtube.applyRetention();
        sendJson(res, 200, result);
      }
    },
    {
      method: 'GET',
      path: '/api/twitch/status',
      handler: ({res, deps}) => {
        sendJson(res, 200, deps.twitch.status());
      }
    },
    {
      method: 'POST',
      path: '/api/twitch/channel',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const channel = await deps.twitch.checkChannel(body.url ?? body.login ?? body.input);
          sendJson(res, 200, {channel});
        } catch (error) {
          throw twitchError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/twitch/connect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.twitch.connect(body.url ?? body.login ?? body.input);
          sendJson(res, 201, {
            session: serializeSessionRow(result.session),
            channel: result.channel,
            connection: result.connection
          });
        } catch (error) {
          throw twitchError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/twitch/disconnect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.twitch.disconnect({sessionId: body.sessionId ?? null});
          sendJson(res, 200, {
            stopped: Boolean(result?.stopped),
            session: serializeSessionRow(result?.session ?? null)
          });
        } catch (error) {
          throw twitchError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/twitch/retention/apply',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        const result = deps.twitch.applyRetention();
        sendJson(res, 200, result);
      }
    },
    {
      method: 'GET',
      path: '/api/douyin/status',
      handler: ({res, deps}) => {
        sendJson(res, 200, deps.douyin.status());
      }
    },
    {
      method: 'POST',
      path: '/api/douyin/room',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const room = await deps.douyin.checkRoom(body.url ?? body.webRid ?? body.input);
          sendJson(res, 200, {room});
        } catch (error) {
          throw douyinError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/douyin/connect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.douyin.connect(body.url ?? body.webRid ?? body.input);
          sendJson(res, 201, {
            session: serializeSessionRow(result.session),
            room: result.room,
            connection: result.connection
          });
        } catch (error) {
          throw douyinError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/douyin/disconnect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.douyin.disconnect({sessionId: body.sessionId ?? null});
          if (result.reason === 'session_id_required') {
            throw sessionIdRequiredError({count: result.count, platform: 'douyin'});
          }
          sendJson(res, 200, {
            stopped: Boolean(result?.stopped),
            session: serializeSessionRow(result?.session ?? null)
          });
        } catch (error) {
          throw douyinError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/douyin/retention/apply',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        const result = deps.douyin.applyRetention();
        sendJson(res, 200, result);
      }
    },
    {
      method: 'POST',
      path: '/api/douyin/login/browser/start',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        try {
          const result = await deps.douyin.startBrowserLogin();
          sendJson(res, 200, result);
        } catch (error) {
          throw douyinError(error);
        }
      }
    },
    {
      method: 'GET',
      path: '/api/douyin/login/browser/status',
      handler: ({res, deps}) => {
        sendJson(res, 200, deps.douyin.browserLoginStatus());
      }
    },
    {
      method: 'POST',
      path: '/api/douyin/login/browser/cancel',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        try {
          const result = await deps.douyin.cancelBrowserLogin();
          sendJson(res, 200, result);
        } catch (error) {
          throw douyinError(error);
        }
      }
    },
    {
      method: 'GET',
      path: '/api/douyin/login/check',
      handler: async ({res, deps}) => {
        try {
          const result = await deps.douyin.checkLogin();
          sendJson(res, 200, result);
        } catch (error) {
          throw douyinError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/douyin/login/logout',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        try {
          const status = await deps.douyin.logout();
          sendJson(res, 200, status);
        } catch (error) {
          throw douyinError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/douyin/login/cookie',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.douyin.applyCookie(body.cookie);
          sendJson(res, 200, result);
        } catch (error) {
          throw douyinError(error);
        }
      }
    },
    {
      method: 'GET',
      path: '/api/storage/content',
      handler: ({res, url, deps}) => {
        const sessionId = url.searchParams.get('sessionId');
        if (!sessionId) {
          throw new AppError(ERROR_CODES.BAD_REQUEST, {messageKey: 'errors.badRequest', httpStatus: 400});
        }
        sendJson(res, 200, {stats: contentStats(deps.db, sessionId)});
      }
    },
    {
      method: 'GET',
      path: '/api/tiktok/status',
      handler: ({res, deps}) => {
        sendJson(res, 200, deps.tiktok.status());
      }
    },
    {
      method: 'POST',
      path: '/api/tiktok/cleanup',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        const result = await deps.tiktok.startup();
        sendJson(res, 200, result);
      }
    },
    {
      method: 'POST',
      path: '/api/tiktok/room',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const room = await deps.tiktok.checkRoom(body.url ?? body.uniqueId ?? body.input);
          sendJson(res, 200, {room});
        } catch (error) {
          throw tiktokError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/tiktok/connect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.tiktok.connect(body.url ?? body.uniqueId ?? body.input);
          sendJson(res, 201, {
            session: serializeSessionRow(result.session),
            room: result.room,
            connection: result.connection
          });
        } catch (error) {
          throw tiktokError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/tiktok/disconnect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.tiktok.disconnect({sessionId: body.sessionId ?? null});
          if (!result?.stopped && result?.reason === 'session_id_required') {
            throw sessionIdRequiredError({count: result.count, platform: 'tiktok'});
          }
          sendJson(res, 200, {
            stopped: Boolean(result?.stopped),
            session: serializeSessionRow(result?.session ?? null)
          });
        } catch (error) {
          throw tiktokError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/tiktok/retention/apply',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        const result = deps.tiktok.applyRetention();
        sendJson(res, 200, result);
      }
    },
    {
      method: 'GET',
      path: '/api/kick/status',
      handler: ({res, deps}) => {
        sendJson(res, 200, deps.kick.status());
      }
    },
    {
      method: 'POST',
      path: '/api/kick/room',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const room = await deps.kick.checkRoom(body.url ?? body.slug ?? body.input);
          sendJson(res, 200, {room});
        } catch (error) {
          throw kickError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/kick/connect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.kick.connect(body.url ?? body.slug ?? body.input);
          sendJson(res, 201, {
            session: serializeSessionRow(result.session),
            room: result.room,
            connection: result.connection
          });
        } catch (error) {
          throw kickError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/kick/disconnect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.kick.disconnect({sessionId: body.sessionId ?? null});
          if (!result?.stopped && result?.reason === 'session_id_required') {
            throw sessionIdRequiredError({count: result.count, platform: 'kick'});
          }
          sendJson(res, 200, {
            stopped: Boolean(result?.stopped),
            session: serializeSessionRow(result?.session ?? null)
          });
        } catch (error) {
          throw kickError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/kick/retention/apply',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        const result = deps.kick.applyRetention();
        sendJson(res, 200, result);
      }
    },
    {
      method: 'GET',
      path: '/api/kuaishou/status',
      handler: ({res, deps}) => {
        sendJson(res, 200, deps.kuaishou.status());
      }
    },
    {
      method: 'POST',
      path: '/api/kuaishou/room',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          // While collection is disabled this is a pure parser: the response
          // states that authorization is required and makes no network request.
          const room = await deps.kuaishou.checkRoom(body.url ?? body.eid ?? body.input);
          sendJson(res, 200, {room});
        } catch (error) {
          throw kuaishouError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/kuaishou/connect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.kuaishou.connect(body.url ?? body.eid ?? body.input);
          sendJson(res, 201, {
            session: serializeSessionRow(result.session),
            room: result.room,
            connection: result.connection
          });
        } catch (error) {
          throw kuaishouError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/kuaishou/disconnect',
      handler: async ({req, res, deps}) => {
        const body = await readOptionalJson(req);
        try {
          const result = await deps.kuaishou.disconnect({sessionId: body.sessionId ?? null});
          if (!result?.stopped && result?.reason === 'session_id_required') {
            throw sessionIdRequiredError({count: result.count, platform: 'kuaishou'});
          }
          sendJson(res, 200, {
            stopped: Boolean(result?.stopped),
            session: serializeSessionRow(result?.session ?? null)
          });
        } catch (error) {
          throw kuaishouError(error);
        }
      }
    },
    {
      method: 'POST',
      path: '/api/kuaishou/retention/apply',
      handler: async ({req, res, deps}) => {
        await readOptionalJson(req);
        const result = deps.kuaishou.applyRetention();
        sendJson(res, 200, result);
      }
    }
  ];
}

/** Exposed for tests. */
export const __internal = {SPEEDS, statusPayload, effectiveSettings};
