import {randomBytes, timingSafeEqual} from 'node:crypto';

/** Bootstrap links expire. Browser sessions are scoped to the running instance. */
export const AUTH_COOKIE = 'lm_session';
export const PERSISTENT_AUTH_COOKIE = 'lm_remember';
export const DEFAULT_BOOTSTRAP_TTL_MS = 5 * 60 * 1000;
export const COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const MAX_PENDING_LINKS = 64;

const PUBLIC_API_PATHS = new Set(['/api/health', '/api/auth/session', '/api/auth/status']);

export function isPublicApiPath(pathname) {
  return PUBLIC_API_PATHS.has(String(pathname ?? ''));
}

export function parseCookies(header) {
  const cookies = Object.create(null);
  for (const part of String(header ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    if (name) cookies[name] = part.slice(separator + 1).trim();
  }
  return cookies;
}

function tokenEquals(left, right) {
  if (typeof left !== 'string' || !right) return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createAuthService({
  enabled = true,
  now = Date.now,
  bootstrapTtlMs = DEFAULT_BOOTSTRAP_TTL_MS,
  randomBytesImpl = randomBytes,
  logger
} = {}) {
  const newToken = () => randomBytesImpl(32).toString('base64url');
  const bootstrapLinks = new Map();
  const newSession = () => ({active: newToken(), persistent: newToken()});
  let session = enabled ? newSession() : null;
  let exchanged = false;
  const lastRejection = new Map();

  function cookies() {
    const attributes = 'Path=/; HttpOnly; SameSite=Strict';
    return [
      `${AUTH_COOKIE}=${session.active}; ${attributes}`,
      `${PERSISTENT_AUTH_COOKIE}=${session.persistent}; ${attributes}; Max-Age=${COOKIE_MAX_AGE_SECONDS}`
    ];
  }

  return {
    enabled: Boolean(enabled),
    cookieName: AUTH_COOKIE,

    recordRejection(reason) {
      const time = now();
      if (time - (lastRejection.get(reason) ?? -Infinity) < 60_000) return;
      lastRejection.set(reason, time);
      logger?.info({event: 'auth.rejected', reason});
    },

    browserUrl(baseUrl) {
      if (!enabled) return baseUrl;
      const time = now();
      for (const [token, expires] of bootstrapLinks) {
        if (time > expires) bootstrapLinks.delete(token);
      }
      if (bootstrapLinks.size >= MAX_PENDING_LINKS) {
        bootstrapLinks.delete(bootstrapLinks.keys().next().value);
      }
      const token = newToken();
      bootstrapLinks.set(token, time + bootstrapTtlMs);
      return `${baseUrl}#lm_bootstrap=${token}`;
    },

    authenticate(req) {
      if (!enabled) return {ok: true, enabled: false};
      const supplied = parseCookies(req?.headers?.cookie);
      const active = tokenEquals(supplied[AUTH_COOKIE], session?.active);
      const persistent = tokenEquals(supplied[PERSISTENT_AUTH_COOKIE], session?.persistent);
      if (exchanged && (active || persistent)) return {ok: true, enabled: true};
      const reason = supplied[AUTH_COOKIE] || supplied[PERSISTENT_AUTH_COOKIE] ? 'invalid' : 'missing';
      return {ok: false, enabled: true, reason};
    },

    // The browser can repopulate the session cookie after a normal browser restart.
    // Only an existing valid credential can trigger this.
    browserCookies(req) {
      return enabled && this.authenticate(req).ok ? cookies() : null;
    },

    exchange(token) {
      if (!enabled) return {ok: false, reason: 'disabled'};
      const expires = bootstrapLinks.get(token);
      if (expires === undefined) return {ok: false, reason: 'used'};
      bootstrapLinks.delete(token);
      if (now() > expires) return {ok: false, reason: 'expired'};
      session ??= newSession();
      exchanged = true;
      const issued = cookies();
      return {ok: true, cookie: issued[0], cookies: issued};
    },

    invalidateSessions() {
      session = null;
      exchanged = false;
    },

    invalidateBootstrap() {
      bootstrapLinks.clear();
    },

    status() {
      return {
        enabled: Boolean(enabled),
        bootstrapAvailable: [...bootstrapLinks.values()].some(expires => now() <= expires),
        sessionActive: exchanged
      };
    }
  };
}
