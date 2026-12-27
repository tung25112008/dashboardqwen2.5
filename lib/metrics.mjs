const number = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null;
const count = (x) => Number.isSafeInteger(x) && x >= 0 ? x : null;
const label = (x, limit = 200) => typeof x === 'string' ? x.slice(0, limit) : '';
const pick = (data, names, convert = count) => Object.fromEntries(names.map((key) => [key, convert(data?.[key])]));

export function parsePrices(env) {
  const keys = ['PRICE_INPUT_PER_M', 'PRICE_CACHED_INPUT_PER_M', 'PRICE_OUTPUT_PER_M'];
  if (keys.every((key) => !env[key]?.trim())) return null;
  const values = keys.map((key) => env[key]?.trim() ? Number(env[key]) : NaN);
  if (values.some((x) => !Number.isFinite(x) || x < 0)) {
    throw new Error('Set all three PRICE_* variables to nonnegative USD-per-million prices, or leave all blank.');
  }
  return Object.fromEntries(['input', 'cached', 'output'].map((key, i) => [key, values[i]]));
}

export function estimateCost(input, output, cached, prices) {
  if (!prices || input === null || output === null) return null;
  if (cached === null && prices.input !== prices.cached) return null;
  const reused = cached ?? 0;
  if (reused > input) return null;
  return ((input - reused) * prices.input + reused * prices.cached + output * prices.output) / 1e6;
}

export function normalize(payload, { minutes, source, prices = null, now = Date.now() / 1000 }) {
  const raw = payload?.dashboard;
  if (!raw || count(raw.summary?.requests) === null || !Array.isArray(raw.series) || !Array.isArray(raw.models) || !Array.isArray(raw.recent)) {
    throw new Error('STATS_SCHEMA');
  }
  const summary = pick(raw.summary, ['requests', 'success', 'errors', 'interrupted', 'input_tokens', 'output_tokens',
    'total_tokens', 'cached_tokens', 'input_known', 'output_known', 'total_known', 'cache_known', 'cache_hits', 'cache_eligible_input', 'streamed']);
  for (const key of ['input_known', 'output_known', 'total_known', 'cache_known', 'success', 'errors', 'interrupted', 'cache_hits', 'streamed']) {
    if (summary[key] !== null && summary[key] > summary.requests) throw new Error('STATS_SCHEMA');
  }
  if (summary.cache_hits > summary.cache_known || summary.cached_tokens > summary.cache_eligible_input) throw new Error('STATS_SCHEMA');
  summary.avg_latency_ms = number(raw.summary.avg_latency_ms);
  summary.cache_request_rate = summary.cache_known > 0 ? summary.cache_hits / summary.cache_known : null;
  summary.cache_token_rate = summary.cache_eligible_input > 0 ? summary.cached_tokens / summary.cache_eligible_input : null;
  summary.uncached_tokens = summary.cache_known === summary.requests && summary.input_known === summary.requests
    ? summary.input_tokens - summary.cached_tokens : null;
  const complete = summary.input_known === summary.requests && summary.output_known === summary.requests;
  const allCache = summary.cache_known === summary.requests;
  summary.estimated_cost = complete ? estimateCost(summary.input_tokens, summary.output_tokens, allCache ? summary.cached_tokens : null, prices) : null;
  summary.estimated_savings = prices && allCache ? summary.cached_tokens * (prices.input - prices.cached) / 1e6 : null;
  const series = raw.series.slice(0, 2000).map((row) => ({ ...pick(row, ['requests', 'input', 'output', 'cached', 'hits']), ts: number(row.ts) })).filter((row) => row.ts !== null);
  const models = raw.models.slice(0, 200).map((row) => ({ model: label(row.model), ...pick(row, ['requests', 'input', 'output', 'cached']) }));
  const recent = raw.recent.slice(0, 100).map((row) => ({
    event_id: label(row.event_id, 100), ts: number(row.ts), source: ['api', 'chat'].includes(row.source) ? row.source : 'unknown',
    model: label(row.model), status: count(row.status), latency_ms: number(row.latency_ms),
    ...pick(row, ['input_tokens', 'output_tokens', 'total_tokens', 'cached_tokens']),
    streamed: Boolean(row.streamed), outcome: label(row.outcome, 30),
  }));
  return { summary, series, models, recent, source, minutes, generated_at: number(raw.generated_at) ?? now,
    fetched_at: now, retention: label(raw.retention, 300) || 'Nguồn lưu tối đa 7 ngày / 50.000 lượt.',
    pricing: prices, primary_ok: typeof payload.primary_ok === 'boolean' ? payload.primary_ok : null,
    cache_write_tokens: null, history_limit: 15 };
}
