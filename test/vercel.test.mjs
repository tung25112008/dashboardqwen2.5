import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import dashboard from '../api/index.mjs';

test('Vercel adapter handles rewrites, direct routes, session and secure cookies', async () => {
  const names = ['COLAB_BASE_URL', 'COLAB_API_KEY', 'DASHBOARD_PASSWORD', 'SESSION_SECRET', 'VERCEL'];
  const saved = Object.fromEntries(names.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { COLAB_BASE_URL: 'https://example.invalid', COLAB_API_KEY: 'test-not-a-real-key',
    DASHBOARD_PASSWORD: 'adapter-private-password', SESSION_SECRET: 'v'.repeat(40), VERCEL: '1' });
  const server = http.createServer(dashboard);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await fetch(origin + '/api/index?endpoint=healthz');
    assert.equal(health.status, 200);
    const anonymous = await fetch(origin + '/api/index?endpoint=session');
    assert.deepEqual(await anonymous.json(), { authenticated: false });
    const login = await fetch(origin + '/api/index?endpoint=login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: process.env.DASHBOARD_PASSWORD }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie');
    assert.match(cookie, /; Secure/);
    const direct = await fetch(origin + '/api/session', { headers: { Cookie: cookie.split(';')[0] } });
    assert.deepEqual(await direct.json(), { authenticated: true });
    const stats = await fetch(origin + '/api/index?endpoint=stats');
    assert.equal(stats.status, 401);
    assert.equal((await fetch(origin + '/api/index?endpoint=unknown')).status, 404);
  } finally {
    server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
    for (const key of names) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
  }
});
