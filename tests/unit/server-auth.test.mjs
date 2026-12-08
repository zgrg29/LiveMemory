import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {
  AUTH_COOKIE,
  createAuthService,
  isPublicApiPath,
  parseCookies
} from '../../src/server/auth.mjs';

function deterministicBytes() {
  let counter = 0;
  return (size) => {
    counter += 1;
    return createHash('sha256').update(`token-${counter}`).digest().subarray(0, size);
  };
}

function cookieValue(setCookie) {
  const match = new RegExp(`${AUTH_COOKIE}=([^;]+)`).exec(setCookie);
  return match?.[1] ?? null;
}

function requestWithCookie(cookie) {
  return {headers: {cookie: `${AUTH_COOKIE}=${cookie}`}};
}

test('a bootstrap token is one-time and yields an HttpOnly SameSite=Strict cookie', () => {
  let clock = 1_000;
  const auth = createAuthService({now: () => clock, randomBytesImpl: deterministicBytes()});
  const browserUrl = auth.browserUrl('http://127.0.0.1:48000/');
  assert.match(browserUrl, /#lm_bootstrap=/);
  assert.doesNotMatch(browserUrl, /\?lm_bootstrap=/);
  const token = new URL(browserUrl).hash.replace(/^#lm_bootstrap=/, '');

  const exchanged = auth.exchange(token);
  assert.equal(exchanged.ok, true);
  assert.match(exchanged.cookie, /HttpOnly/);
  assert.match(exchanged.cookie, /SameSite=Strict/);
  assert.match(exchanged.cookie, /Path=\//);
  assert.doesNotMatch(exchanged.cookie, /Secure/);

  const cookie = cookieValue(exchanged.cookie);
  assert.ok(cookie);
  assert.deepEqual(auth.authenticate(requestWithCookie(cookie)), {ok: true, enabled: true});

  assert.equal(auth.exchange(token).ok, false);
  assert.equal(auth.exchange(token).reason, 'used');
  clock += 1;
  assert.deepEqual(auth.authenticate(requestWithCookie(cookie)), {ok: true, enabled: true});
});

test('bootstrap links expire but an idle instance session survives across years', () => {
  let clock = 10_000;
  const auth = createAuthService({
    now: () => clock, randomBytesImpl: deterministicBytes(), bootstrapTtlMs: 1000
  });
  const issue = () => new URL(auth.browserUrl('http://127.0.0.1:48000/')).hash.slice('#lm_bootstrap='.length);
  const expired = issue();
  clock += 1500;
  assert.deepEqual(auth.exchange(expired), {ok: false, reason: 'expired'});
  const exchanged = auth.exchange(issue());
  const request = requestWithCookie(cookieValue(exchanged.cookie));
  const persistent = {headers: {cookie: exchanged.cookies[1].split(';')[0]}};
  assert.doesNotMatch(exchanged.cookies[0], /Max-Age|Expires/);
  assert.match(exchanged.cookies[1], /HttpOnly; SameSite=Strict; Max-Age=34560000/);
  const signedInAt = clock;
  for (const days of [8, 31, 91, 366, 401, 3650]) {
    clock = signedInAt + days * 24 * 60 * 60 * 1000;
    assert.equal(auth.authenticate(request).ok, true, `day ${days}`);
  }
  assert.equal(auth.authenticate(persistent).ok, true);
  assert.deepEqual(auth.browserCookies(persistent), exchanged.cookies);
  assert.equal(auth.browserCookies({headers: {}}), null);
});

test('separate one-time links work concurrently without invalidating active tabs', () => {
  const auth = createAuthService({randomBytesImpl: deterministicBytes()});
  const issue = () => new URL(auth.browserUrl('http://127.0.0.1:48000/')).hash.slice('#lm_bootstrap='.length);
  const initial = auth.exchange(issue());
  const first = issue();
  const second = issue();
  assert.notEqual(first, second);
  assert.deepEqual(auth.exchange(second), initial);
  assert.deepEqual(auth.exchange(first), initial);
  assert.equal(auth.exchange(first).ok, false);
  assert.equal(auth.exchange(second).ok, false);
  assert.equal(auth.authenticate(requestWithCookie(cookieValue(initial.cookie))).ok, true);
});

test('wrong cookies, missing cookies and invalidated sessions disclose nothing', () => {
  const auth = createAuthService({now: () => 1000, randomBytesImpl: deterministicBytes()});
  assert.equal(auth.authenticate({headers: {}}).ok, false);
  assert.equal(auth.authenticate(requestWithCookie('wrong')).ok, false);
  auth.invalidateSessions();
  assert.equal(auth.authenticate(requestWithCookie('wrong')).ok, false);
  assert.equal(auth.status().sessionActive, false);
});

test('auth can be disabled only for in-process test fixtures', () => {
  const auth = createAuthService({enabled: false});
  assert.equal(auth.enabled, false);
  assert.deepEqual(auth.authenticate({headers: {}}), {ok: true, enabled: false});
  assert.equal(auth.exchange('anything').ok, false);
  assert.equal(auth.browserUrl('http://127.0.0.1:48000/'), 'http://127.0.0.1:48000/');
});

test('public API paths are limited to health and the auth handshake', () => {
  assert.equal(isPublicApiPath('/api/health'), true);
  assert.equal(isPublicApiPath('/api/auth/status'), true);
  assert.equal(isPublicApiPath('/api/auth/session'), true);
  for (const path of [
    '/api/bootstrap',
    '/api/status',
    '/api/viewers',
    '/api/settings',
    '/api/events/stream',
    '/api/storage/location',
    '/api/sessions/x/stop'
  ]) {
    assert.equal(isPublicApiPath(path), false, path);
  }
});

test('cookie parsing ignores malformed fragments and keeps valid names', () => {
  const cookies = parseCookies('a=1; broken; lm_session=abc; =empty');
  assert.equal(cookies.a, '1');
  assert.equal(cookies[AUTH_COOKIE], 'abc');
  assert.equal(cookies[''], undefined);
});
