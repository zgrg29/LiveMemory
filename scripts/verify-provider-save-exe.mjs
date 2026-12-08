import {spawn, spawnSync} from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import {createServer} from 'node:http';
import {join, resolve} from 'node:path';
import {manifestLevel} from './pe-manifest.mjs';
import {prepareTestExe} from './test-exe-copy.mjs';
import {ProviderConfigStore} from '../src/ai/providers/store.mjs';
import {WindowsCredentialStore} from '../src/platforms/shared/credential-store.mjs';

/**
 * Real Windows EXE acceptance for the Provider save flow.
 *
 * The shipped EXE is requireAdministrator. This script verifies that manifest,
 * then runs an asInvoker copy of the identical binary (same buildId) because an
 * automated session cannot accept UAC. It never modifies the shipped EXE.
 *
 * Every scenario uses a fresh data directory under tests/.tmp; the real user
 * %LOCALAPPDATA%\LiveMemory is never read or written.
 */

const distExe = resolve(process.argv[2] ?? 'dist/LiveMemory.exe');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const root = resolve('tests', '.tmp', `verify-provider-save-${stamp}`);
mkdirSync(root, {recursive: true});
const exe = prepareTestExe({source: distExe, target: join(root, 'LiveMemory-asInvoker.exe')});
const dataDir = join(root, 'data');
const localAppData = join(root, 'localappdata');
const locationDir = join(root, 'location');
const backupDir = join(root, 'backups');
for (const dir of [dataDir, localAppData, locationDir, backupDir]) mkdirSync(dir, {recursive: true});

const results = [];
let childCounter = 0;
let authCookie = null;
// Every random reference created by this test is removed from the real vault in
// `finally`, so a failed assertion cannot leave test keys in the user's account.
const vaultReferences = new Set();

function trackCredentialReference(response) {
  const reference = response?.json?.config?.credentialReference;
  if (typeof reference === 'string' && reference.startsWith('aicred_')) vaultReferences.add(reference);
}

function record(name, passed, details = []) {
  results.push({name, passed, details});
  process.stdout.write(`${passed ? 'PASS' : 'FAIL'}  ${name}\n`);
  for (const line of details) process.stdout.write(`      ${line}\n`);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function httpJson(url, {method = 'GET', body = null, cookie = authCookie} = {}) {
  const headers = body ? {'content-type': 'application/json'} : {};
  if (cookie) headers.cookie = cookie;
  const response = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000)
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return {status: response.status, json, text};
}

async function waitFor(predicate, {timeoutMs = 90000, intervalMs = 200} = {}) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await sleep(intervalMs);
  }
  throw new Error(`timed out after ${timeoutMs} ms${last ? ` (${last.message})` : ''}`);
}

function runtimeInfo(dir = dataDir) {
  const file = join(dir, 'runtime', 'runtime.json');
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

/**
 * Read the real vault through the production backend. The EXE under test writes
 * with its own process; a fresh store instance avoids a stale cache.
 */
function vaultRead(reference) {
  try {
    return new WindowsCredentialStore({tempDir: join(root, 'vault-temp')}).read(reference);
  } catch (error) {
    return `ERROR:${error?.code ?? 'UNKNOWN'}`;
  }
}

async function authenticate(baseUrl, bootstrapFile) {
  const browserUrl = await waitFor(() => {
    if (!existsSync(bootstrapFile)) return null;
    const text = readFileSync(bootstrapFile, 'utf8').trim();
    return text || null;
  }, {timeoutMs: 15000});
  const token = new URL(browserUrl).hash.replace(/^#lm_bootstrap=/, '');
  const response = await fetch(new URL('/api/auth/session', baseUrl), {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({token: decodeURIComponent(token)}),
    signal: AbortSignal.timeout(5000)
  });
  if (response.status !== 200) throw new Error(`auth exchange failed: HTTP ${response.status}`);
  const setCookie = response.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0];
  if (!cookie.startsWith('lm_session=')) throw new Error('auth exchange returned no session cookie');
  return cookie;
}

function launch({port, tag, dir = dataDir}) {
  childCounter += 1;
  const bootstrapFile = join(root, `bootstrap-${tag}-${childCounter}.url`);
  const stdoutFile = join(root, `stdout-${tag}-${childCounter}.log`);
  const stderrFile = join(root, `stderr-${tag}-${childCounter}.log`);
  const outFd = openSync(stdoutFile, 'w');
  const errFd = openSync(stderrFile, 'w');
  const child = spawn(exe, [
    '--no-open', '--no-wait', '--data-dir', dir, '--port', String(port), '--lang', 'en'
  ], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      LOCALAPPDATA: localAppData,
      TEMP: root,
      TMP: root,
      LIVE_MEMORY_LOCATION_DIR: locationDir,
      LIVE_MEMORY_BACKUP_DIR: backupDir,
      LIVE_MEMORY_TEST_BOOTSTRAP_FILE: bootstrapFile
    },
    stdio: ['ignore', outFd, errFd],
    windowsHide: true
  });
  let exitInfo = null;
  child.on('exit', (code, signal) => { exitInfo = {code, signal}; });
  return {child, bootstrapFile, stdoutFile, stderrFile, dataDir: dir, exitInfo: () => exitInfo};
}

async function waitForApp(app) {
  const info = await waitFor(async () => {
    const runtime = runtimeInfo(app.dataDir);
    if (!runtime?.url) return null;
    const health = await httpJson(new URL('/api/health', runtime.url).href, {cookie: null});
    if (health.status !== 200 || health.json?.name !== 'LiveMemory') return null;
    return {runtime, health};
  });
  authCookie = await authenticate(info.runtime.url, app.bootstrapFile);
  return info.runtime.url;
}

async function stop(app) {
  if (!app || app.exitInfo()) return;
  try { app.child.kill('SIGKILL'); } catch { /* taskkill below */ }
  const exited = await Promise.race([
    new Promise((done) => {
      if (app.exitInfo()) return done(true);
      app.child.once('exit', () => done(true));
    }),
    sleep(4000).then(() => false)
  ]);
  if (!exited) {
    spawnSync('taskkill', ['/PID', String(app.child.pid), '/T', '/F'], {stdio: 'ignore'});
    await Promise.race([
      new Promise((done) => {
        if (app.exitInfo()) return done(true);
        app.child.once('exit', () => done(true));
      }),
      sleep(4000)
    ]);
  }
}

function baseUrl(url) {
  return new URL('/api/ai/providers', url).href;
}

function configFile(dir = dataDir) {
  return join(dir, 'config', 'ai-providers.json');
}

function secretFile(dir = dataDir) {
  return join(dir, 'secrets', 'ai-keys.json');
}

function payload(overrides = {}) {
  return {
    name: 'DeepSeek',
    providerId: 'deepseek',
    regionId: 'global',
    baseUrl: 'https://api.deepseek.com',
    modelId: 'deepseek-chat',
    pricing: null,
    concurrency: 3,
    timeoutMs: 180000,
    batchInputTokens: null,
    allowLocalNetwork: false,
    ...overrides
  };
}

async function getProviders(url) {
  const response = await httpJson(new URL('/api/ai/providers', url).href);
  for (const config of response.json?.configs ?? []) {
    if (typeof config.credentialReference === 'string') vaultReferences.add(config.credentialReference);
  }
  return response;
}

async function createConfig(url, body) {
  const response = await httpJson(new URL('/api/ai/providers/configs', url).href, {method: 'POST', body});
  trackCredentialReference(response);
  return response;
}

async function patchConfig(url, id, body) {
  const response = await httpJson(new URL(`/api/ai/providers/configs/${encodeURIComponent(id)}`, url).href, {
    method: 'PATCH',
    body
  });
  trackCredentialReference(response);
  return response;
}

const shippedManifest = manifestLevel(readFileSync(distExe));
record('shipped EXE manifest is requireAdministrator', shippedManifest === 'requireAdministrator', [
  `manifest: ${shippedManifest}`,
  `functional copy: ${exe}`
]);

let app = null;
let activeUrl = null;

try {
  // 1. Fresh install.
  app = launch({port: 49200, tag: 'fresh'});
  activeUrl = await waitForApp(app);
  {
    const list = await getProviders(activeUrl);
    const ids = list.json?.providers?.map((provider) => provider.id).sort();
    const expected = ['anthropic', 'custom', 'dashscope', 'deepseek', 'gemini', 'minimax',
      'mistral', 'opencode', 'openai', 'openrouter', 'plamo', 'sakana', 'xai'].sort();
    record('fresh install lists all 13 providers and no configuration', list.status === 200
      && Array.isArray(list.json?.configs) && list.json.configs.length === 0
      && JSON.stringify(ids) === JSON.stringify(expected), [`HTTP ${list.status}`]);
  }

  // 2. Save a valid config; no network is involved.
  let deepseekId = null;
  let deepseekReference = null;
  {
    const created = await createConfig(activeUrl, payload({apiKey: 'sk-exe-valid'}));
    deepseekId = created.json?.config?.id ?? null;
    deepseekReference = created.json?.config?.credentialReference ?? null;
    record('valid DeepSeek configuration saves', created.status === 201 && Boolean(deepseekId),
      [`HTTP ${created.status}`, JSON.stringify(created.json?.error ?? null)]);
    if (created.status === 201) {
      const raw = readFileSync(configFile(), 'utf8');
      record('config JSON never contains the API key', !raw.includes('sk-exe-valid') && raw.includes('credentialReference'));
      record('fresh save does not create secrets/ai-keys.json', existsSync(secretFile()) === false,
        [secretFile()]);
      const stored = vaultRead(deepseekReference);
      record('API key is readable from Windows Credential Manager', stored === 'sk-exe-valid',
        [String(stored === 'sk-exe-valid')]);
    }
  }

  // 3. Key pasted with a trailing newline.
  {
    const created = await createConfig(activeUrl, payload({
      name: 'DeepSeek newline',
      apiKey: '  sk-exe-newline\n'
    }));
    record('key with trailing newline saves', created.status === 201 && created.json?.config?.hasCredential === true,
      [`HTTP ${created.status}`, JSON.stringify(created.json?.error ?? null)]);
    record('the trimmed newline key is stored in the vault',
      vaultRead(created.json?.config?.credentialReference) === 'sk-exe-newline');
  }

  // 4. Restart and edit without re-entering the key.
  await stop(app);
  app = launch({port: 49201, tag: 'restart'});
  activeUrl = await waitForApp(app);
  {
    const list = await getProviders(activeUrl);
    const listed = list.json?.configs?.find((config) => config.id === deepseekId);
    record('configuration and key survive an EXE restart', Boolean(listed) && listed.hasCredential === true,
      [`HTTP ${list.status}`]);
    const edited = await patchConfig(activeUrl, deepseekId, payload({modelId: 'deepseek-reasoner'}));
    record('saved config edits without re-entering the key', edited.status === 200
      && edited.json?.config?.hasCredential === true, [`HTTP ${edited.status}`]);
  }

  // 5. Legacy trailing-slash Base URL, after a real restart.
  await stop(app);
  {
    const raw = JSON.parse(readFileSync(configFile(), 'utf8'));
    const entry = raw.configs.find((config) => config.id === deepseekId);
    entry.baseUrl = 'https://api.deepseek.com/';
    entry.contextLength = null;
    writeFileSync(configFile(), JSON.stringify(raw, null, 2));
  }
  app = launch({port: 49202, tag: 'legacy'});
  activeUrl = await waitForApp(app);
  {
    const edited = await patchConfig(activeUrl, deepseekId, payload({modelId: 'deepseek-chat'}));
    record('legacy trailing-slash Base URL saves from the form without a new key', edited.status === 200
      && edited.json?.config?.baseUrl === 'https://api.deepseek.com'
      && edited.json?.config?.hasCredential === true
      && edited.json?.config?.contextLength === null, [`HTTP ${edited.status}`]);
  }

  // 6. OpenCode -> DeepSeek with a new key.
  {
    const oc = await createConfig(activeUrl, {
      name: 'OpenCode',
      providerId: 'opencode',
      regionId: 'payg',
      baseUrl: 'https://opencode.ai/inference/openai/v1',
      modelId: 'kimi-k3',
      apiKey: 'oc_sk_exe'
    });
    const switched = await patchConfig(activeUrl, oc.json?.config?.id, payload({apiKey: 'sk-exe-switched'}));
    record('OpenCode switches to DeepSeek with a new key', oc.status === 201 && switched.status === 200
      && switched.json?.config?.providerId === 'deepseek' && switched.json?.config?.hasCredential === true,
    [`HTTP ${oc.status} -> ${switched.status}`]);
  }

  // 7. DeepSeek -> custom.
  {
    const custom = await patchConfig(activeUrl, deepseekId, {
      name: 'Custom',
      providerId: 'custom',
      regionId: 'custom',
      baseUrl: 'https://example.com/v1',
      modelId: 'custom-chat',
      apiKey: 'custom-exe-key',
      pricing: null,
      concurrency: 3,
      timeoutMs: 180000,
      batchInputTokens: null,
      allowLocalNetwork: false
    });
    record('DeepSeek switches to a custom endpoint with a new key', custom.status === 200
      && custom.json?.config?.providerId === 'custom' && custom.json?.config?.hasCredential === true,
    [`HTTP ${custom.status}`]);
    if (custom.json?.config?.credentialReference) {
      deepseekReference = custom.json.config.credentialReference;
    }
  }

  // 8. A corrupt legacy encrypted store must not block the new backend. Editing
  //    an existing config without a new key still reads the key from the vault;
  //    saving a new provider still works; the old bytes stay untouched.
  {
    const broken = '{"version":1,"payload":"broken","iv":"AA==","tag":"AA=="}\n';
    await stop(app);
    writeFileSync(secretFile(), broken);
    app = launch({port: 49205, tag: 'corrupt-credentials'});
    activeUrl = await waitForApp(app);
    const list = await getProviders(activeUrl);
    record('a corrupt legacy store is reported without becoming the active backend',
      list.json?.loadState?.legacyCredential?.readable === false,
      [JSON.stringify(list.json?.loadState?.legacyCredential ?? null)]);
    const edited = await patchConfig(activeUrl, deepseekId, {
      name: 'Custom',
      providerId: 'custom',
      regionId: 'custom',
      baseUrl: 'https://example.com/v1',
      modelId: 'custom-chat-retry',
      pricing: null,
      concurrency: 3,
      timeoutMs: 180000,
      batchInputTokens: null,
      allowLocalNetwork: false
    });
    record('corrupt legacy store does not block an edit that keeps the vault key', edited.status === 200
      && edited.json?.config?.hasCredential === true && vaultRead(deepseekReference) === 'custom-exe-key',
    [`HTTP ${edited.status}`, JSON.stringify(edited.json?.error ?? null)]);
    record('corrupt legacy credential file is preserved', readFileSync(secretFile(), 'utf8') === broken);

    const created = await createConfig(activeUrl, payload({
      name: 'After corrupt legacy',
      providerId: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      modelId: 'gpt-4o-mini',
      apiKey: 'sk-after-corrupt-exe'
    }));
    record('a new key still saves after legacy corruption', created.status === 201
      && created.json?.config?.hasCredential === true
      && vaultRead(created.json?.config?.credentialReference) === 'sk-after-corrupt-exe',
    [`HTTP ${created.status}`, JSON.stringify(created.json?.error ?? null)]);
    record('the corrupt legacy file is still byte-identical', readFileSync(secretFile(), 'utf8') === broken);
  }

  // 9. Removing a provider removes its credential from the vault.
  {
    const removed = await httpJson(new URL(`/api/ai/providers/configs/${encodeURIComponent(deepseekId)}`, activeUrl).href, {
      method: 'DELETE'
    });
    record('deleting a provider removes its vault credential', removed.status === 200
      && vaultRead(deepseekReference) === null,
    [`HTTP ${removed.status}`]);
  }

  await stop(app);
  app = null;

  // 10. A corrupt provider config is preserved and reported.
  {
    const broken = '{"version":1,"configs":[';
    writeFileSync(configFile(), broken);
    app = launch({port: 49203, tag: 'corrupt'});
    activeUrl = await waitForApp(app);
    const list = await getProviders(activeUrl);
    const state = list.json?.loadState;
    const backup = state?.backupFile;
    record('corrupt provider config is reported and preserved', list.status === 200
      && state?.error === 'AI_PROVIDER_CONFIG_UNREADABLE'
      && typeof backup === 'string' && existsSync(backup) && readFileSync(backup, 'utf8') === broken,
    [`HTTP ${list.status}`, JSON.stringify(state ?? null)]);
  }

  await stop(app);
  app = null;

  // 11. Legacy AES credentials in a fresh data dir are migrated on first launch.
  {
    const migrationDir = join(root, 'migration-data');
    mkdirSync(migrationDir, {recursive: true});
    const seed = new ProviderConfigStore({
      configFile: configFile(migrationDir),
      secretsDir: join(migrationDir, 'secrets')
    });
    seed.load();
    const legacyConfig = seed.create({
      providerId: 'deepseek',
      regionId: 'global',
      modelId: 'deepseek-chat',
      apiKey: 'sk-legacy-migration'
    });
    vaultReferences.add(legacyConfig.credentialReference);
    const before = readFileSync(secretFile(migrationDir), 'utf8');

    app = launch({port: 49204, tag: 'migration', dir: migrationDir});
    activeUrl = await waitForApp(app);
    const list = await getProviders(activeUrl);
    const listed = list.json?.configs?.find((config) => config.id === legacyConfig.id);
    record('legacy key migrates on first launch and is readable from the vault', listed?.hasCredential === true
      && vaultRead(legacyConfig.credentialReference) === 'sk-legacy-migration',
    [`HTTP ${list.status}`, JSON.stringify(list.json?.loadState?.legacyCredential ?? null)]);
    record('legacy ciphertext is unchanged after migration', readFileSync(secretFile(migrationDir), 'utf8') === before);
    record('migration marker is written', existsSync(join(migrationDir, 'secrets', 'ai-keys.migration.json')));
  }

  // An isolated synthetic model catalog exercises the actual packaged route.
  await stop(app);
  app = null;
  const requests = [];
  const mock = createServer((req, res) => {
    requests.push({method: req.method, url: req.url, authorized: req.headers.authorization === 'Bearer synthetic-model-catalog'});
    res.writeHead(req.method === 'GET' && req.url === '/v1/models' ? 200 : 404,
      {'content-type': 'application/json'});
    res.end(JSON.stringify({data: [
      {id: 'synthetic-chat', name: 'Synthetic Chat', context_length: 65536, max_output_tokens: 8192,
        input_modalities: ['text'], output_modalities: ['text'], supported_parameters: ['structured_outputs']},
      {id: 'synthetic-embedding', output_modalities: ['embedding']}
    ]}));
  });
  await new Promise((resolve, reject) => mock.once('error', reject).listen(0, '127.0.0.1', resolve));
  try {
    const dir = join(root, 'discovery-data');
    mkdirSync(dir, {recursive: true});
    app = launch({port: 49206, tag: 'model-discovery', dir});
    activeUrl = await waitForApp(app);
    const baseUrl = `http://127.0.0.1:${mock.address().port}/v1`;
    const draft = payload({providerId: 'custom', regionId: 'custom', baseUrl,
      allowLocalNetwork: true, apiKey: 'synthetic-model-catalog'});
    const catalogUrl = new URL('/api/ai/providers/models', activeUrl).href;
    const discovery = (body) => httpJson(catalogUrl, {method: 'POST', body});
    const unauthenticated = await httpJson(catalogUrl, {method: 'POST', body: draft, cookie: null});
    record('model discovery requires a local session', unauthenticated.status === 401);
    const first = await discovery(draft);
    record('draft model discovery retrieves a recommendation and keeps the full list',
      first.status === 200 && first.json?.recommendations?.balanced === 'synthetic-chat'
      && first.json?.models?.some((model) => model.id === 'synthetic-embedding' && model.text === false));
    const chosen = first.json?.models?.find((model) => model.id === 'synthetic-chat');
    const create = await createConfig(activeUrl, {...draft, modelId: chosen?.id,
      contextLength: chosen?.contextLength, catalogOutputLimit: chosen?.maxOutputTokens});
    const config = create.json?.config;
    record('discovered model and its limits are saved', create.status === 201
      && config?.modelId === 'synthetic-chat' && config.contextLength === 65536 && config.catalogOutputLimit === 8192);
    const saved = await discovery({configId: config?.id});
    const callCount = requests.length;
    const cached = await discovery({configId: config?.id});
    record('saved config uses its vault credential and caches successful metadata',
      saved.json?.state === 'ready' && cached.json?.cached === true && requests.length === callCount
      && requests.every((request) => request.method === 'GET' && request.url === '/v1/models' && request.authorized));
    const copy = await createConfig(activeUrl, {...draft, apiKey: undefined, copyModelConfigId: config?.id,
      modelId: 'synthetic-chat-new'});
    const list = await getProviders(activeUrl);
    record('switching models can save a new config while retaining the old task config',
      copy.status === 201 && copy.json?.config?.id !== config?.id
      && list.json?.configs?.find((item) => item.id === config?.id)?.modelId === 'synthetic-chat');
  } finally {
    await new Promise((resolve) => mock.close(resolve));
  }
} catch (error) {
  record('EXE acceptance completed without an unhandled error', false, [error?.stack ?? String(error)]);
} finally {
  await stop(app);
  if (vaultReferences.size > 0) {
    const cleanup = new WindowsCredentialStore({tempDir: join(root, 'vault-cleanup')});
    let cleanupFailures = 0;
    for (const reference of vaultReferences) {
      try { cleanup.remove(reference); } catch { cleanupFailures += 1; }
    }
    record('test-only vault credentials are removed', cleanupFailures === 0, [
      `references: ${vaultReferences.size}, failures: ${cleanupFailures}`
    ]);
  }
}

const failed = results.filter((result) => !result.passed);
process.stdout.write(`\n${results.length - failed.length}/${results.length} passed\n`);
if (failed.length > 0) {
  process.stdout.write('FAILURES:\n');
  for (const result of failed) process.stdout.write(`  ${result.name}\n`);
  process.exitCode = 1;
}
