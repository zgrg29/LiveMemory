import {api} from './api.js';
import {establishSession} from './auth.js';
import {loadDictionary, createTranslator} from './i18n.js';
import {renderLanguageControl} from './language-control.js';
import {
  AI_OUTPUT_LOCALES,
  AVAILABLE_LOCALES,
  DEFAULT_LOCALE,
  localeDescriptors,
  resolveLocaleTag
} from '../../shared/locales.mjs';
import {applyTheme} from './theme.js';
import {
  clear,
  createToaster,
  describeError,
  el,
  formatDateTime,
  emptyState
} from './ui.js';
import {livePage} from './pages/live.js';
import {historyPage} from './pages/history.js';
import {viewersPage} from './pages/viewers.js';
import {aiPage} from './pages/ai.js';
import {helpPage} from './pages/help.js';
import {settingsPage} from './pages/settings.js';

/**
 * Application shell: bootstrap, routing, language/theme switching and the live
 * event stream. Pages are plain modules that render into #view and return an
 * optional cleanup function.
 */

const state = {
  bootstrap: null,
  settings: null,
  effective: null,
  systemLocale: 'en',
  dict: null,
  locale: 'en',
  // AI output language (L2) is independent of the interface language (L1):
  // `aiOutputPreference` is the persisted choice (`follow-ui` or a code) and
  // `aiOutputLocale` is the concrete language a new task would use right now.
  aiOutputPreference: 'follow-ui',
  aiOutputLocale: DEFAULT_LOCALE,
  status: null,
  version: null,
  locales: [],
  pageCleanup: null,
  localePending: false
};

let t = createTranslator({});
let eventStream = null;
let shellReady = false;
let recoveryTimer = null;
let recoveryRunning = false;
let recoveryCode = null;

const bus = new EventTarget();
function emit(name, detail) {
  bus.dispatchEvent(new CustomEvent(name, {detail}));
}
function on(name, handler) {
  const wrapped = (event) => handler(event.detail);
  bus.addEventListener(name, wrapped);
  return () => bus.removeEventListener(name, wrapped);
}

const view = document.getElementById('view');
const pageTitleEl = document.getElementById('page-title');

/**
 * The compact top bar repeats the page name above the content. In German or
 * French that label is wider than the narrow-screen top bar can give it, so the
 * element keeps an ellipsis but always carries the full text as its title (and
 * the same string is rendered in full by the page header below).
 */
function setPageTitle(text) {
  pageTitleEl.textContent = text;
  pageTitleEl.title = text;
}
const connectionPill = document.getElementById('connection-pill');
const connectionText = document.getElementById('connection-text');
const toaster = createToaster(document.getElementById('toasts'));

const ctx = {
  api,
  el,
  get state() {
    return state;
  },
  t: (key, params) => t(key, params),
  get locale() {
    return state.locale;
  },
  get aiOutputLocale() {
    return state.aiOutputLocale;
  },
  get aiOutputPreference() {
    return state.aiOutputPreference;
  },
  emit,
  on,
  toast: (message, options) => toaster(message, options),
  navigate,
  refreshStatus,
  setLocale,
  setAiOutputLocale,
  setTheme,
  describeError: (error) => describeError(error, t)
};

const ROUTES = [
  {pattern: /^\/?$/, page: livePage, nav: 'live'},
  {pattern: /^\/live$/, page: livePage, nav: 'live'},
  {pattern: /^\/history$/, page: historyPage, nav: 'history'},
  {pattern: /^\/history\/([^/]+)$/, page: historyPage, nav: 'history', params: ['id']},
  {pattern: /^\/viewers$/, page: viewersPage, nav: 'viewers'},
  {pattern: /^\/viewers\/([^/]+)$/, page: viewersPage, nav: 'viewers', params: ['id']},
  // The standalone memory workspace was removed in v0.11.0. Long-term memory is
  // updated by the normal AI analysis import; old bookmarks land on AI analysis.
  {pattern: /^\/memory$/, page: aiPage, nav: 'ai'},
  {pattern: /^\/ai$/, page: aiPage, nav: 'ai'},
  {pattern: /^\/help$/, page: helpPage, nav: 'help'},
  {pattern: /^\/settings$/, page: settingsPage, nav: 'settings'}
];

function parseLocation() {
  const raw = window.location.hash.replace(/^#/, '') || '/live';
  const [pathPart, queryPart] = raw.split('?');
  const path = pathPart || '/live';
  const query = new URLSearchParams(queryPart ?? '');
  for (const route of ROUTES) {
    const match = route.pattern.exec(path);
    if (!match) continue;
    const params = {};
    (route.params ?? []).forEach((name, index) => {
      params[name] = decodeURIComponent(match[index + 1]);
    });
    return {route, params, query, path};
  }
  return {route: null, params: {}, query, path};
}

function navigate(path) {
  const next = path.startsWith('#') ? path : `#${path}`;
  if (window.location.hash === next) {
    renderRoute();
    return;
  }
  window.location.hash = next;
}

function setActiveNav(navKey) {
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === navKey) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

let routeRevision = 0;
async function renderRoute() {
  const revision = ++routeRevision;
  if (state.pageCleanup) {
    try {
      state.pageCleanup();
    } catch {
      /* page cleanup must not block navigation */
    }
    state.pageCleanup = null;
  }
  const {route, params, query} = parseLocation();
  clear(view);
  if (!route) {
    setActiveNav(null);
    setPageTitle('LiveMemory');
    view.append(emptyState({
      title: t('errors.notFound'),
      body: t('errors.generic'),
      glyph: '?',
      action: el('button', {className: 'button button--primary', type: 'button', text: t('common.back'), onClick: () => navigate('/live')})
    }));
    return;
  }
  setActiveNav(route.nav);
  setPageTitle(t(route.page.titleKey));
  document.title = `LiveMemory · ${t(route.page.titleKey)}`;
  try {
    const result = await route.page.render(view, ctx, params, query);
    const cleanup = typeof result === 'function' ? result : (result?.destroy ?? null);
    if (revision !== routeRevision) cleanup?.();
    else state.pageCleanup = cleanup;
  } catch (error) {
    if (revision !== routeRevision) return;
    console.error('[LiveMemory] page render failed', error);
    try {
      window.__lmLastError = String(error?.stack ?? error);
    } catch {
      /* ignore */
    }
    clear(view);
    view.append(emptyState({
      title: t('common.error'),
      body: describeError(error, t),
      glyph: '!',
      action: el('button', {
        className: 'button button--primary',
        type: 'button',
        text: t('common.retry'),
        onClick: () => renderRoute()
      })
    }));
  }
}

function updateConnectionPill() {
  const platform = state.status?.platform;
  const active = platform?.activeSession ?? null;
  const count = Number(platform?.activeCount ?? (active ? 1 : 0));
  const connected = platform?.connection === 'connected' || Boolean(active);
  connectionPill.dataset.state = connected ? 'connected' : 'idle';
  connectionText.textContent = count > 1
    ? t('status.recordingCount', {n: count})
    : (connected ? t('status.connected') : t('status.idle'));
}

async function refreshStatus() {
  const status = await api.get('/api/status', {signal: AbortSignal.timeout(8000)});
  state.status = status;
  updateConnectionPill();
  emit('status', status);
  return status;
}

function connectEvents() {
  if (eventStream || recoveryCode) return;
  let source;
  try {
    source = new EventSource('/api/events/stream');
  } catch {
    return;
  }
  eventStream = source;
  source.addEventListener('open', () => refreshStatus().catch(() => scheduleRecovery(1000)));
  source.addEventListener('event', (event) => {
    try {
      const payload = JSON.parse(event.data);
      emit('event', payload);
    } catch {
      /* ignore malformed frame */
    }
  });
  source.addEventListener('status', (event) => {
    try {
      const platform = JSON.parse(event.data);
      state.status = {...(state.status ?? {}), platform};
      updateConnectionPill();
      emit('status', state.status);
    } catch {
      /* ignore malformed frame */
    }
  });
  source.addEventListener('error', () => {
    connectionPill.dataset.state = 'idle';
    connectionText.textContent = t('status.connecting');
    if (source.readyState === EventSource.CLOSED) {
      eventStream = null;
      scheduleRecovery(1000);
    }
  });
}

function applyStaticTranslations() {
  for (const node of document.querySelectorAll('[data-i18n]')) {
    const key = node.dataset.i18n;
    const value = t(key);
    if (value && value !== key) node.textContent = value;
  }
  const menuButton = document.getElementById('menu-button');
  if (menuButton) menuButton.setAttribute('aria-label', t('a11y.openNavigation'));
  const themeToggle = document.getElementById('theme-toggle');
  if (themeToggle) themeToggle.setAttribute('aria-label', t('a11y.themeToggle'));
}

function renderShellMeta() {
  const versionEl = document.getElementById('app-version');
  if (versionEl && state.version) {
    versionEl.textContent = `v${state.version}`;
    versionEl.hidden = false;
    const separator = document.getElementById('app-version-separator');
    if (separator) separator.hidden = false;
  }
  const navLinks = document.querySelectorAll('[data-nav]');
  for (const link of navLinks) {
    const key = `nav.${link.dataset.nav}`;
    const value = t(key);
    if (value && value !== key) {
      const iconNode = link.querySelector('.nav-icon');
      link.textContent = '';
      if (iconNode) link.append(iconNode);
      link.append(document.createTextNode(value));
    }
  }
  updateConnectionPill();
}

/**
 * Header language control.
 *
 * Every option comes from the locale list returned by `/api/bootstrap`, which
 * is generated from `src/shared/locales.mjs`. Native names are always rendered
 * in their own language so the control stays usable when the current interface
 * language is not readable. Narrow layouts collapse to one native <select>;
 * large language sets use that same select at every width.
 */
function syncLanguageControls() {
  const preference = state.settings?.locale ?? 'system';
  renderLanguageControl({
    root: document.querySelector('.language-control'),
    segmented: document.getElementById('language-segmented'),
    systemButton: document.getElementById('language-system'),
    select: document.getElementById('language-select'),
    locales: state.locales,
    preference,
    systemLabel: t('settings.language.system'),
    systemAriaLabel: t('a11y.languageSystem'),
    ariaLabel: t('a11y.languageSelect'),
    onChange: chooseLocale
  });
  for (const node of document.querySelectorAll('#language-segmented button, #language-system, #language-select')) {
    node.disabled = false;
  }
}

/** Serialize header/settings language changes so a rapid double click cannot race. */
async function chooseLocale(value) {
  if (state.localePending) return;
  if ((state.settings?.locale ?? 'system') === value) return;
  state.localePending = true;
  for (const node of document.querySelectorAll('#language-segmented button, #language-system, #language-select')) {
    node.disabled = true;
  }
  try {
    await setLocale(value);
  } catch (error) {
    toaster(describeError(error, t), {tone: 'error'});
  } finally {
    state.localePending = false;
    syncLanguageControls();
  }
}

async function applyLocale(locale) {
  state.locale = locale;
  state.dict = await loadDictionary(locale);
  t = createTranslator(state.dict);
  document.documentElement.lang = locale;
  applyStaticTranslations();
  renderShellMeta();
  syncLanguageControls();
}

async function setLocale(preference) {
  const payload = await api.patch('/api/settings', {locale: preference});
  state.settings = payload.settings;
  state.effective = payload.effective;
  // Changing the interface language may move the *default for new AI tasks*
  // when the preference is `follow-ui`. Existing tasks and reports are not
  // touched: their language lives on the job row.
  state.aiOutputPreference = payload.settings?.aiOutputLocale ?? state.aiOutputPreference;
  state.aiOutputLocale = payload.effective?.aiOutputLocale ?? state.aiOutputLocale;
  await applyLocale(payload.effective.locale);
  syncLanguageControls();
  toaster(t('toast.language'));
  emit('localechange', {locale: state.locale, preference});
  await renderRoute();
  syncLanguageControls();
}

/**
 * Persist the AI output language preference (L2). It never changes the interface
 * language and never rewrites an existing task or report.
 */
async function setAiOutputLocale(preference) {
  const payload = await api.patch('/api/settings', {aiOutputLocale: preference});
  state.settings = payload.settings;
  state.effective = payload.effective;
  state.aiOutputPreference = payload.settings?.aiOutputLocale ?? preference;
  state.aiOutputLocale = payload.effective?.aiOutputLocale ?? state.aiOutputLocale;
  emit('aioutputlocalechange', {
    preference: state.aiOutputPreference,
    locale: state.aiOutputLocale
  });
  toaster(t('toast.aiOutputLanguage'));
  await renderRoute();
}

async function setTheme(preference) {
  const payload = await api.patch('/api/settings', {theme: preference});
  state.settings = payload.settings;
  state.effective = payload.effective;
  applyTheme(preference);
  emit('themechange', {preference});
  toaster(t('toast.theme'));
}

function wireShell() {
  const menuButton = document.getElementById('menu-button');
  const scrim = document.getElementById('sidebar-scrim');
  const closeNav = () => {
    document.body.dataset.navOpen = 'false';
    menuButton?.setAttribute('aria-expanded', 'false');
    if (scrim) scrim.hidden = true;
  };
  menuButton?.addEventListener('click', () => {
    const open = document.body.dataset.navOpen !== 'true';
    document.body.dataset.navOpen = open ? 'true' : 'false';
    menuButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (scrim) scrim.hidden = !open;
  });
  scrim?.addEventListener('click', closeNav);
  document.getElementById('nav')?.addEventListener('click', (event) => {
    if (event.target.closest('a')) closeNav();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeNav();
  });
  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.addEventListener('focus', () => {});
  });
  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    const resolved = document.documentElement.getAttribute('data-theme');
    setTheme(resolved === 'dark' ? 'light' : 'dark').catch((error) => toaster(describeError(error, t), {tone: 'error'}));
  });
  window.addEventListener('hashchange', () => {
    if (!recoveryCode) renderRoute();
  });
}

/** Best-effort locale for the unauthenticated error page (no server data). */
function initialLocale() {
  const language = String(navigator.language ?? navigator.languages?.[0] ?? '');
  return resolveLocaleTag(language) ?? DEFAULT_LOCALE;
}

/**
 * Render a localized "open from LiveMemory" page. This runs before any API
 * data is available, so it uses the browser language and only static strings.
 */
async function renderRecovery(code) {
  const wasRecovering = recoveryCode === code;
  recoveryCode = code;
  if (wasRecovering && state.dict) return;
  state.pageCleanup?.();
  state.pageCleanup = null;
  eventStream?.close();
  eventStream = null;
  if (!state.dict) {
    const locale = initialLocale();
    state.locale = locale;
    state.dict = await loadDictionary(locale).catch(() => null)
      ?? await loadDictionary('en').catch(() => null);
    if (!state.dict) return;
    t = createTranslator(state.dict);
    document.documentElement.lang = locale;
  }
  const authRequired = code === 'AUTH_REQUIRED' || code === 'AUTH_INVALID';
  const title = t(authRequired ? 'auth.title' : 'auth.connectionTitle');
  const messageKey = {
    AUTH_INVALID: 'auth.invalid',
    AUTH_REQUIRED: 'auth.body',
    SECURITY_REJECTED: 'auth.security',
    UNAVAILABLE: 'auth.unavailable',
    NETWORK: 'errors.network'
  }[code] ?? 'errors.generic';
  setPageTitle(title);
  connectionPill.dataset.state = 'idle';
  connectionText.textContent = t(authRequired ? 'status.idle' : 'status.connecting');
  clear(view);
  view.append(el('div', {className: 'card card--padded'},
    el('h1', {className: 'page-title', text: title}),
    el('p', {className: 'page-subtitle', text: t(messageKey)}),
    authRequired ? null : el('button', {
      className: 'button button--primary', type: 'button',
      text: t('auth.reload'), onClick: () => resumeConsole()
    })));
}

function scheduleRecovery(delay = 5000) {
  if (recoveryTimer !== null) return;
  recoveryTimer = window.setTimeout(() => {
    recoveryTimer = null;
    resumeConsole();
  }, delay);
}

async function resumeConsole() {
  if (recoveryRunning) return;
  recoveryRunning = true;
  window.clearTimeout(recoveryTimer);
  recoveryTimer = null;
  try {
    await boot();
  } finally {
    recoveryRunning = false;
  }
}

async function boot() {
  const auth = await establishSession();
  if (!auth.ok) {
    const code = recoveryCode === 'AUTH_INVALID' && auth.code === 'AUTH_REQUIRED'
      ? 'AUTH_INVALID' : auth.code;
    await renderRecovery(code);
    if (code !== 'SECURITY_REJECTED') scheduleRecovery();
    return;
  }
  try {
    if (shellReady) {
      await refreshStatus();
      const needsRender = recoveryCode !== null;
      recoveryCode = null;
      connectEvents();
      if (needsRender) await renderRoute();
      return;
    }
    const bootstrap = await api.get('/api/bootstrap', {signal: AbortSignal.timeout(8000)});
    state.bootstrap = bootstrap;
    state.settings = bootstrap.settings;
    state.status = bootstrap.status;
    state.systemLocale = bootstrap.effective.systemLocale;
    state.version = bootstrap.app.version;
    state.locales = Array.isArray(bootstrap.locales?.available) && bootstrap.locales.available.length > 0
      ? bootstrap.locales.available
      : localeDescriptors(AVAILABLE_LOCALES);
    // AI output/translation languages are the `aiOutput` subset of the same
    // registry: ten interface languages must not imply ten analysis languages.
    state.aiLocales = Array.isArray(bootstrap.locales?.aiOutput) && bootstrap.locales.aiOutput.length > 0
      ? bootstrap.locales.aiOutput
      : localeDescriptors(AI_OUTPUT_LOCALES);
    state.aiOutputPreference = bootstrap.settings?.aiOutputLocale === 'follow-ui' ||
      typeof bootstrap.settings?.aiOutputLocale !== 'string'
      ? 'follow-ui'
      : bootstrap.settings.aiOutputLocale;
    state.aiOutputLocale = typeof bootstrap.effective?.aiOutputLocale === 'string'
      ? bootstrap.effective.aiOutputLocale
      : DEFAULT_LOCALE;
    applyTheme(bootstrap.settings.theme);
    await applyLocale(bootstrap.effective.locale);
    recoveryCode = null;
    wireShell();
    shellReady = true;
    connectEvents();
    await renderRoute();
    window.setInterval(() => {
      if (recoveryCode) return;
      refreshStatus().catch(() => scheduleRecovery(1000));
    }, 15000);
  } catch (error) {
    const code = error.code === 'AUTH_REQUIRED' ? 'AUTH_REQUIRED'
      : error.status === 403 ? 'SECURITY_REJECTED'
        : error.code === 'NETWORK' ? 'NETWORK' : 'UNAVAILABLE';
    await renderRecovery(code);
    if (code !== 'SECURITY_REJECTED') scheduleRecovery();
  }
}

window.addEventListener('lm:auth-required', () => scheduleRecovery(0));
window.addEventListener('online', resumeConsole);
window.addEventListener('pageshow', event => {
  if (event.persisted) resumeConsole();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) resumeConsole();
});
resumeConsole();
