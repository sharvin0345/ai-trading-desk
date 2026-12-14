/* AI Trading Desk - app controller */
(function () {
  'use strict';
  var E = window.Engine, D = window.Data;
  var $ = function (id) { return document.getElementById(id); };
  var LS = 'atd_settings_v1', PREF = 'atd_prefs_v1';
  var PROVIDERS = {
    xai: { base: 'https://api.x.ai/v1', model: 'grok-4-latest' },
    openrouter: { base: 'https://openrouter.ai/api/v1', model: 'x-ai/grok-4' },
    openai: { base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    custom: { base: '', model: '' }
  };
  function load(k, d) { try { return Object.assign({}, d, JSON.parse(localStorage.getItem(k) || '{}')); } catch (e) { return d; } }
  var settings = load(LS, { provider: 'xai', base: PROVIDERS.xai.base, model: PROVIDERS.xai.model, key: '', tdKey: '', balance: 10000, riskPct: 0.5, alertMin: 70 });
  var prefs = load(PREF, { symbol: 'PAXGUSDT', tf: '15m', strategy: 'auto' });
  (function () { // deep link from alerts: ?s=PAXGUSDT&tf=15m&strategy=qmbuy
    try {
      var q = new URLSearchParams(location.search);
      if (q.get('s') && D.SYMBOLS.some(function (x) { return x.id === q.get('s'); })) prefs.symbol = q.get('s');
      if (q.get('tf') && D.TF[q.get('tf')]) prefs.tf = q.get('tf');
      if (q.get('strategy') && (q.get('strategy') === 'auto' || E.STRATEGIES.some(function (x) { return x.id === q.get('strategy'); }))) prefs.strategy = q.get('strategy');
    } catch (e) { }
  })();
  if (!D.TF[prefs.tf]) prefs.tf = '15m';
  var state = { candles: [], drawn: null, analysis: null, unsub: null, history: [], loading: false, busy: false, loadSeq: 0, alerted: {} };
  var view;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function md(s) {
    return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\n)\s*[-*] (.+)/g, '$1&bull; $2').replace(/(^|\n)#{1,4} (.+)/g, '$1<b>$2</b>').replace(/\n/g, '<br>');
  }
  function toast(msg, bad) { var t = $('toast'); t.textContent = msg; t.className = 'toast show' + (bad === 'good' ? ' good' : bad ? ' bad' : ''); clearTimeout(t._h); t._h = setTimeout(function () { t.className = 'toast'; }, 4500); }
  function dp() { return state.candles.length ? E.decimals(state.candles[state.candles.length - 1].close) : 2; }
  function f(v) { return isFinite(v) ? Number(v).toFixed(dp()) : '-'; }
  function tfSec() { return D.TF[prefs.tf].sec; }
  function savePrefs() { localStorage.setItem(PREF, JSON.stringify(prefs)); }

  var SHORT = { auto: 'Auto', sr: 'S/R', sd: 'Supply/Demand', smc: 'SMC', fvg: 'FVG', sweep: 'Sweep', ema: 'EMA', breakout: 'Breakout', fib: 'Fib', rsi: 'RSI Div', qmbuy: 'QM Buy', qmsell: 'QM Sell', qmtr: 'QM TR', trendline: 'Trendline', session: 'Session' };
  var SYMSHORT = { PAXGUSDT: 'GOLD \u00b7 PAXG', BTCUSDT: 'BTC/USDT', ETHUSDT: 'ETH/USDT', SOLUSDT: 'SOL/USDT' };
  function updSym() { var s = D.sym(prefs.symbol); $('symShort').textContent = SYMSHORT[s.id] || s.id; $('symbol').title = s.label; }
  function markChips(id) { Array.prototype.forEach.call($('stratChips').children, function (b) { var on = b.dataset.id === id; b.classList.toggle('on', on); if (on) { var p = b.parentNode; p.scrollLeft = Math.max(0, b.offsetLeft - p.clientWidth / 2 + b.offsetWidth / 2); } }); }
  function showTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (x) { x.classList.toggle('active', x.dataset.tab === name); });
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (x) { x.classList.toggle('active', x.id === 'tab-' + name); });
  }
  function toChart() { if (window.innerWidth < 981) window.scrollTo({ top: 0, behavior: 'smooth' }); }
  function addViewLink(msgEl) { var b = document.createElement('button'); b.type = 'button'; b.className = 'viewchart'; b.textContent = 'View on chart \u2191'; b.onclick = toChart; msgEl.appendChild(b); }

  // ---------- UI setup ----------
  function initControls() {
    var s = $('symbol');
    D.SYMBOLS.forEach(function (x) { var o = document.createElement('option'); o.value = x.id; o.textContent = x.label; s.appendChild(o); });
    s.value = prefs.symbol; updSym();
    s.onchange = function () { prefs.symbol = s.value; savePrefs(); updSym(); loadMarket(); };
    var tfs = $('tfs');
    Object.keys(D.TF).forEach(function (k) {
      var b = document.createElement('button'); b.textContent = k; b.dataset.tf = k; if (k === prefs.tf) b.className = 'on';
      b.onclick = function () { prefs.tf = k; savePrefs(); Array.prototype.forEach.call(tfs.children, function (x) { x.className = x.dataset.tf === k ? 'on' : ''; }); loadMarket(); };
      tfs.appendChild(b);
    });
    var sc = $('stratChips');
    [{ id: 'auto', name: 'Auto' }].concat(E.STRATEGIES).forEach(function (x) {
      var b = document.createElement('button'); b.type = 'button'; b.dataset.id = x.id; b.textContent = SHORT[x.id] || x.name; b.title = x.name;
      b.onclick = function () { prefs.strategy = x.id; savePrefs(); analyze(x.id); showTab('plan'); };
      sc.appendChild(b);
    });
    markChips(prefs.strategy);
    $('analyze').onclick = function () { analyze(prefs.strategy); showTab('plan'); };
    $('exportBtn').onclick = openExport;
    $('settingsBtn').onclick = openSettings;
    $('clearBtn').onclick = function () { view.clear(); state.drawn = null; renderPlan(null); };
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) { b.onclick = function () { showTab(b.dataset.tab); }; });
    var chips = ['Best setup now (auto)', 'SMC order blocks', 'Fair value gaps', 'Liquidity sweep', 'Supply & demand', 'Fib golden zone', 'Session breakout', 'Support resistance', 'EMA pullback', 'RSI divergence', 'Breakout retest'];
    chips.forEach(function (c) { var b = document.createElement('button'); b.type = 'button'; b.textContent = c; b.onclick = function () { $('chatInput').value = 'Draw ' + c.toLowerCase() + ' with entry, SL and TP'; sendChat(); }; $('chips').appendChild(b); });
    $('chatForm').onsubmit = function (e) { e.preventDefault(); sendChat(); };
    $('chatInput').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); sendChat(); } });
    updateMode();
  }
  function updateMode() {
    $('chatMode').innerHTML = settings.key ? 'AI mode: <b>' + esc(settings.model) + '</b> via ' + esc(settings.base.replace(/^https?:\/\//, '')) : 'Built-in mode (no API key) - add a key in <a href="#" id="openSet2">Settings</a> for full AI answers';
    var o = $('openSet2'); if (o) o.onclick = function (e) { e.preventDefault(); openSettings(); };
  }

  // ---------- market ----------
  function hms(t) { var d = new Date((t + 8 * 3600) * 1000); var p = function (x) { return (x < 10 ? '0' : '') + x; }; return p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds()); }
  function setFeed(kind, text) { $('liveDot').className = 'dot ' + (kind || ''); $('feedTxt').textContent = text; }
  function overlay(kind, msg) {
    $('chartLoad').classList.toggle('hide', kind !== 'load'); if (kind === 'load') $('loadTxt').textContent = msg || 'Loading market data';
    $('chartErr').hidden = kind !== 'err'; if (kind === 'err') $('errTxt').textContent = msg || '';
  }
  async function loadMarket() {
    if (state.unsub) { state.unsub(); state.unsub = null; }
    var s = D.sym(prefs.symbol), seq = ++state.loadSeq;
    overlay('load', 'Loading ' + (SYMSHORT[s.id] || s.id) + ' \u00b7 ' + prefs.tf);
    setFeed('warn', 'LOADING'); setStatus(''); state.loading = true;
    $('srcLbl').textContent = (s.src === 'twelve' ? 'Twelve Data' : 'Binance') + ' \u00b7 ' + s.id + (s.id === 'PAXGUSDT' ? ' (XAUUSD proxy)' : '');
    try {
      var c = await D.history(prefs.symbol, prefs.tf, { tdKey: settings.tdKey });
      if (seq !== state.loadSeq) return;
      if (!c.length) throw new Error('No candles returned');
      state.candles = c;
      view.setCandles(c, tfSec(), dp());
      updatePrice(); overlay(null);
      analyze(prefs.strategy, true);
      $('updLbl').textContent = hms(Math.floor(Date.now() / 1000)) + ' MYT'; $('barsLbl').textContent = c.length + ' bars \u00b7 ' + prefs.tf;
      setFeed(s.src === 'twelve' ? 'poll' : 'warn', s.src === 'twelve' ? 'POLLING' : 'CONNECTING');
      state.unsub = D.subscribe(prefs.symbol, prefs.tf, onBar, { tdKey: settings.tdKey, onStatus: function (m) {
        if (seq !== state.loadSeq) return;
        if (m === 'live') setFeed('live', 'LIVE'); else if (/reconnect/.test(m)) setFeed('warn', 'RECONNECTING'); else if (/error/.test(m)) { setFeed('err', 'FEED ERROR'); setStatus(m, true); } else setFeed('poll', 'DELAYED \u00b7 POLL');
      } });
    } catch (e) {
      if (seq !== state.loadSeq) return;
      setFeed('err', 'OFFLINE'); setStatus(e.message, true);
      overlay('err', e.message + (s.src === 'twelve' && !settings.tdKey ? ' Add the key in Settings.' : ''));
      if (s.src === 'twelve' && !settings.tdKey) openSettings();
    } finally { if (seq === state.loadSeq) state.loading = false; }
  }
  function onBar(bar, closed) {
    var isNew = view.updateBar(bar);
    state.candles = view.candles;
    updatePrice();
    $('updLbl').textContent = hms(Math.floor(Date.now() / 1000)) + ' MYT';
    if ((isNew || closed) && state.drawn && state.drawn.source === 'engine' && !state.busy) { var a = analyze(state.drawn.id, true); if (a) checkAlert(a); }
  }
  function alertKey(p) { var atr = (state.analysis && state.analysis.context && state.analysis.context.atr) || 1; return p.strategy + '|' + p.direction + '|' + Math.round(p.sl / (atr * 0.5)); }
  function checkAlert(a) {
    var p = a.plan; if (!p || p.status !== 'active' || p.confidence < (settings.alertMin || 70)) return;
    var k = prefs.symbol + '|' + prefs.tf + '|' + alertKey(p); if (state.alerted[k]) return; state.alerted[k] = Date.now();
    var side = p.direction === 'long' ? 'BUY' : 'SELL', title = side + ' ' + (SYMSHORT[prefs.symbol] || prefs.symbol) + ' \u00b7 ' + (p.strategyName || a.name);
    var body = 'Entry ' + f(p.entry) + '  SL ' + f(p.sl) + '  TP ' + p.tp.map(f).join(' / ') + '  R:R ' + p.rr + '  ' + p.confidence + '%';
    toast(title + ' \u2014 ' + body, 'good');
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        var opts = { body: body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: k, data: { url: location.href } };
        if (navigator.serviceWorker && navigator.serviceWorker.ready) navigator.serviceWorker.ready.then(function (r) { r.showNotification(title, opts); }).catch(function () { new Notification(title, opts); });
        else new Notification(title, opts);
      }
    } catch (e) { }
  }
  function updatePrice() {
    var c = state.candles, n = c.length; if (!n) return;
    var last = c[n - 1], ref = c[Math.max(0, n - 1 - Math.round(86400 / tfSec()))] || c[0], ch = (last.close - ref.open) / ref.open * 100;
    $('price').innerHTML = '<span class="pv">' + f(last.close) + '</span><span class="chg ' + (ch >= 0 ? 'up' : 'dn') + '">' + (ch >= 0 ? '+' : '') + ch.toFixed(2) + '% 24h</span>';
    $('price').title = window.fmtMYT(last.time, true) + ' MYT';
    document.title = f(last.close) + ' \u00b7 ' + (SYMSHORT[prefs.symbol] || prefs.symbol) + ' \u00b7 AI Desk';
  }
  function setStatus(m, bad) { var s = $('status'); s.textContent = m; s.className = bad ? 'bad' : ''; }

  // ---------- analysis ----------
  function analyze(id, quiet) {
    if (state.candles.length < 60) { if (!quiet) toast('Not enough candles yet', true); return null; }
    try {
      var a = E.runStrategy(id || 'auto', state.candles, { tfSec: tfSec() });
      var auto = (!id || id === 'auto') ? a : E.runStrategy('auto', state.candles, { tfSec: tfSec() }); state.list = auto.results; state.best = auto.best;
      state.analysis = a; state.drawn = Object.assign({ source: 'engine' }, a);
      view.draw(a); renderPlan(a);
      return a;
    } catch (e) { toast('Engine error: ' + e.message, true); return null; }
  }
  function lots(p) {
    var s = D.sym(prefs.symbol); if (!p || !s.gold || !isFinite(p.entry) || !isFinite(p.sl)) return null;
    var dist = Math.abs(p.entry - p.sl); if (!dist) return null;
    return (Math.floor(settings.balance * settings.riskPct / 100 / (dist * 100) * 100) / 100).toFixed(2);
  }
  function planHtml(p, title, a) {
    if (!p) return '<div class="plan none"><div class="ph"><span class="side">NO TRADE</span><div class="pmeta"><div class="pname">' + esc(title || '') + '</div><div class="ptype">Waiting for a valid trigger</div></div></div><p class="pbody">No valid setup for this strategy right now. Its zones stay on the chart so you can wait for price to react there.</p>' + (a && a.desc ? '<details class="why"><summary>How this strategy works</summary><p class="muted small">' + esc(a.desc) + '</p></details>' : '') + '</div>';
    var long = p.direction === 'long', risk = Math.abs(p.entry - p.sl), L = lots(p);
    var h = '<div class="plan ' + (long ? 'long' : 'short') + '"><div class="ph"><span class="side">' + (long ? 'BUY' : 'SELL') + '</span><div class="pmeta"><div class="pname">' + esc(title || '') + '</div><div class="ptype">' + esc((p.orderType || '') + ' \u00b7 ' + (p.status || '')) + '</div></div>';
    if (p.confidence != null) h += '<div class="conf"><div class="cv">' + p.confidence + '<span>%</span></div><div class="cbar"><i style="width:' + Math.min(100, p.confidence) + '%"></i></div><div class="cl">' + (a && a.id === 'auto' ? 'AUTO SCORE' : 'CONFIDENCE') + '</div></div>';
    h += '</div><table class="lv"><tr class="e"><th>Entry</th><td>' + f(p.entry) + '</td><td class="r">0R</td></tr><tr class="s"><th>Stop loss</th><td>' + f(p.sl) + '</td><td class="r">-1.0R</td></tr>';
    (p.tp || []).forEach(function (t, i) { var rr = risk ? Math.abs(t - p.entry) / risk : NaN; h += '<tr class="t"><th>TP' + (i + 1) + '</th><td>' + f(t) + '</td><td class="r">' + (isFinite(rr) ? '+' + rr.toFixed(1) + 'R' : '') + '</td></tr>'; });
    h += '</table><div class="kv"><span><label>R:R (TP2)</label><b>' + (p.rr != null ? p.rr : '-') + '</b></span><span><label>Risk</label><b>' + f(risk) + '</b></span><span><label>' + (L ? 'Size ' + settings.riskPct + '%' : 'Status') + '</label><b>' + (L ? L + ' lot' : esc(p.status || '-')) + '</b></span></div>';
    var why = (p.reasons || []).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('');
    var extra = a && a.desc ? '<p class="muted small">' + esc(a.desc) + '</p>' : '';
    if (why || extra) h += '<details class="why"><summary>Why this setup</summary>' + (why ? '<ul>' + why + '</ul>' : '') + extra + '</details>';
    return h + '</div>';
  }
  function legend(a) {
    var el = $('chartLegend'); if (!a) { el.innerHTML = ''; return; }
    var nm = a.source === 'ai' ? 'AI analysis' : (a.plan && a.plan.strategyName) || a.name, p = a.plan;
    el.innerHTML = '<b>' + esc(SYMSHORT[prefs.symbol] || prefs.symbol) + '</b><span>' + prefs.tf + '</span><span class="tag' + (p ? ' ' + p.direction : '') + '">' + esc(nm) + (a.id === 'auto' ? ' \u00b7 AUTO' : '') + (p ? ' \u00b7 ' + (p.direction === 'long' ? 'BUY' : 'SELL') : '') + '</span>';
  }
  function renderPlan(a) {
    legend(a);
    if (!a) { $('planCard').innerHTML = '<div class="plan none"><div class="ph"><span class="side">CLEARED</span><div class="pmeta"><div class="pname">Chart drawings removed</div><div class="ptype">Press Analyze or pick a strategy</div></div></div></div>'; markChips(null); renderStrats(); return; }
    var title = a.source === 'ai' ? 'AI plan' : (a.id === 'auto' ? (a.plan ? a.plan.strategyName + ' (Auto pick)' : 'Auto: no setup') : a.name);
    markChips(a.source === 'ai' ? null : a.id);
    var ctx = a.context;
    var chips = ctx ? '<div class="stats"><span>Trend<b class="' + (ctx.trend === 'up' ? 'up' : ctx.trend === 'down' ? 'dn' : '') + '">' + ctx.trend + '</b></span><span>ATR 14<b>' + ctx.atr + '</b></span><span>RSI 14<b>' + (ctx.rsi == null ? '-' : ctx.rsi) + '</b></span></div>' : '';
    $('planCard').innerHTML = planHtml(a.plan, title, a) + chips + (a.note ? '<p class="muted small note">' + esc(a.note) + '</p>' : '');
    renderStrats();
  }
  function renderStrats() {
    var list = state.list || [];
    if (!list.length) { $('stratList').innerHTML = '<p class="muted small hint">Load a chart to compare strategies.</p>'; return; }
    var cur = state.drawn && state.drawn.source !== 'ai' ? state.drawn.id : null;
    $('stratList').innerHTML = list.map(function (r) {
      var p = r.plan, on = r.id === cur ? ' on' : '', star = r.id === state.best ? '<i class="star" title="Auto pick">\u2605</i>' : '';
      if (!p) return '<button class="srow' + on + '" data-id="' + r.id + '"><span class="sn">' + esc(r.name) + '</span><span class="none">' + esc((r.note || 'no setup').slice(0, 30)) + '</span></button>';
      var l = p.direction === 'long';
      return '<button class="srow' + on + '" data-id="' + r.id + '"><span class="sn">' + star + esc(r.name) + '</span><span class="sd ' + (l ? 'long' : 'short') + '">' + (l ? 'BUY' : 'SELL') + '</span><span class="sc">' + p.confidence + '%</span><span class="sr">' + p.rr + '</span></button>';
    }).join('');
    Array.prototype.forEach.call($('stratList').querySelectorAll('.srow'), function (b) { b.onclick = function () { prefs.strategy = b.dataset.id; savePrefs(); analyze(b.dataset.id); showTab('plan'); toChart(); }; });
  }

  // ---------- chat ----------
  function addMsg(role, html) {
    var d = document.createElement('div'); d.className = 'msg ' + role; d.innerHTML = html; $('chatLog').appendChild(d); $('chatLog').scrollTop = 1e9; return d;
  }
  function planSentence(p) {
    if (!p) return 'No valid setup right now. I drew the zones - wait for price to reach one and show a reaction candle.';
    return '**' + (p.direction === 'long' ? 'BUY' : 'SELL') + '** (' + (p.orderType || p.status) + ')\n- Entry: ' + f(p.entry) + '\n- Stop loss: ' + f(p.sl) + '\n- TP1/TP2/TP3: ' + p.tp.map(f).join(' / ') + '\n- R:R to TP2: ' + p.rr + ' | Confidence: ' + p.confidence + '%\n' + p.reasons.slice(0, 4).map(function (r) { return '- ' + r; }).join('\n');
  }
  function builtinReply(text) {
    var t = text.toLowerCase();
    var id = E.matchStrategy(t);
    if (!id) {
      if (/risk|lot|position size|money management/.test(t)) return { text: '**Risk management**\n- Risk 0.25-1% per trade (0.5% on prop challenges).\n- XAUUSD lots = risk USD / (SL distance USD x 100).\n- Stop for the day after 2 losses or -2%.\n- Move SL to breakeven at TP1 and take partials.\nYour settings: ' + settings.riskPct + '% of $' + settings.balance + '.' };
      if (/news|nfp|cpi|fomc/.test(t)) return { text: '**News rule**\n- No new trades 15-30 min before/after red USD news (CPI, NFP, FOMC, PCE).\n- NFP/CPI are usually 21:30 MYT in winter (20:30 in summer).\n- Pause EAs ~10 min before and resume once the spread is back to normal.' };
      id = 'auto';
    }
    var a = analyze(id);
    if (!a) return { text: 'Could not run the engine - load the chart first.' };
    prefs.strategy = id; savePrefs();
    var head = id === 'auto' ? '**Auto mode** ran all 10 strategies. Best confluence: **' + (a.bestName || 'none') + '**.' : '**' + a.name + '** - ' + a.desc;
    return { drew: true, text: head + '\n\n' + planSentence(a.plan) + '\n\n_Drawn on the chart. Add an AI key in Settings for full explanations._'.replace(/_/g, '') };
  }
  function chartContext(userText) {
    var c = state.candles, n = c.length, s = D.sym(prefs.symbol), d = dp();
    var r = function (v) { return E.round(v, d); };
    var recent = c.slice(-40).map(function (k) { return [window.fmtMYT(k.time, true), r(k.open), r(k.high), r(k.low), r(k.close)]; });
    var hi = Math.max.apply(null, c.slice(-100).map(function (k) { return k.high; })), lo = Math.min.apply(null, c.slice(-100).map(function (k) { return k.low; }));
    var auto = E.runStrategy('auto', c, { tfSec: tfSec() });
    var strategies = auto.all.map(function (x) { return { id: x.id, name: x.name, plan: x.plan ? { direction: x.plan.direction, type: x.plan.orderType, entry: x.plan.entry, sl: x.plan.sl, tp: x.plan.tp, rr: x.plan.rr, confidence: x.plan.confidence, reasons: x.plan.reasons.slice(0, 3) } : null, zones: x.zones.slice(0, 4).map(function (z) { return { from: z.bottom, to: z.top, type: z.type, label: z.label }; }), note: x.note || undefined }; });
    var req = E.matchStrategy(userText);
    return {
      symbol: prefs.symbol, description: s.label, timeframe: prefs.tf, now_MYT: window.fmtMYT(Math.floor(Date.now() / 1000), true),
      last_price: r(c[n - 1].close), atr14: auto.context.atr, rsi14: auto.context.rsi, ema_trend: auto.context.trend,
      range_100_bars: { high: r(hi), low: r(lo) },
      recent_candles_MYT_OHLC: recent,
      requested_strategy: req || null,
      engine_auto_pick: auto.plan ? { strategy: auto.bestName, direction: auto.plan.direction, entry: auto.plan.entry, sl: auto.plan.sl, tp: auto.plan.tp, confidence: auto.plan.confidence, reasons: auto.plan.reasons.slice(0, 6) } : null,
      engine_strategies: strategies
    };
  }
  function parseAIJson(text) {
    var F = String.fromCharCode(96, 96, 96), blocks = [], re = new RegExp(F + '(?:json)?\\s*([\\s\\S]*?)' + F, 'g'), m;
    while ((m = re.exec(text))) blocks.push(m[1]);
    if (!blocks.length) { var i = text.lastIndexOf('{"zones"'); if (i < 0) i = text.lastIndexOf('{ "zones"'); if (i >= 0) blocks.push(text.slice(i)); }
    for (var b = blocks.length - 1; b >= 0; b--) { try { var j = JSON.parse(blocks[b].trim()); if (j && (j.zones || j.plan !== undefined)) return j; } catch (e) { } }
    return null;
  }
  function drawAI(j) {
    var c = state.candles, n = c.length, last = c[n - 1].close, ok = function (v) { return isFinite(v) && Math.abs(v - last) / last < 0.3; };
    var t1 = c[Math.max(0, n - 80)].time;
    var zones = (j.zones || []).filter(function (z) { return ok(+z.from) && ok(+z.to); }).slice(0, 10).map(function (z) {
      return { top: Math.max(+z.from, +z.to), bottom: Math.min(+z.from, +z.to), t1: t1, t2: null, type: String(z.type || 'zone'), label: 'AI: ' + String(z.label || z.type || 'zone').slice(0, 40) };
    });
    var plan = null, p = j.plan;
    if (p && ok(+p.entry)) {
      var dir = /short|sell/i.test(p.direction) ? 'short' : 'long', s = dir === 'long' ? 1 : -1;
      var tp = (Array.isArray(p.tp) ? p.tp : [p.tp]).map(Number).filter(function (t) { return ok(t) && (t - p.entry) * s > 0; }).slice(0, 3);
      var sl = +p.sl, risk = Math.abs(p.entry - sl);
      if (ok(sl) && (p.entry - sl) * s > 0) {
        plan = { direction: dir, entry: +p.entry, sl: sl, tp: tp, rr: tp.length ? Math.round(Math.abs((tp[1] || tp[0]) - p.entry) / risk * 10) / 10 : null, confidence: isFinite(p.confidence) ? Math.min(90, Math.round(p.confidence)) : null, status: 'ai', orderType: 'AI plan', reasons: [String(p.reason || '')].filter(Boolean) };
      }
    }
    var a = { source: 'ai', id: 'ai', name: 'AI analysis', zones: zones, plan: plan, markers: (state.analysis && state.analysis.markers) || [], levels: [] };
    state.drawn = a; view.draw(a); renderPlan(a);
    return a;
  }
  async function callAI(userText) {
    var base = (settings.base || '').replace(/\/+$/, ''), url = base + '/chat/completions';
    var sys = window.KNOWLEDGE;
    var msgs = [{ role: 'system', content: sys }].concat(state.history.slice(-6)).concat([{ role: 'user', content: userText + '\n\nLIVE CHART CONTEXT (JSON):\n' + JSON.stringify(chartContext(userText)) }]);
    var res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + settings.key }, body: JSON.stringify({ model: settings.model, messages: msgs, temperature: 0.3, max_tokens: 1400 }) });
    } catch (e) {
      throw new Error('Could not reach ' + base + ' from the browser. This is usually a CORS block (the provider does not allow direct website calls), a wrong base URL, or no internet. xAI, OpenAI and OpenRouter allow browser calls - check the base URL in Settings, or use built-in mode.');
    }
    var body = await res.text(), j = null; try { j = JSON.parse(body); } catch (e) { }
    if (!res.ok) {
      var msg = (j && (j.error && (j.error.message || j.error) || j.message)) || body.slice(0, 200);
      if (res.status === 401 || res.status === 403) msg = 'API key rejected (' + res.status + '). Check the key in Settings. ' + msg;
      if (res.status === 404) msg = 'Model or URL not found (' + res.status + '). Check the model name "' + settings.model + '". ' + msg;
      if (res.status === 429) msg = 'Rate limit / credits exhausted (429). ' + msg;
      throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
    var content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!content) throw new Error('Empty reply from the model');
    return content;
  }
  async function sendChat() {
    var inp = $('chatInput'), text = inp.value.trim();
    if (!text || state.busy) return;
    if (!state.candles.length) { toast('Chart data not loaded yet', true); return; }
    inp.value = ''; addMsg('user', esc(text));
    if (!settings.key) { var r = builtinReply(text), m0 = addMsg('bot', md(r.text)); if (r.drew) addViewLink(m0); return; }
    state.busy = true; var pending = addMsg('bot', '<span class="dots">Analysing ' + esc(prefs.symbol) + ' ' + prefs.tf + '</span>');
    try {
      var reply = await callAI(text), j = parseAIJson(reply);
      var F = String.fromCharCode(96, 96, 96), clean = reply.replace(new RegExp(F + '(?:json)?[\\s\\S]*?' + F, 'g'), '').trim();
      pending.innerHTML = md(clean || 'Done.');
      if (j) { var a = drawAI(j); pending.innerHTML += '<div class="drawn">Drawn on chart: ' + a.zones.length + ' zone(s)' + (a.plan ? ' + trade plan' : ', no trade') + '</div>'; }
      if (j) addViewLink(pending); else pending.innerHTML += '<div class="drawn muted">(The AI did not return drawable JSON - showing engine analysis instead.)</div>';
      state.history.push({ role: 'user', content: text }, { role: 'assistant', content: reply });
    } catch (e) {
      pending.innerHTML = '<span class="err">' + esc(e.message) + '</span><br><span class="muted small">Falling back to built-in engine:</span>';
      var r2 = builtinReply(text); addMsg('bot', md(r2.text));
    } finally { state.busy = false; }
  }

  // ---------- settings ----------
  function openSettings() {
    var dlg = $('settingsDlg'), topic = (window.ATD_CONFIG && window.ATD_CONFIG.ntfyTopic) || '';
    $('setProvider').value = settings.provider; $('setBase').value = settings.base; $('setModel').value = settings.model;
    $('setKey').value = settings.key; $('setTd').value = settings.tdKey; $('setBal').value = settings.balance; $('setRisk').value = settings.riskPct; $('setAlertMin').value = settings.alertMin || 70;
    $('ntfyTopic').textContent = topic || 'not configured'; $('ntfyLink').href = 'https://ntfy.sh/' + encodeURIComponent(topic);
    $('setProvider').onchange = function () { var p = PROVIDERS[$('setProvider').value]; if (p.base) { $('setBase').value = p.base; $('setModel').value = p.model; } };
    updNotifBtn();
    if (!dlg.open) dlg.showModal();
  }
  function updNotifBtn() {
    var b = $('notifBtn');
    if (!('Notification' in window)) { b.textContent = 'Not supported here'; b.disabled = true; return; }
    b.disabled = Notification.permission === 'denied';
    b.textContent = Notification.permission === 'granted' ? 'Enabled \u2713' : Notification.permission === 'denied' ? 'Blocked in browser' : 'Enable';
  }
  function initSettings() {
    $('setSave').onclick = function (e) {
      e.preventDefault();
      var tdChanged = settings.tdKey !== $('setTd').value.trim();
      settings = { provider: $('setProvider').value, base: $('setBase').value.trim() || PROVIDERS.xai.base, model: $('setModel').value.trim() || PROVIDERS.xai.model, key: $('setKey').value.trim(), tdKey: $('setTd').value.trim(), balance: +$('setBal').value || 10000, riskPct: +$('setRisk').value || 0.5, alertMin: Math.max(40, Math.min(90, +$('setAlertMin').value || 70)) };
      localStorage.setItem(LS, JSON.stringify(settings)); $('settingsDlg').close(); updateMode(); toast('Settings saved on this device', 'good');
      if (tdChanged && D.sym(prefs.symbol).src === 'twelve') loadMarket(); else if (state.drawn) renderPlan(state.drawn);
    };
    $('setClear').onclick = function (e) { e.preventDefault(); settings.key = ''; settings.tdKey = ''; localStorage.setItem(LS, JSON.stringify(settings)); $('setKey').value = ''; $('setTd').value = ''; updateMode(); toast('Keys removed'); };
    $('setClose').onclick = function (e) { e.preventDefault(); $('settingsDlg').close(); };
    $('setX').onclick = function (e) { e.preventDefault(); $('settingsDlg').close(); };
    $('copyTopic').onclick = function (e) { e.preventDefault(); var t = $('ntfyTopic').textContent; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Topic copied', 'good'); }, function () { toast('Copy failed - long-press the topic to copy', true); }); };
    $('notifBtn').onclick = function (e) {
      e.preventDefault();
      if (!('Notification' in window)) return;
      Notification.requestPermission().then(function (p) { updNotifBtn(); if (p === 'granted') toast('Notifications enabled', 'good'); else toast('Notifications not allowed', true); });
    };
  }

  // ---------- export ----------
  function openExport() {
    var a = state.drawn;
    if (!a || !state.candles.length) { toast('Analyze first, then export', true); return; }
    var c = state.candles, s = D.sym(prefs.symbol);
    var code = window.Pine.generate({ symbol: prefs.symbol, label: s.label, tf: prefs.tf, analysis: a, lastTime: c[c.length - 1].time, tfSec: tfSec(), offset: 0 });
    $('pineCode').value = code; $('pineMeta').textContent = code.split('\n').length + ' lines \u00b7 ' + ((a.plan && a.plan.strategyName) || a.name || '') ;
    $('pineNote').textContent = s.id === 'PAXGUSDT' ? 'These levels come from PAXG. If your TradingView chart is XAUUSD (e.g. OANDA/FTMO), compare the current price on both and type the difference into the indicator "Price offset" input.' : '';
    $('exportDlg').showModal();
  }
  function initExport() {
    $('copyPine').onclick = async function (e) {
      e.preventDefault();
      var ta = $('pineCode');
      try { await navigator.clipboard.writeText(ta.value); } catch (err) { ta.select(); document.execCommand('copy'); }
      toast('Pine Script copied - paste it into TradingView Pine Editor', 'good');
    };
    $('closeExport').onclick = function (e) { e.preventDefault(); $('exportDlg').close(); };
    $('exportX').onclick = function (e) { e.preventDefault(); $('exportDlg').close(); };
  }

  // ---------- keyboard, install hint, service worker ----------
  function initKeys() {
    var order = ['auto'].concat(E.STRATEGIES.map(function (x) { return x.id; })), tfk = Object.keys(D.TF);
    function pick(id) { prefs.strategy = id; savePrefs(); analyze(id); showTab('plan'); }
    $('helpBtn').onclick = function () { $('helpDlg').showModal(); };
    document.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var t = e.target, tag = t && t.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
      if (document.querySelector('dialog[open]')) return;
      var k = e.key, hit = true;
      if (k >= '1' && k <= '6') { var b = $('tfs').querySelector('button[data-tf="' + tfk[+k - 1] + '"]'); if (b) b.click(); }
      else if (k === '0') pick('auto');
      else if (k === ']' || k === '[') { var i = order.indexOf(prefs.strategy); i = (i + (k === ']' ? 1 : -1) + order.length) % order.length; pick(order[i]); }
      else if (k === 'a' || k === 'A') { analyze(prefs.strategy); showTab('plan'); }
      else if (k === 'e' || k === 'E') openExport();
      else if (k === 'c' || k === 'C') $('clearBtn').click();
      else if (k === 's' || k === 'S') openSettings();
      else if (k === 'p' || k === 'P') showTab('plan');
      else if (k === 'l' || k === 'L') showTab('strats');
      else if (k === 'm' || k === 'M') showTab('chat');
      else if (k === '/') { showTab('chat'); $('chatInput').focus(); }
      else if (k === '?') $('helpDlg').showModal();
      else hit = false;
      if (hit) e.preventDefault();
    });
  }
  function initInstall() {
    var ua = navigator.userAgent || '', ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var safari = /safari/i.test(ua) && !/crios|fxios|edgios|opios/i.test(ua);
    var standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    if (ios && safari && !standalone && !localStorage.getItem('atd_ios_hint')) setTimeout(function () { $('iosHint').hidden = false; }, 1800);
    $('iosHintX').onclick = function () { $('iosHint').hidden = true; localStorage.setItem('atd_ios_hint', '1'); };
    if ('serviceWorker' in navigator && location.protocol !== 'file:') window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { }); });
  }

  // ---------- boot ----------
  window.addEventListener('DOMContentLoaded', function () {
    if (!window.LightweightCharts) { document.body.insertAdjacentHTML('afterbegin', '<div class="fatal">Chart library failed to load - check your connection and reload.</div>'); return; }
    view = new window.ChartView($('chart'));
    initControls(); initSettings(); initExport(); initKeys(); initInstall();
    $('retryBtn').onclick = function () { loadMarket(); };
    window.addEventListener('online', function () { if (!state.candles.length || $('chartErr').hidden === false) loadMarket(); });
    addMsg('bot', md('Ask for a setup such as **"QM buy on gold"**, **"SMC order blocks"** or **"best trade now"**. I draw one strategy at a time with entry, SL and TP.'));
    loadMarket();
  });
  window.ATD = { showTab: showTab, state: state, analyze: analyze, parseAIJson: parseAIJson, drawAI: drawAI, builtinReply: builtinReply, chartContext: chartContext };
})();
