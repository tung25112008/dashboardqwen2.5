import { configFromEnv, createHandler } from '../server.mjs';

let handler;
const routes = new Set(['session', 'login', 'logout', 'stats']);

export default async function dashboard(req, res) {
  const url = new URL(req.url, 'https://dashboard.local');
  const original = url.pathname.replace(/^\/api\//, '');
  const endpoint = routes.has(original) ? original : url.pathname === '/healthz' ? 'healthz'
    : typeof req.query?.endpoint === 'string' ? req.query.endpoint : url.searchParams.get('endpoint');
  if (!routes.has(endpoint) && endpoint !== 'healthz') {
    res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ code: 'NOT_FOUND' }));
  }
  url.searchParams.delete('endpoint');
  req.url = `${endpoint === 'healthz' ? '/healthz' : `/api/${endpoint}`}${url.search}`;
  try {
    handler ??= createHandler(configFromEnv(process.env));
    return await handler(req, res);
  } catch {
    res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ code: 'SETUP_REQUIRED' }));
  }
}
