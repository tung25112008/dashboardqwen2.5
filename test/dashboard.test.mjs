import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createDashboard, configFromEnv, sessionToken, validSession } from '../server.mjs';
import { normalize, parsePrices, estimateCost } from '../lib/metrics.mjs';
import { fixture } from './fixture.mjs';

const env = { COLAB_BASE_URL: 'https://example.trycloudflare.com/v1', COLAB_API_KEY: 'server-only-token',
  DASHBOARD_PASSWORD: 'private-password-12345', SESSION_SECRET: 'a'.repeat(40) };

test('configuration keeps credentials out of URLs and validates prices', () => {
  assert.equal(configFromEnv(env).statsUrl, 'https://example.trycloudflare.com/stats');
  assert.throws(() => configFromEnv({ ...env, COLAB_BASE_URL: 'http://example.com' }));
  assert.throws(() => configFromEnv({ ...env, COLAB_BASE_URL: 'https://user:pass@example.com' }));
  assert.throws(() => configFromEnv({ ...env, COLAB_BASE_URL: 'https://example.com/?token=secret' }));
  assert.throws(() => configFromEnv({ ...env, DASHBOARD_PASSWORD: 'short' }));
  assert.equal(parsePrices({}), null);
  assert.throws(() => parsePrices({ PRICE_INPUT_PER_M: '1' }));
  assert.deepEqual(parsePrices({ PRICE_INPUT_PER_M: '0', PRICE_CACHED_INPUT_PER_M: '0', PRICE_OUTPUT_PER_M: '0' }), { input: 0, cached: 0, output: 0 });
});

test('signed sessions reject tampering, future expiry and expiration', () => {
  const secret = 's'.repeat(32), now = Date.now();
  const token = sessionToken(secret, now);
  assert.equal(validSession(token, secret, now), true);
  assert.equal(validSession(token + 'x', secret, now), false);
  assert.equal(validSession(token, 'different secret', now), false);
  assert.equal(validSession(token, secret, now + 9 * 3600_000), false);
  assert.equal(validSession(token, secret, now - 3600_000), false);
});

test('normalization strips unknown fields; cache is not double counted', () => {
  const payload = normalize(fixture(), { minutes: 1440, source: 'all' });
  assert.equal(payload.summary.total_tokens, 1100);
  assert.equal(payload.summary.cache_request_rate, .5);
  assert.equal(payload.summary.cache_token_rate, .6);
  assert.equal(payload.summary.uncached_tokens, null);
  assert.equal(payload.summary.estimated_cost, null);
  assert.equal(payload.cache_write_tokens, null);
  const json = JSON.stringify(payload);
  assert.equal(json.includes('PRIVATE'), false);
  assert.equal(json.includes('DO_NOT_FORWARD_THIS_SECRET'), false);
  assert.equal(payload.recent[1].cached_tokens, 600);
  assert.equal(payload.recent[2].cached_tokens, 0);
  assert.equal(payload.recent[0].cached_tokens, null);
});

test('cost calculations require complete coverage and preserve known zero', () => {
  const prices = { input: 2, cached: .5, output: 6 };
  assert.equal(estimateCost(1000, 100, 600, prices), .0017);
  assert.equal(estimateCost(1000, 100, null, prices), null);
  assert.equal(estimateCost(1000, 100, null, { input: 2, cached: 2, output: 6 }), .0026);
  const raw = fixture();
  let normalized = normalize(raw, { minutes: 60, source: 'all', prices });
  assert.equal(normalized.summary.estimated_cost, null);
  raw.dashboard.summary.requests = 2;
  raw.dashboard.summary.errors = 0;
  normalized = normalize(raw, { minutes: 60, source: 'all', prices });
  assert.equal(normalized.summary.uncached_tokens, 400);
  assert.equal(normalized.summary.estimated_cost, .0017);
  assert.equal(normalized.summary.estimated_savings, .0009);
  raw.dashboard.summary.cached_tokens = 0;
  raw.dashboard.summary.cache_hits = 0;
  normalized = normalize(raw, { minutes: 60, source: 'all', prices });
  assert.equal(normalized.summary.cache_request_rate, 0);
  assert.equal(normalized.summary.cache_token_rate, 0);
  assert.equal(normalized.summary.estimated_savings, 0);
  assert.throws(() => normalize({}, { minutes: 60, source: 'api' }), /STATS_SCHEMA/);
});

async function withServer(fn, upstream = async () => new Response(JSON.stringify(fixture()), { headers: { 'Content-Type': 'application/json' } })) {
  const config = configFromEnv(env);
  const server = createDashboard(config, { fetchImpl: upstream });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = (path, options) => fetch(origin + path, options);
  const login = async () => {
    const response = await call('/api/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: env.DASHBOARD_PASSWORD }) });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  try { await fn({ call, login, origin }); }
  finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
}

test('HTTP: password gate, same-origin login, private proxy, filter forwarding and shared cache', async () => {
  let requests = 0;
  await withServer(async ({ call, login, origin }) => {
    assert.equal((await call('/healthz')).status, 200);
    assert.equal((await call('/api/stats')).status, 401);
    assert.equal((await call('/.env')).status, 404);
    assert.equal((await call('/api/login', { method: 'POST', headers: { Origin: 'https://evil.test', 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
    assert.equal((await call('/api/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{' })).status, 400);
    const cookie = await login();
    const session = await call('/api/session', { headers: { Cookie: cookie } });
    assert.equal((await session.json()).authenticated, true);
    const options = { headers: { Cookie: cookie } };
    const [one, two] = await Promise.all([call('/api/stats?minutes=60&source=api', options), call('/api/stats?minutes=60&source=api', options)]);
    assert.equal(one.status, 200); assert.equal(two.status, 200);
    const body = await one.json();
    assert.equal(body.source, 'api'); assert.equal(body.minutes, 60);
    assert.equal(JSON.stringify(body).includes(env.COLAB_API_KEY), false);
    assert.equal(requests, 1);
    await call('/api/stats?minutes=60&source=api', options); assert.equal(requests, 1);
    assert.equal((await call('/api/stats?minutes=43200', options)).status, 400);
    assert.equal((await call('/api/stats?source=../secret', options)).status, 400);
    const logout = await call('/api/logout', { method: 'POST', headers: { ...options.headers, Origin: origin, 'Content-Type': 'application/json' }, body: '{}' });
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
    const html = await (await call('/')).text(); assert.equal(html.includes(env.COLAB_API_KEY), false);
  }, async (url, options) => {
    requests++;
    assert.equal(options.headers.Authorization, `Bearer ${env.COLAB_API_KEY}`);
    assert.equal(options.headers['ngrok-skip-browser-warning'], '1');
    assert.equal(options.redirect, 'error'); assert.equal(url.searchParams.get('source'), 'api');
    await new Promise((resolve) => setTimeout(resolve, 15));
    return new Response(JSON.stringify(fixture()));
  });
});

test('HTTP: offline, auth, invalid schema and oversized responses do not leak upstream bodies', async () => {
  for (const [response, expected] of [
    [() => new Response('UPSTREAM_SECRET', { status: 401 }), 'COLAB_AUTH'],
    [() => new Response('UPSTREAM_SECRET', { status: 503 }), 'COLAB_OFFLINE'],
    [() => new Response('{}'), 'STATS_SCHEMA'],
    [() => new Response('x'.repeat(2_000_001)), 'COLAB_OFFLINE'],
    [() => { throw new Error('UPSTREAM_SECRET'); }, 'COLAB_OFFLINE'],
  ]) {
    await withServer(async ({ call, login }) => {
      const cookie = await login();
      const result = await call('/api/stats', { headers: { Cookie: cookie } });
      assert.equal(result.status, 502);
      assert.deepEqual(await result.json(), { code: expected });
    }, response);
  }
});

test('HTTP: brute-force login is bounded and session cookie is secure in Render mode', async () => {
  const config = configFromEnv({ ...env, RENDER: 'true' });
  const server = createDashboard(config);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const post = (password) => fetch(origin + '/api/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    const good = await post(env.DASHBOARD_PASSWORD);
    assert.match(good.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Path=\/; Max-Age=28800; Secure/);
    for (let i = 0; i < 11; i++) assert.equal((await post('wrong')).status, 401);
    assert.equal((await post('wrong')).status, 429);
  } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
});
