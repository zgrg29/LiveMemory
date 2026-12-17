import {ContentSearch} from './content-search.mjs';
import {writeFileSync, rmSync} from 'node:fs';
import {TranscriptAnalysis} from '../transcripts/analysis.mjs';
import {SessionMedia} from '../transcripts/media.mjs';
import {youtubeMediaAdapter} from '../transcripts/youtube-media.mjs';
import {SpeechJobs} from '../transcripts/speech.mjs';
import {WhisperSpeechProvider} from '../transcripts/whisper.mjs';
import {preservePreMigrationDatabase} from './pre-migration.mjs';
import {join} from 'node:path';
import {openDatabase, closeDatabase} from '../storage/database/connection.mjs';
import {migrate} from '../storage/database/migrations/index.mjs';
import {createPaths, ensureDirectories, assertWritable} from './paths.mjs';
import {SettingsStore} from './settings-store.mjs';
import {createAuthService} from './auth.mjs';
import {EventStream} from './sse.mjs';
import {SessionManager} from '../platforms/shared/session-manager.mjs';
import {BilibiliService} from '../platforms/bilibili/service.mjs';
import {YouTubeService} from '../platforms/youtube/service.mjs';
import {TwitchService} from '../platforms/twitch/service.mjs';
import {DouyinService} from '../platforms/douyin/service.mjs';
import {TikTokService} from '../platforms/tiktok/service.mjs';
import {KickService} from '../platforms/kick/service.mjs';
import {KuaishouService} from '../platforms/kuaishou/service.mjs';
import {resolveKuaishouAccess} from '../platforms/kuaishou/policy.mjs';
import {MonitoringManager} from '../monitoring/manager.mjs';
import {ProviderConfigStore} from '../ai/providers/store.mjs';
import {WindowsCredentialStore} from '../platforms/shared/credential-store.mjs';
import {AnalysisRunner} from '../ai/api/runner.mjs';
import {ReportTranslationService} from '../ai/translation/service.mjs';
import {runRetention} from '../storage/retention.mjs';
import {createApp} from './app.mjs';
import {startHttpServer, resolveWebRoot} from './http.mjs';
import {detectInstalledLocales} from './locale-resources.mjs';
import {recoverRestoreJournal} from './backup/journal.mjs';
import {BackupJobRegistry} from './backup-jobs.mjs';
import {serializeEvent} from './serializers.mjs';
import {detectSystemLocale} from '../shared/locale.mjs';
import {AppError} from '../shared/errors.mjs';
import {APP_VERSION} from '../shared/app-info.mjs';
import {isoFromEpochMs} from '../shared/time.mjs';

/**
 * Start the full application (settings, database, platform manager, HTTP).
 * Shared by the Windows launcher, development runs and integration tests.
 *
 * The database-dependent services are built by `buildRuntime`, so a verified
 * data-folder relocation can stop the old runtime, build a new one at the
 * target and keep the same HTTP socket (and open console) alive.
 */

function writeRuntime(paths, payload) {
  writeFileSync(paths.runtimeFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

function removeRuntime(paths) {
  try {
    rmSync(paths.runtimeFile, {force: true});
  } catch {
    /* best effort */
  }
}

function buildPortCandidates(preferred) {
  const base = Number.isInteger(preferred) && preferred > 0 ? preferred : 47800;
  const candidates = [];
  for (let offset = 0; offset < 10; offset += 1) candidates.push(base + offset);
  candidates.push(0); // let the OS pick any free port
  return candidates;
}

/**
 * Test-only loopback override used by the packaged EXE lifecycle replay.
 * It is restricted to http(s) on 127.0.0.1/localhost so it cannot redirect
 * public page reads to a remote host or carry credentials anywhere.
 */
function resolveYouTubeWebBase(explicit, env) {
  if (explicit) return explicit;
  const raw = env?.LIVE_MEMORY_TEST_YOUTUBE_WEB_BASE;
  if (!raw) return null;
  try {
    const url = new URL(String(raw));
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export async function startServer({
  dataDir,
  port = null,
  logger = null,
  now = () => Date.now(),
  webRoot = null,
  systemLocale = null,
  youtubeWebBase = null,
  youtubeAdapterOptions = null,
  twitchClient = null,
  twitchAdapterOptions = null,
  twitchWebSocketImpl = null,
  douyinClient = null,
  douyinLogin = null,
  douyinBrowserLogin = null,
  douyinBrowserLoginOptions = null,
  douyinAdapterOptions = null,
  douyinWebSocketImpl = null,
  douyinFetchImpl = null,
  tiktokClient = null,
  tiktokAdapterOptions = null,
  tiktokFetchImpl = null,
  tiktokWebSocketImpl = null,
  tiktokTtwidProvider = null,
  kickHttp = null,
  kickAdapterOptions = null,
  kickWebSocketImpl = null,
  kuaishouAccess = null,
  kuaishouFetchImpl = null,
  kuaishouAdapterOptions = null,
  beginLockMove = null,
  auto = null,
  buildInfo = null,
  extraMediaAdapters = [],
  speechProviders = [new WhisperSpeechProvider()],
  auth: authOptions = null,
  env = process.env,
  // Production passes this from the launcher. It stays opt-in so in-process
  // tests and embedded callers never touch the real Windows vault by accident.
  useWindowsCredentialManager = false,
  credentialStore = null
} = {}) {
  if (!dataDir) throw new Error('startServer: dataDir is required');
  const hub = new EventStream();
  // Session security is enabled by default. `auth: false` exists solely for the
  // large existing data/API test suite, which starts the server in-process and
  // would otherwise need a cookie for every fixture request; the dedicated
  // tests in tests/integration/api-auth.test.mjs exercise the enabled path.
  const auth = createAuthService({
    ...(authOptions && typeof authOptions === 'object' ? authOptions : {}),
    enabled: authOptions !== false,
    now,
    logger
  });
  let runtime = null;

  function buildRuntime(dir, {skipRestoreRecovery = false} = {}) {
    const paths = ensureDirectories(createPaths(dir));
    assertWritable(paths);
    // A backup restore can be interrupted between two atomic renames. Resolve
    // the journal before opening the database so the app never starts on a
    // half-swapped folder. The restore's own in-process rebuild passes
    // `skipRestoreRecovery`: it still owns the journal and must be able to roll
    // back if opening the migrated database fails.
    const restoreRecovery = skipRestoreRecovery
      ? {action: 'in-progress'}
      : recoverRestoreJournal({paths, logger});
    const settingsStore = new SettingsStore({file: paths.settingsFile, logger});
    settingsStore.load();
    const db = openDatabase({file: paths.databaseFile});
    let migration;
    try {
      preservePreMigrationDatabase(db, paths);
      migration = migrate(db, {now: now(), log: (record) => logger?.info(record)});
    } catch (error) {
      closeDatabase(db);
      throw error;
    }
    const sessionManager = new SessionManager({
      db,
      settings: settingsStore,
      logger,
      now,
      onEvent: (event) => hub.broadcast('event', serializeEvent(event)),
      onStatusChange: (status) => hub.broadcast('status', status)
    });
    const recovered = sessionManager.recoverInterrupted();
    const bilibili = new BilibiliService({
      secretsDir: paths.secrets,
      sessionManager,
      logger,
      now
    });
    const youtube = new YouTubeService({
      sessionManager,
      db,
      settings: settingsStore,
      logger,
      now,
      webBase: resolveYouTubeWebBase(youtubeWebBase, env),
      ...(youtubeAdapterOptions ? {adapterOptions: youtubeAdapterOptions} : {})
    });
    const twitch = new TwitchService({
      sessionManager,
      db,
      settings: settingsStore,
      logger,
      now,
      ...(twitchClient ? {client: twitchClient} : {}),
      ...(twitchWebSocketImpl ? {WebSocketImpl: twitchWebSocketImpl} : {}),
      ...(twitchAdapterOptions ? {adapterOptions: twitchAdapterOptions} : {})
    });
    const douyin = new DouyinService({
      sessionManager,
      secretsDir: paths.secrets,
      dataDir: paths.root,
      db,
      settings: settingsStore,
      logger,
      now,
      ...(douyinFetchImpl ? {fetchImpl: douyinFetchImpl} : {}),
      ...(douyinClient ? {client: douyinClient} : {}),
      ...(douyinLogin ? {login: douyinLogin} : {}),
      ...(douyinBrowserLogin ? {browserLogin: douyinBrowserLogin} : {}),
      ...(douyinBrowserLoginOptions ? {browserLoginOptions: douyinBrowserLoginOptions} : {}),
      ...(douyinWebSocketImpl ? {WebSocketImpl: douyinWebSocketImpl} : {}),
      ...(douyinAdapterOptions ? {adapterOptions: douyinAdapterOptions} : {})
    });
    // TikTok has one capture path: the anonymous local WebSocket. No login, no
    // paid signing service and no dedicated browser profile. It uses the same
    // SessionManager/EventIngest pipeline as every other platform.
    const tiktok = new TikTokService({
      sessionManager,
      db,
      settings: settingsStore,
      logger,
      now,
      dataDir: paths.root,
      ...(tiktokFetchImpl ? {fetchImpl: tiktokFetchImpl} : {}),
      ...(tiktokClient ? {client: tiktokClient} : {}),
      ...(tiktokWebSocketImpl ? {WebSocketImpl: tiktokWebSocketImpl} : {}),
      ...(tiktokTtwidProvider ? {ttwidProvider: tiktokTtwidProvider} : {}),
      ...(tiktokAdapterOptions ? {adapterOptions: tiktokAdapterOptions} : {})
    });
    // Kick has one capture path: the anonymous Centrifugo feed. No account,
    // cookie, API key or third-party service; it uses the same
    // SessionManager/EventIngest pipeline as every other platform.
    const kick = new KickService({
      sessionManager,
      db,
      settings: settingsStore,
      logger,
      now,
      ...(kickHttp ? {http: kickHttp} : {}),
      ...(kickWebSocketImpl ? {WebSocketImpl: kickWebSocketImpl} : {}),
      ...(kickAdapterOptions ? {adapterOptions: kickAdapterOptions} : {})
    });
    // Kuaishou is integrated as a preview: URL parsing, storage, analysis, UI
    // and monitoring exist, but live H5 collection stays disabled until an
    // operator records written permission. The access switch is resolved from
    // the environment, so a normal build never reaches the H5 endpoints.
    const kuaishou = new KuaishouService({
      sessionManager,
      db,
      settings: settingsStore,
      logger,
      now,
      access: kuaishouAccess ?? resolveKuaishouAccess({env}),
      ...(kuaishouFetchImpl ? {fetchImpl: kuaishouFetchImpl} : {}),
      ...(kuaishouAdapterOptions ? {adapterOptions: kuaishouAdapterOptions} : {})
    });
    const monitoring = new MonitoringManager({
      db,
      sessionManager,
      bilibili,
      youtube,
      twitch,
      douyin,
      tiktok,
      kick,
      kuaishou,
      logger,
      now,      onChange: () => {
        try {
          hub.broadcast('monitoring', monitoring.status());
        } catch (error) {
          logger?.warn({event: 'monitor.broadcast.failed', code: error?.code ?? 'unknown'});
        }
      }
    });
    runRetention(db, {
      now: now(),
      days: settingsStore.get().youtubeRawRetentionDays,
      logger
    });
    // Twitch public chat follows the same conservative 30-day raw-content
    // policy. It is a separate platform scope so no YouTube/Bilibili data is
    // touched by Twitch retention runs.
    runRetention(db, {
      now: now(),
      days: 30,
      platforms: ['twitch'],
      logger
    });
    // Douyin public chat follows the same 30-day raw-content policy, scoped to
    // Douyin only so Twitch/YouTube/Bilibili data is never touched.
    runRetention(db, {
      now: now(),
      days: 30,
      platforms: ['douyin'],
      logger
    });
    // TikTok events follow the same 30-day raw-content policy, scoped to TikTok.
    runRetention(db, {
      now: now(),
      days: 30,
      platforms: ['tiktok'],
      logger
    });
    // Kick events follow the same 30-day raw-content policy, scoped to Kick.
    runRetention(db, {
      now: now(),
      days: 30,
      platforms: ['kick'],
      logger
    });
    // Kuaishou raw H5 content follows the same 30-day policy, scoped to
    // Kuaishou only. This runs even while collection is disabled so previously
    // collected local rows still expire on schedule.
    runRetention(db, {
      now: now(),
      days: 30,
      platforms: ['kuaishou'],
      logger
    });
    const providerCredentialStore = credentialStore
      ?? (useWindowsCredentialManager
        ? new WindowsCredentialStore({tempDir: paths.cache})
        : null);
    const providerConfigStore = new ProviderConfigStore({
      configFile: join(paths.config, 'ai-providers.json'),
      secretsDir: paths.secrets,
      now,
      credentialStore: providerCredentialStore
    });
    providerConfigStore.load();
    const options = {db, cache: paths.cache, buildInfo, now};
    const sessionMedia = new SessionMedia(db, [youtubeMediaAdapter(options),
      ...extraMediaAdapters.map(createAdapter => createAdapter(options))]);
    const transcriptAnalysis = new TranscriptAnalysis({db, store: providerConfigStore, fetchImpl: auto?.fetchImpl,
      logger, now, requireSession: id => sessionMedia.require(id)});
    // Embedded tests pass a mock provider and decide explicitly when to resume.
    if (!auto) setImmediate(() => transcriptAnalysis.resumeInterrupted());
    const speechJobs = new SpeechJobs({db, cache: paths.cache, providers: speechProviders});
    const analysisRunner = new AnalysisRunner({
      db,
      paths,
      configStore: providerConfigStore,
      logger,
      now,
      ...(auto ?? {})
    });
    analysisRunner.onSessionReady = (sessionId, input, locale) =>
      transcriptAnalysis.start(sessionId, input, locale);
    const translationService = new ReportTranslationService({
      db,
      configStore: providerConfigStore,
      logger,
      now,
      ...(auto ?? {})
    });
    return {
      paths,
      db,
      contentSearch: new ContentSearch(paths.databaseFile),
      settingsStore,
      sessionManager,
      bilibili,
      youtube,
      twitch,
      douyin,
      tiktok,
      kick,
      kuaishou,
      monitoring,
      transcriptAnalysis,
      sessionMedia,
      speechJobs,
      providerConfigStore,
      analysisRunner,
      translationService,
      recovered,
      migration,
      restoreRecovery
    };
  }

  async function stopAdapters(instance) {
    await instance.contentSearch.reset();
    // Stop the scheduler first: it must not start a new session while the
    // manager and database are being torn down.
    try {
      instance.monitoring?.stop();
    } catch (error) {
      logger?.error({event: 'shutdown.monitor.failed', code: error?.code ?? 'unknown'});
    }
    // Automatic analysis is an in-process task that also writes analysis rows;
    // abort it before the database is closed.
    try {
      await instance.sessionMedia?.shutdown();
      await instance.speechJobs?.shutdown();
      await instance.analysisRunner?.shutdown();
      await instance.transcriptAnalysis?.shutdown();
    } catch (error) {
      logger?.error({event: 'shutdown.analysis.failed', code: error?.code ?? 'unknown'});
    }
    // Translation runs are display-only, but they may still be writing cache
    // rows; abort them before the database closes.
    try {
      await instance.translationService?.shutdown();
    } catch (error) {
      logger?.error({event: 'shutdown.translation.failed', code: error?.code ?? 'unknown'});
    }
    // A browser-assisted Douyin login keeps a dedicated Chrome/Edge window
    // open. Close it before the process exits so it never outlives LiveMemory.
    try {
      await instance.douyin?.shutdown();
    } catch (error) {
      logger?.error({event: 'shutdown.douyin.failed', code: error?.code ?? 'unknown'});
    }
    // TikTok's browser transport keeps a dedicated Chrome/Edge window open.
    try {
      await instance.tiktok?.shutdown();
    } catch (error) {
      logger?.error({event: 'shutdown.tiktok.failed', code: error?.code ?? 'unknown'});
    }
    try {
      await instance.kick?.shutdown();
    } catch (error) {
      logger?.error({event: 'shutdown.kick.failed', code: error?.code ?? 'unknown'});
    }
    try {
      await instance.kuaishou?.shutdown();
    } catch (error) {
      logger?.error({event: 'shutdown.kuaishou.failed', code: error?.code ?? 'unknown'});
    }
    // SessionManager owns every adapter, including their per-stream timers.
    try {
      await instance.sessionManager.shutdown();
    } catch (error) {
      logger?.error({event: 'shutdown.session.failed', code: error?.code ?? 'unknown'});
    }
  }

  async function stopRuntime(instance) {
    await stopAdapters(instance);
    closeDatabase(instance.db);
  }

  runtime = buildRuntime(dataDir);
  const startedAt = now();
  const state = {port: 0, maintenance: false};
  const backupJobs = new BackupJobRegistry({now});
  const resolvedWebRoot = webRoot ?? resolveWebRoot();
  const availableLocales = detectInstalledLocales(resolvedWebRoot);
  const deps = {
    backupJobs,
    get paths() { return runtime.paths; },
    get db() { return runtime.db; },
    get contentSearch() { return runtime.contentSearch; },
    get settingsStore() { return runtime.settingsStore; },
    get sessionManager() { return runtime.sessionManager; },
    get bilibili() { return runtime.bilibili; },
    get youtube() { return runtime.youtube; },
    get twitch() { return runtime.twitch; },
    get douyin() { return runtime.douyin; },
    get tiktok() { return runtime.tiktok; },
    get kick() { return runtime.kick; },
    get kuaishou() { return runtime.kuaishou; },
    get monitoring() { return runtime.monitoring; },
    get providerConfigStore() { return runtime.providerConfigStore; },
    get transcriptAnalysis() { return runtime.transcriptAnalysis; },
    get sessionMedia() { return runtime.sessionMedia; },
    get speechJobs() { return runtime.speechJobs; },
    get analysisRunner() { return runtime.analysisRunner; },
    get translationService() { return runtime.translationService; },
    get maintenance() { return state.maintenance; },
    set maintenance(value) {
      state.maintenance = Boolean(value);
      if (value) runtime.contentSearch.reset();
    },
    auth,
    hub,
    logger,
    startedAt,
    buildInfo,
    webRoot: resolvedWebRoot,
    availableLocales,
    getPort: () => state.port,
    systemLocale: systemLocale ?? detectSystemLocale(process.env, {available: availableLocales}),
    env,
    relocation: {
      get current() { return runtime; },
      stop: () => stopRuntime(runtime),
      stopAdapters: () => stopAdapters(runtime),
      closeDatabase: () => closeDatabase(runtime.db),
      build: (dir, options) => buildRuntime(dir, options),
      close: (instance) => stopRuntime(instance),
      swap: (next) => { runtime = next; },
      beginLockMove
    }
  };
  const handler = createApp(deps);

  const preferred = port ?? deps.settingsStore.get().preferredPort ?? 47800;
  const candidates = port === 0 ? [0] : buildPortCandidates(preferred);
  let server = null;
  let lastError = null;
  for (const candidate of candidates) {
    try {
      server = await startHttpServer({handler, preferredPort: candidate, logger});
      break;
    } catch (error) {
      if (error.code === 'PORT_UNAVAILABLE') {
        lastError = error;
        continue;
      }
      closeDatabase(runtime.db);
      throw error;
    }
  }
  if (!server) {
    closeDatabase(runtime.db);
    throw new AppError('PORT_UNAVAILABLE', {
      messageKey: 'errors.portUnavailable',
      httpStatus: 409,
      cause: lastError
    });
  }

  state.port = server.address().port;
  const url = `http://127.0.0.1:${state.port}/`;
  // Only the browser URL carries the one-time token, and only in the fragment.
  // runtime.json/logs keep the plain URL so the token is never persisted.
  const browserUrl = auth.browserUrl(url);
  const testBootstrapFile = env.LIVE_MEMORY_TEST_BOOTSTRAP_FILE ?? null;
  if (testBootstrapFile) {
    try {
      writeFileSync(testBootstrapFile, `${browserUrl}\n`, 'utf8');
    } catch {
      /* the automated replay can report a missing file itself */
    }
  }
  writeRuntime(deps.paths, {
    pid: process.pid,
    port: state.port,
    url,
    version: buildInfo?.version ?? APP_VERSION,
    buildId: buildInfo?.buildId ?? null,
    commit: buildInfo?.commit ?? null,
    startedAt: isoFromEpochMs(startedAt)
  });
  logger?.info({
    event: 'server.ready',
    port: state.port,
    url,
    dataDir: deps.paths.root,
    schemaVersion: runtime.migration.to,
    recoveredSessions: runtime.recovered.length,
    restoreRecovery: runtime.restoreRecovery?.action ?? 'none',
    version: buildInfo?.version ?? APP_VERSION,
    buildId: buildInfo?.buildId ?? null,
    commit: buildInfo?.commit ?? null,
    buildMode: buildInfo?.mode ?? null
  });

  // Restore persisted automatic-monitoring targets. Checks are staggered, so a
  // restart with many channels does not produce a request burst.
  runtime.monitoring.start();

  // TikTok startup work: restore the cached anonymous device cookie and remove
  // the retired browser-relay profile/login marker. Best-effort and off the
  // critical path: a failure here must not stop the server.
  runtime.tiktok?.startup?.()
    .then((result) => {
      const cleanup = result?.legacyCleanup ?? null;
      if (cleanup?.removed?.length) {
        logger?.info({event: 'tiktok.legacy.cleanup.applied', removed: cleanup.removed.length});
      }
    })
    .catch((error) => {
      logger?.warn({event: 'tiktok.startup.failed', code: error?.code ?? 'unknown'});
    });

  // Historical rows abandoned by a crash/shutdown are probed after the server
  // is available so a slow/blocked platform cannot delay startup. The probe is
  // idempotent, never changes `ended_at`, and only annotates platform state.
  runtime.bilibili?.repairHistoricalSessions({now: now()})
    .then((result) => {
      if (result.checked > 0) {
        logger?.info({
          event: 'session.platform.repair.summary',
          checked: result.checked,
          updated: result.updated,
          failed: result.failed,
          skipped: result.skipped
        });
      }
    })
    .catch((error) => {
      logger?.warn({event: 'session.platform.repair.error', code: error?.code ?? 'unknown'});
    });

  let closed = false;
  async function close() {
    if (closed) return false;
    closed = true;
    try {
      hub.closeAll();
    } catch {
      /* ignore */
    }
    await stopAdapters(runtime);
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 3000);
      timer.unref?.();
      server.close(() => {
        clearTimeout(timer);
        resolve();
      });
      server.closeIdleConnections?.();
    });
    server.closeAllConnections?.();
    closeDatabase(runtime.db);
    removeRuntime(runtime.paths);
    if (testBootstrapFile) {
      try {
        rmSync(testBootstrapFile, {force: true});
      } catch {
        /* best effort */
      }
    }
    logger?.info({event: 'server.closed', port: state.port});
    return true;
  }

  return {
    server,
    url,
    browserUrl,
    auth,
    port: state.port,
    get paths() { return runtime.paths; },
    get db() { return runtime.db; },
    get settings() { return runtime.settingsStore; },
    get sessionManager() { return runtime.sessionManager; },
    get bilibili() { return runtime.bilibili; },
    get youtube() { return runtime.youtube; },
    get twitch() { return runtime.twitch; },
    get douyin() { return runtime.douyin; },
    get tiktok() { return runtime.tiktok; },
    get kick() { return runtime.kick; },
    get kuaishou() { return runtime.kuaishou; },
    get monitoring() { return runtime.monitoring; },
    get providerConfigStore() { return runtime.providerConfigStore; },
    get transcriptAnalysis() { return runtime.transcriptAnalysis; },
    get sessionMedia() { return runtime.sessionMedia; },
    get speechJobs() { return runtime.speechJobs; },
    get analysisRunner() { return runtime.analysisRunner; },
    get translationService() { return runtime.translationService; },
    get runtime() { return runtime; },
    get deps() { return deps; },
    backupJobs,
    hub,
    get recovered() { return runtime.recovered; },
    get migration() { return runtime.migration; },
    startedAt,
    systemLocale: deps.systemLocale,
    close,
    webRoot: deps.webRoot
  };
}
