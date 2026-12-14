// Setup alert scanner: runs the site's strategy engine in Node and pushes new setups to ntfy.sh
// Usage: NTFY_TOPIC=xxx node scripts/alerts.mjs   (TEST=1 sends a test notification, DRY=1 prints instead of sending)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { buildSignal, signalConfig } from './signal.mjs';
const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const E = require(path.join(root, 'js/engine.js'));
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'alerts.config.json'), 'utf8'));
const TOPIC = process.env.NTFY_TOPIC || cfg.topic;
const TEST = !!process.env.TEST && process.env.TEST !== 'false';
const DRY = !!process.env.DRY;
const STATE_FILE = process.env.STATE_FILE || path.join(root, '.alerts-state', 'state.json');
const TF = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
const MYT = 8 * 3600;

const coin = cfg.symbol.replace('USDT', '');
const SOURCES = [
  { name: 'binance-vision', url: (tf, n) => 'https://data-api.binance.vision/api/v3/klines?symbol=' + cfg.symbol + '&interval=' + tf + '&limit=' + n,
    parse: j => j.map(k => ({ time: k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4] })) },
  { name: 'binance', url: (tf, n) => 'https://api.binance.com/api/v3/klines?symbol=' + cfg.symbol + '&interval=' + tf + '&limit=' + n,
    parse: j => j.map(k => ({ time: k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4] })) },
  { name: 'okx', url: (tf, n) => 'https://www.okx.com/api/v5/market/candles?instId=' + coin + '-USDT&bar=' + ({ '1h': '1H', '4h': '4H', '1d': '1D' }[tf] || tf) + '&limit=' + Math.min(n, 300),
    parse: j => j.data.map(k => ({ time: +k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4] })).reverse() },
  { name: 'kucoin', url: (tf, n) => 'https://api.kucoin.com/api/v1/market/candles?type=' + ({ '1m': '1min', '5m': '5min', '15m': '15min', '1h': '1hour', '4h': '4hour', '1d': '1day' }[tf]) + '&symbol=' + coin + '-USDT&startAt=' + (Math.floor(Date.now() / 1000) - Math.min(n, 1400) * TF[tf]) + '&endAt=' + Math.floor(Date.now() / 1000),
    parse: j => j.data.map(k => ({ time: +k[0], open: +k[1], close: +k[2], high: +k[3], low: +k[4] })).reverse() }
];
let usedSource = process.env.SOURCE || null; // SOURCE=okx forces a source first
async function candles(tf, n) {
  const errs = [];
  const order = usedSource ? [SOURCES.find(s => s.name === usedSource)].concat(SOURCES.filter(s => s.name !== usedSource)) : SOURCES;
  for (const s of order) {
    try {
      const r = await fetch(s.url(tf, n), { headers: { 'User-Agent': 'ai-trading-desk-alerts' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      let c = s.parse(await r.json()).filter(k => isFinite(k.close));
      const now = Date.now() / 1000;
      c = c.filter(k => k.time + TF[tf] <= now + 1); // closed candles only
      if (c.length < 210) throw new Error('only ' + c.length + ' candles');
      usedSource = s.name;
      return c;
    } catch (e) { errs.push(s.name + ': ' + e.message); }
  }
  throw new Error('All data sources failed -> ' + errs.join(' | '));
}
const fmtMYT = t => { const d = new Date((t + MYT) * 1000); const p = x => String(x).padStart(2, '0'); return p(d.getUTCDate()) + '/' + p(d.getUTCMonth() + 1) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ' MYT'; };
const dpOf = v => E.decimals(v);
function inQuiet(now) {
  const q = cfg.quietHours; if (!q || !q.enabled) return false;
  const d = new Date((now + MYT) * 1000), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  const [sh, sm] = q.start.split(':').map(Number), [eh, em] = q.end.split(':').map(Number), s = sh * 60 + sm, e = eh * 60 + em;
  return s <= e ? (m >= s && m < e) : (m >= s || m < e);
}
async function publish(n) {
  if (DRY) { console.log('[DRY] would send:', JSON.stringify(n)); return 200; }
  if (!TOPIC) throw new Error('NTFY_TOPIC is not set');
  const r = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ topic: TOPIC }, n)) });
  console.log('ntfy publish ->', r.status, (await r.text()).slice(0, 160));
  if (r.status !== 200) throw new Error('ntfy returned ' + r.status);
  return r.status;
}
function message(r, plan, ctx, tf, htf, lastT) {
  const dp = dpOf(plan.entry), f = v => Number(v).toFixed(dp);
  const side = plan.direction === 'long' ? 'BUY' : 'SELL';
  const url = cfg.siteUrl + '?s=' + cfg.symbol + '&tf=' + tf + '&strategy=' + r.id;
  return {
    title: side + ' ' + (cfg.symbol === 'PAXGUSDT' ? 'Gold (PAXG)' : cfg.symbol) + ' | ' + r.name,
    message: [
      'Entry ' + f(plan.entry) + ' (' + plan.orderType + ')',
      'SL ' + f(plan.sl),
      'TP1 ' + f(plan.tp[0]) + '  TP2 ' + f(plan.tp[1]) + '  TP3 ' + f(plan.tp[2]),
      'R:R ' + plan.rr + '  Confidence ' + plan.confidence + '%',
      tf + ' | ' + cfg.trendTimeframe + ' trend ' + htf + ' | ' + fmtMYT(lastT)
    ].join('\n'),
    priority: 4,
    tags: [plan.direction === 'long' ? 'green_circle' : 'red_circle'],
    click: url,
    actions: [{ action: 'view', label: 'Open chart', url: url }]
  };
}

// ---- MT5 EA signal feed: writes signal.json (QM only) when it changed. The workflow commits it to the "signal" branch ----
function publishSignal(auto, c, htf, tf, tfSec, now, lastT) {
  const sc = signalConfig(cfg);
  const file = process.env.SIGNAL_FILE || path.join(root, '.signal-out', 'signal.json');
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { }
  const qm = auto.all.find(r => r.id === 'qm');
  const res = buildSignal(qm, { sc, now, prev, symbol: cfg.symbol, tf, tfSec, htf, htfName: cfg.trendTimeframe, lastT, refPrice: c[c.length - 1].close });
  const s = res.signal;
  console.log('signal: ' + s.status + (s.id ? ' ' + s.id : '') + ' (' + (res.reason || s.reason || '') + ')' + (res.changed ? ' CHANGED' : ' unchanged'));
  if (res.changed) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!DRY) fs.writeFileSync(file, JSON.stringify(s, null, 2) + '\n');
    else console.log('[DRY] signal.json would be:', JSON.stringify(s));
    if (process.env.GITHUB_OUTPUT && !DRY) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'signal_changed=true\n');
  }
}

async function main() {
  const tf = cfg.timeframe, tfSec = TF[tf], now = Math.floor(Date.now() / 1000);
  const c = await candles(tf, 1000);
  const ch = await candles(cfg.trendTimeframe, 500);
  const htf = E.buildContext(ch, { tfSec: TF[cfg.trendTimeframe] }).trend;
  const auto = E.runStrategy('auto', c, { tfSec });
  const lastT = c[c.length - 1].time;
  console.log('source=' + usedSource + ' candles=' + c.length + ' last=' + fmtMYT(lastT) + ' close=' + c[c.length - 1].close + ' ' + cfg.trendTimeframe + 'trend=' + htf + ' atr=' + auto.context.atr);

  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  let state = { sent: {} };
  try { state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { }
  for (const k of Object.keys(state.sent)) if (now - state.sent[k] > 3 * 86400) delete state.sent[k];

  if (TEST) {
    const p = auto.plan;
    const body = p ? message({ id: p.strategy, name: p.strategyName }, p, auto.context, tf, htf, lastT) : { title: 'AI Desk test', message: 'No setup right now.' };
    body.title = 'TEST - alerts connected | ' + body.title;
    body.message = 'This is a test. Live alerts will look like this:\n' + body.message + '\nData: ' + usedSource;
    body.tags = ['white_check_mark'];
    await publish(body);
  }

  const wanted = cfg.strategies === 'all' ? null : new Set(cfg.strategies);
  const atr = auto.context.atr || 1, quiet = inQuiet(now);
  let sent = 0;
  for (const r of auto.all) {
    const p = r.plan;
    const why = [];
    if (wanted && !wanted.has(r.id)) continue;
    if (!p) { console.log('-', r.id, 'no setup'); continue; }
    if (!cfg.statuses.includes(p.status)) why.push('status ' + p.status);
    if (p.confidence < cfg.minConfidence) why.push('conf ' + p.confidence);
    if (cfg.trendFilter && ((htf === 'up' && p.direction === 'short') || (htf === 'down' && p.direction === 'long'))) why.push('against ' + cfg.trendTimeframe + ' trend');
    const key = r.id + '|' + p.direction + '|' + Math.round(p.sl / (atr * 0.5));
    const lastSide = state.sent[r.id + '|' + p.direction];
    if (state.sent[key]) why.push('already sent');
    else if (lastSide && now - lastSide < cfg.cooldownMinutes * 60) why.push('cooldown');
    if (why.length) { console.log('-', r.id, p.direction, p.status, p.confidence + '%', 'skip:', why.join(', ')); continue; }
    if (quiet) { console.log('-', r.id, 'quiet hours'); continue; }
    await publish(message(r, p, auto.context, tf, htf, lastT));
    state.sent[key] = now; state.sent[r.id + '|' + p.direction] = now; sent++;
    console.log('+ SENT', r.id, p.direction, p.entry, p.confidence + '%');
  }
  try { publishSignal(auto, c, htf, tf, tfSec, now, lastT); } catch (e) { console.log('signal: error ' + (e.message || e)); }
  state.lastRun = now; state.source = usedSource;
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
  console.log('done, sent ' + sent);
}
main().catch(e => { console.error(e.message || e); process.exit(1); });
