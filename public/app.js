const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat('vi-VN');
const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const timeFormat = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
let data = null;
let minutes = 1440;
let timer;
let controller;
let authenticated = false;
let lastRows = [];

const num = (x) => x === null || x === undefined ? '—' : nf.format(x);
const pct = (x) => x === null || x === undefined ? '—' : `${(x * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
const usd = (x) => x === null || x === undefined ? '—' : moneyFormat.format(x);
const duration = (x) => x === null || x === undefined ? '—' : x < 1000 ? `${Math.round(x)} ms` : `${(x / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} s`;
const text = (id, value) => { $(id).textContent = value; };
const time = (stamp, formatter = dateFormat) => typeof stamp === 'number' ? formatter.format(new Date(stamp * 1000)) : '—';
const ok = (row) => row.status >= 200 && row.status < 300 && row.outcome === 'completed';
const el = (tag, className, value) => { const node = document.createElement(tag); if (className) node.className = className; if (value !== undefined) node.textContent = value; return node; };

function theme(value) {
  document.documentElement.dataset.theme = value;
  try { localStorage.setItem('qwen-theme', value); } catch { /* Storage may be disabled. */ }
}
try { theme(localStorage.getItem('qwen-theme') || 'light'); } catch { theme('light'); }
$('theme-toggle').addEventListener('click', () => theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

function signedIn(value) {
  authenticated = value;
  $('initial-state').hidden = true;
  $('dashboard').hidden = !value;
  $('login-panel').hidden = value;
  $('logout').hidden = !value;
  if (!value) {
    clearTimeout(timer);
    controller?.abort();
    data = null;
    lastRows = [];
    $('password').value = '';
    render();
  }
}

async function api(path, options = {}) {
  const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...options });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.code || 'REQUEST_FAILED'), { status: response.status });
  return body;
}

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.target.querySelector('button');
  button.disabled = true;
  text('login-message', 'Đang đăng nhập…');
  try {
    await api('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('password').value }) });
    $('password').value = '';
    text('login-message', '');
    signedIn(true);
    await load();
  } catch (error) {
    text('login-message', error.status === 429 ? 'Đã thử quá nhiều lần. Chờ một phút rồi thử lại.' : error.status === 401 ? 'Mật khẩu chưa đúng.' : 'Chưa đăng nhập được. Kiểm tra kết nối rồi thử lại.');
  } finally { button.disabled = false; }
});

$('logout').addEventListener('click', async () => {
  try { await api('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); signedIn(false); }
  catch { notify('Chưa đăng xuất được. Kiểm tra kết nối rồi thử lại.'); }
});

function notify(message = '') {
  $('notice').hidden = !message;
  text('notice', message);
}

function schedule() {
  clearTimeout(timer);
  if (authenticated && $('auto-refresh').checked && !document.hidden) timer = setTimeout(load, 60000);
}

async function load() {
  if (!authenticated) return;
  controller?.abort();
  const current = new AbortController();
  controller = current;
  $('refresh').disabled = true;
  $('status-dot').className = 'status-dot waiting';
  text('connection-label', 'Đang cập nhật…');
  try {
    const value = await api(`/api/stats?minutes=${minutes}&source=${$('source').value}`, { signal: current.signal });
    if (controller !== current) return;
    data = value;
    notify();
    render();
    $('status-dot').className = 'status-dot';
    text('connection-label', 'Đã kết nối gateway');
    text('updated-at', `Đồng bộ ${time(data.fetched_at, timeFormat)} · GMT+7`);
  } catch (error) {
    if (error.name === 'AbortError' || controller !== current) return;
    if (error.status === 401) { signedIn(false); return; }
    $('status-dot').className = 'status-dot offline';
    text('connection-label', 'Chưa lấy được số liệu');
    const messages = {
      COLAB_AUTH: 'Gateway từ chối khóa truy cập. Kiểm tra COLAB_API_KEY trên dịch vụ triển khai dashboard rồi triển khai lại.',
      SETUP_REQUIRED: 'Chưa cấu hình đủ biến môi trường trên dịch vụ triển khai. Cần URL, khóa Colab, mật khẩu dashboard và SESSION_SECRET.',
      STATS_SCHEMA: 'Nguồn chưa có định dạng thống kê dashboard. Cần dùng gateway Colab có module qwen_metrics.py.',
      COLAB_OFFLINE: 'Colab hoặc model chưa sẵn sàng. Kiểm tra quota GPU, runtime, gateway, tunnel và COLAB_BASE_URL của dashboard.',
    };
    notify((messages[error.message] || 'Kết nối bị gián đoạn. Thử làm mới sau ít giây.') + (data ? ' Các số bên dưới là bản đồng bộ cũ, chưa phải số liệu hiện tại.' : ''));
  } finally {
    if (controller === current) { $('refresh').disabled = false; schedule(); }
  }
}

function measured(value, known, requests) {
  if (requests === 0) return '0';
  return known > 0 ? `${num(value)}${known < requests ? ' *' : ''}` : '—';
}

function render() {
  const s = data?.summary;
  for (const id of ['export-json', 'export-csv']) $(id).disabled = !data;
  const windowNames = { 60: '1 giờ', 360: '6 giờ', 1440: '24 giờ', 10080: '7 ngày' };
  text('range-label', `${windowNames[minutes]} gần nhất · GMT+7`);
  text('total-tokens', s ? measured(s.total_tokens, s.total_known, s.requests) : '—');
  text('input-tokens', s ? measured(s.input_tokens, s.input_known, s.requests) : '—');
  text('output-tokens', s ? measured(s.output_tokens, s.output_known, s.requests) : '—');
  text('requests-caption', s ? `${num(s.requests)} yêu cầu · ${num(s.total_known)} lượt có đủ usage` : 'Chưa có dữ liệu');
  text('input-caption', s && s.input_known < s.requests ? `* Có số liệu ${num(s.input_known)}/${num(s.requests)} lượt` : 'Bao gồm token được tái dùng từ cache');
  text('output-caption', s && s.output_known < s.requests ? `* Có số liệu ${num(s.output_known)}/${num(s.requests)} lượt` : 'Nội dung model đã sinh');
  text('latency', duration(s?.avg_latency_ms));
  text('success-label', `${num(s?.success)} thành công`);
  text('error-label', `${num(s?.errors)} lỗi / ngắt`);
  const total = (s?.input_tokens || 0) + (s?.output_tokens || 0);
  $('input-meter').style.width = `${total ? s.input_tokens / total * 100 : 0}%`;
  $('output-meter').style.width = `${total ? s.output_tokens / total * 100 : 0}%`;
  const ratio = s?.requests > 0 && s.success !== null ? s.success / s.requests : null;
  text('success-rate', pct(ratio));
  $('success-ring').style.strokeDasharray = `${(ratio ?? 0) * 414.69} 414.69`;
  text('request-count', num(s?.requests)); text('stream-count', num(s?.streamed)); text('failure-count', num(s?.errors));
  text('cache-hit-rate', pct(s?.cache_request_rate));
  text('cache-hit-caption', s ? `${num(s.cache_hits)} / ${num(s.cache_known)} lượt có thông tin cache` : 'Lượt có cache / lượt được báo cáo');
  text('cache-token-rate', pct(s?.cache_token_rate));
  text('cached-tokens', s ? measured(s.cached_tokens, s.cache_known, s.requests) : '—');
  text('uncached-tokens', num(s?.uncached_tokens));
  text('uncached-caption', s && s.uncached_tokens !== null ? 'Tổng đầu vào trừ token đã tái dùng' : 'Chỉ tính khi có đủ số liệu cache');
  text('cache-coverage', s ? `Độ bao phủ cache ${num(s.cache_known)}/${num(s.requests)} lượt` : 'Chưa có số liệu cache');
  text('estimated-cost', usd(s?.estimated_cost)); text('estimated-savings', usd(s?.estimated_savings));
  text('price-note', data?.pricing ? `Giá tham chiếu USD / 1 triệu token: vào ${data.pricing.input}, cache ${data.pricing.cached}, ra ${data.pricing.output}. Áp dụng mọi model; không phải hóa đơn. “—” khi thiếu usage cần thiết.` : 'Chưa cấu hình bảng giá. Không có chi phí giả định.');
  text('retention', data?.retention || 'Tối đa 7 ngày / 50.000 lượt');
  renderChart(); renderModels(); renderHistory();
}

function shortNum(value) {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function renderChart() {
  const box = $('chart');
  const requestChart = $('chart-kind').value === 'requests';
  text('legend-input', requestChart ? 'Yêu cầu' : 'Đầu vào');
  $('output-legend').hidden = requestChart;
  text('chart-caption', data?.summary.input_known < data?.summary.requests ? '* Biểu đồ token chỉ cộng các số được báo cáo' : 'Tổng hợp theo khoảng thời gian từ nguồn');
  if (!data || data.summary.requests === 0 || !data.series.length) {
    box.replaceChildren(el('div', 'empty-chart', data ? 'Chưa có yêu cầu trong khoảng thời gian này' : 'Chưa có dữ liệu để hiển thị'));
    box.setAttribute('aria-label', 'Chưa có dữ liệu biểu đồ');
    return;
  }
  const rows = data.series;
  const W = 700, H = 210, left = 48, right = 8, top = 18, bottom = 30;
  const width = W - left - right, height = H - top - bottom;
  const maximum = Math.max(1, ...rows.map((r) => requestChart ? r.requests || 0 : (r.input || 0) + (r.output || 0)));
  const scale = 10 ** Math.floor(Math.log10(maximum));
  const max = Math.ceil(maximum / scale) * scale;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const node = (tag, attrs, content) => {
    const element = document.createElementNS(svg.namespaceURI, tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
    if (content !== undefined) element.textContent = content;
    return element;
  };
  for (let i = 0; i <= 4; i++) {
    const y = top + height - height * i / 4;
    svg.append(node('line', { x1: left, x2: W - right, y1: y, y2: y, class: 'chart-grid' }));
    svg.append(node('text', { x: left - 10, y: y + 3, 'text-anchor': 'end' }, shortNum(max * i / 4)));
  }
  const gap = width / rows.length;
  rows.forEach((row, i) => {
    const a = requestChart ? row.requests || 0 : row.input || 0, b = requestChart ? 0 : row.output || 0;
    const h1 = a / max * height, h2 = b / max * height;
    const x = left + i * gap + gap * .17, barWidth = Math.max(1, gap * .66);
    const group = node('g', {});
    const title = node('title', {}, `${time(row.ts)} GMT+7 · ${requestChart ? `${num(a)} yêu cầu` : `Vào ${num(a)} · Ra ${num(b)}`}`);
    group.append(title, node('rect', { x, y: top + height - h1, width: barWidth, height: h1, rx: 1.5, fill: 'var(--green)' }));
    if (h2) group.append(node('rect', { x, y: top + height - h1 - h2, width: barWidth, height: h2, rx: 1.5, fill: 'var(--purple)' }));
    svg.append(group);
  });
  const stampFormat = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', ...(minutes >= 10080 ? { day: '2-digit', month: '2-digit' } : { hour: '2-digit', minute: '2-digit' }) });
  for (let i = 0; i < 5; i++) {
    const index = Math.round((rows.length - 1) * i / 4);
    svg.append(node('text', { x: left + width * i / 4, y: H - 7, 'text-anchor': i === 0 ? 'start' : i === 4 ? 'end' : 'middle' }, time(rows[index].ts, stampFormat)));
  }
  box.replaceChildren(svg);
  box.setAttribute('aria-label', `${requestChart ? 'Yêu cầu' : 'Token vào và ra'} trong ${minutes} phút. Tổng ${num(data.summary.requests)} yêu cầu, ${num(data.summary.total_tokens)} token đã báo cáo.`);
}

function emptyRow(columns, message) {
  const tr = el('tr'); const td = el('td', 'empty-cell', message); td.colSpan = columns; tr.append(td); return tr;
}

function renderModels() {
  const body = $('model-rows');
  body.replaceChildren();
  text('model-count', `${num(data?.models.length ?? 0)} model`);
  if (!data?.models.length) { body.append(emptyRow(6, 'Chưa có model trong khoảng thời gian này')); return; }
  const s = data.summary;
  const modelMetric = (value, known) => known === s.requests ? num(value) : value > 0 ? `${num(value)} *` : '—';
  for (const row of [...data.models].sort((a, b) => (b.input || 0) - (a.input || 0))) {
    const tr = el('tr'); const model = el('td', 'model-name'); model.title = row.model;
    model.append(el('span', 'model-indicator'), document.createTextNode(row.model || '(Không có model)'));
    const ratio = s.requests > 0 ? (row.requests || 0) / s.requests : 0;
    tr.append(model, el('td', '', num(row.requests)), el('td', '', modelMetric(row.input, s.input_known)),
      el('td', '', modelMetric(row.output, s.output_known)), el('td', '', modelMetric(row.cached, s.cache_known)));
    const share = el('td'); const wrap = el('div', 'share-cell'); const track = el('span', 'share-track'); const bar = el('i');
    bar.style.width = `${Math.min(100, ratio * 100)}%`; track.append(bar); wrap.append(track, document.createTextNode(pct(ratio))); share.append(wrap); tr.append(share); body.append(tr);
  }
}

function renderHistory() {
  const body = $('history-rows'); body.replaceChildren();
  const term = $('model-search').value.trim().toLocaleLowerCase();
  const status = $('history-status').value;
  lastRows = (data?.recent || []).filter((row) => `${row.model} ${row.event_id}`.toLocaleLowerCase().includes(term))
    .filter((row) => status === 'all' || status === 'success' && ok(row) || status === 'error' && !ok(row) || status === 'cache' && row.cached_tokens > 0);
  text('history-count', `${lastRows.length} / ${data?.recent.length ?? 0}`);
  $('export-csv').disabled = !lastRows.length;
  if (!lastRows.length) { body.append(emptyRow(7, data ? 'Không có lượt yêu cầu phù hợp bộ lọc' : 'Chưa có dữ liệu')); return; }
  for (const row of lastRows) {
    const tr = el('tr'); const model = el('td', 'request-model', row.model || '(Không có model)'); model.title = row.model;
    model.append(el('small', '', `${row.event_id} · ${row.source.toUpperCase()}${row.streamed ? ' · SSE' : ''}`));
    const statusCell = el('td'); statusCell.append(el('span', `status-badge${ok(row) ? '' : ' error'}`, `${num(row.status)} · ${ok(row) ? 'OK' : row.outcome || 'Lỗi'}`));
    tr.append(el('td', '', time(row.ts)), model, statusCell, el('td', '', num(row.input_tokens)), el('td', '', num(row.output_tokens)), el('td', '', num(row.cached_tokens)), el('td', '', duration(row.latency_ms))); body.append(tr);
  }
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = el('a'); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('export-json').addEventListener('click', () => { if (data) download('qwen-usage.json', JSON.stringify(data, null, 2), 'application/json'); });
$('export-csv').addEventListener('click', () => {
  const columns = ['event_id', 'ts', 'source', 'model', 'status', 'latency_ms', 'input_tokens', 'output_tokens', 'total_tokens', 'cached_tokens', 'streamed', 'outcome'];
  const cell = (value) => {
    let string = String(value ?? '');
    if (/^[=+@\-\t\r\n]/.test(string)) string = `'${string}`;
    return `"${string.replaceAll('"', '""')}"`;
  };
  download('qwen-recent-requests.csv', '\uFEFF' + [columns, ...lastRows.map((row) => columns.map((key) => row[key]))].map((row) => row.map(cell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
});

document.querySelectorAll('[data-minutes]').forEach((button) => button.addEventListener('click', () => {
  minutes = Number(button.dataset.minutes);
  document.querySelectorAll('[data-minutes]').forEach((item) => { item.classList.toggle('selected', item === button); item.setAttribute('aria-pressed', String(item === button)); });
  data = null; render(); load();
}));
$('source').addEventListener('change', () => { data = null; render(); load(); });
$('chart-kind').addEventListener('change', renderChart);
$('model-search').addEventListener('input', renderHistory);
$('history-status').addEventListener('change', renderHistory);
$('refresh').addEventListener('click', load);
$('auto-refresh').addEventListener('change', schedule);
document.addEventListener('visibilitychange', () => { if (!document.hidden && authenticated && $('auto-refresh').checked) load(); else clearTimeout(timer); });

try { const session = await api('/api/session'); signedIn(session.authenticated); if (session.authenticated) await load(); }
catch { $('initial-state').hidden = true; $('login-panel').hidden = false; text('login-message', 'Chưa kết nối được dashboard. Thử tải lại trang.'); }
