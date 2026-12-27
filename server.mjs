import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { normalize, parsePrices } from './lib/metrics.mjs';

const root = new URL('./public/', import.meta.url);
const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/style.css', 'style.css', 'text/css; charset=utf-8'],
].map(async ([route, file, type]) => [route, { body: await readFile(new URL(file, root)), type }])));

export function configFromEnv(env) {
  if (!env.COLAB_BASE_URL || !env.COLAB_API_KEY) throw new Error('COLAB_BASE_URL and COLAB_API_KEY are required.');
  if (!env.DASHBOARD_PASSWORD || env.DASHBOARD_PASSWORD.length < 12) throw new Error('DASHBOARD_PASSWORD must have at least 12 characters.');
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must have at least 32 characters.');
  const base = new URL(env.COLAB_BASE_URL);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error('COLAB_BASE_URL must be a plain HTTPS URL, without a key or query string.');
  base.pathname = base.pathname.replace(/\/(v1|stats)\/?$/, '').replace(/\/$/, '') + '/stats';
  return { statsUrl: base.toString(), apiKey: env.COLAB_API_KEY.trim(), password: env.DASHBOARD_PASSWORD,
    secret: env.SESSION_SECRET, secure: Boolean(env.RENDER) || Boolean(env.VERCEL) || env.COOKIE_SECURE === 'true', prices: parsePrices(env) };
}

const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const sign = (value, secret) => createHmac('sha256', secret).update(value).digest('base64url');

export function sessionToken(secret, now = Date.now()) {
  const value = `${Math.floor(now / 1000) + 28800}.${randomBytes(16).toString('hex')}`;
  return `${value}.${sign(value, secret)}`;
}

export function validSession(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 250) return false;
  const [expires, nonce, mac, extra] = token.split('.');
  if (extra || !/^\d+$/.test(expires ?? '') || !/^[a-f0-9]{32}$/.test(nonce ?? '') || !mac) return false;
  const expiry = Number(expires);
  return expiry > now / 1000 && expiry <= now / 1000 + 28801 && same(mac, sign(`${expires}.${nonce}`, secret));
}

function authenticated(req, config) {
  const cookie = req.headers.cookie?.split(';').map((x) => x.trim()).find((x) => x.startsWith('dashboard_session='));
  return validSession(cookie?.slice('dashboard_session='.length), config.secret);
}

async function readBounded(stream, maxBytes) {
  const parts = [];
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new Error('BODY_TOO_LARGE');
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts).toString('utf8');
}

export function createHandler(config, { fetchImpl = fetch, now = Date.now, timeoutMs = 12000 } = {}) {
  const cache = new Map();
  const pending = new Map();
  let loginAttempts = [];
  const cookie = (value, age) => `dashboard_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${config.secure ? '; Secure' : ''}`;

  async function snapshot(minutes, source) {
    const key = `${minutes}:${source}`;
    const stored = cache.get(key);
    if (stored && now() - stored.at < 5000) return stored.value;
    if (pending.has(key)) return pending.get(key);
    const request = (async () => {
      const url = new URL(config.statsUrl);
      url.searchParams.set('minutes', minutes);
      url.searchParams.set('source', source);
      const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${config.apiKey}`, Accept: 'application/json', 'ngrok-skip-browser-warning': '1' },
        redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(response.status === 401 || response.status === 403 ? 'COLAB_AUTH' : 'COLAB_OFFLINE');
      }
      const text = await readBounded(response.body, 2_000_000);
      const value = normalize(JSON.parse(text), { minutes, source, prices: config.prices, now: now() / 1000 });
      if (cache.size >= 64) cache.delete(cache.keys().next().value);
      cache.set(key, { at: now(), value });
      return value;
    })();
    pending.set(key, request);
    try { return await request; } finally { pending.delete(key); }
  }

  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': type });
      res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
    };
    try {
      const url = new URL(req.url, 'http://dashboard.local');
      if (req.method === 'GET' && url.pathname === '/healthz') return send(200, { ok: true });
      if (req.method === 'GET' && assets.has(url.pathname)) {
        const asset = assets.get(url.pathname);
        return send(200, asset.body, asset.type);
      }
      if (req.method === 'GET' && url.pathname === '/api/session') return send(200, { authenticated: authenticated(req, config) });
      if (req.method === 'POST') {
        if (!req.headers.origin || new URL(req.headers.origin).host !== req.headers.host) return send(403, { code: 'ORIGIN' });
        if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { code: 'CONTENT_TYPE' });
        if (url.pathname === '/api/login') {
          loginAttempts = loginAttempts.filter((stamp) => stamp > now() - 60000);
          if (loginAttempts.length >= 12) { res.setHeader('Retry-After', '60'); return send(429, { code: 'LOGIN_LIMIT' }); }
          loginAttempts.push(now());
          const input = JSON.parse(await readBounded(req, 4096));
          if (typeof input.password !== 'string' || !same(input.password, config.password)) return send(401, { code: 'LOGIN_FAILED' });
          res.setHeader('Set-Cookie', cookie(sessionToken(config.secret, now()), 28800));
          return send(200, { ok: true });
        }
        if (url.pathname === '/api/logout') {
          res.setHeader('Set-Cookie', cookie('', 0));
          return send(200, { ok: true });
        }
      }
      if (req.method === 'GET' && url.pathname === '/api/stats') {
        if (!authenticated(req, config)) return send(401, { code: 'SIGN_IN' });
        const minutes = Number(url.searchParams.get('minutes') ?? 1440);
        const source = url.searchParams.get('source') ?? 'all';
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10080 || !['all', 'chat', 'api'].includes(source)) return send(400, { code: 'BAD_FILTER' });
        try { return send(200, await snapshot(minutes, source)); }
        catch (error) {
          const code = ['COLAB_AUTH', 'STATS_SCHEMA'].includes(error.message) ? error.message : 'COLAB_OFFLINE';
          return send(502, { code });
        }
      }
      return send(404, { code: 'NOT_FOUND' });
    } catch {
      if (!res.headersSent) return send(400, { code: 'BAD_REQUEST' });
      res.end();
    }
  };
}

export function createDashboard(config, options) {
  return http.createServer(createHandler(config, options));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const config = configFromEnv(process.env);
    const port = Number(process.env.PORT || 3000);
    const server = createDashboard(config);
    server.listen(port, '0.0.0.0', () => console.log(`Dashboard listening on port ${port}`));
    const shutdown = () => server.close(() => process.exit(0));
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
