export function fixture(now = Date.now() / 1000) {
  return {
    primary_ok: true,
    api_key: 'DO_NOT_FORWARD_THIS_SECRET',
    dashboard: {
      summary: { requests: 3, success: 2, errors: 1, interrupted: 0, input_tokens: 1000, output_tokens: 100,
        total_tokens: 1100, cached_tokens: 600, input_known: 2, output_known: 2, total_known: 2,
        cache_known: 2, cache_hits: 1, cache_eligible_input: 1000, streamed: 2, avg_latency_ms: 1500 },
      models: [{ model: 'qwen2.5-7b', requests: 3, input: 1000, output: 100, cached: 600 }],
      series: [{ ts: now - 1800, requests: 2, input: 1000, output: 100, cached: 600, hits: 1 },
        { ts: now - 900, requests: 1, input: 0, output: 0, cached: 0, hits: 0 }],
      recent: [
        { event_id: 'req-3', ts: now - 100, source: 'api', model: '<img src=x onerror=alert(1)>', status: 400, latency_ms: 25,
          input_tokens: null, output_tokens: null, total_tokens: null, cached_tokens: null, streamed: 0, outcome: 'error', prompt: 'PRIVATE' },
        { event_id: 'req-2', ts: now - 900, source: 'api', model: 'qwen2.5-7b', status: 200, latency_ms: 1800,
          input_tokens: 800, output_tokens: 80, total_tokens: 880, cached_tokens: 600, streamed: 1, outcome: 'completed' },
        { event_id: 'req-1', ts: now - 1800, source: 'chat', model: 'qwen2.5-7b', status: 200, latency_ms: 1200,
          input_tokens: 200, output_tokens: 20, total_tokens: 220, cached_tokens: 0, streamed: 1, outcome: 'completed' },
      ], source: 'all', minutes: 1440, generated_at: now, retention: 'Tối đa 7 ngày / 50.000 lượt; dọn khi ghi.',
    },
  };
}
