/* AI Trading Desk - app controller */
(function () {
  'use strict';
  var E = window.Engine, D = window.Data;
  var $ = function (id) { return document.getElementById(id); };
  var LS = 'atd_settings_v1', PREF = 'atd_prefs_v1';
  var PROVIDERS = {
    gemini: { label: 'Google Gemini (free key)', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite', models: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'], keyUrl: 'https://aistudio.google.com/apikey', keyLabel: 'Get a free Gemini key', ph: 'AIza...' },
    groq: { label: 'Groq (free key)', base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b'], keyUrl: 'https://console.groq.com/keys', keyLabel: 'Get a free Groq key', ph: 'gsk_...' },
    openrouter: { label: 'OpenRouter (free models)', base: 'https://openrouter.ai/api/v1', model: 'openrouter/free', models: ['openrouter/free', 'google/gemma-4-31b-it:free', 'z-ai/glm-5.3:free'], keyUrl: 'https://openrouter.ai/keys', keyLabel: 'Get an OpenRouter key', ph: 'sk-or-...' },
    xai: { label: 'xAI (Grok)', base: 'https://api.x.ai/v1', model: 'grok-4-latest', models: ['grok-4-latest'], keyUrl: 'https://console.x.ai', keyLabel: 'Open xAI console', ph: 'xai-...' },
    openai: { label: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', models: ['gpt-4o-mini', 'gpt-4o'], keyUrl: 'https://platform.openai.com/api-keys', keyLabel: 'Open OpenAI keys', ph: 'sk-...' },
    custom: { label: 'Custom OpenAI-compatible', base: '', model: '', models: [], keyUrl: '', keyLabel: '', ph: 'API key' }
  };
  function load(k, d) { try { return Object.assign({}, d, JSON.parse(localStorage.getItem(k) || '{}')); } catch (e) { return d; } }
  var settings = load(LS, { provider: 'gemini', base: PROVIDERS.gemini.base, model: PROVIDERS.gemini.model, key: '', tdKey: '', balance: 10000, riskPct: 0.5, alertMin: 70, pk: null });
  if (!PROVIDERS[settings.provider]) settings.provider = 'gemini';
  if (!settings.pk) { settings.pk = {}; if (settings.key) settings.pk[settings.provider] = { key: settings.key, base: settings.base, model: settings.model }; }
  if (!settings.key && settings.provider === 'xai' && !(settings.pk.xai && settings.pk.xai.key)) { settings.provider = 'gemini'; settings.base = PROVIDERS.gemini.base; settings.model = PROVIDERS.gemini.model; }
  var prefs = load(PREF, { symbol: 'PAXGUSDT', tf: '15m', strategy: 'auto' });
  (function () { // deep link from alerts: ?s=PAXGUSDT&tf=15m&strategy=qm
    try {
      var q = new URLSearchParams(location.search);
      if (q.get('s') && D.SYMBOLS.some(function (x) { return x.id === q.get('s'); })) prefs.symbol = q.get('s');
      if (q.get('tf') && D.TF[q.get('tf')]) prefs.tf = q.get('tf');
      if (q.get('strategy') && (q.get('strategy') === 'auto' || E.STRATEGIES.some(function (x) { return x.id === q.get('strategy'); }))) prefs.strategy = q.get('strategy');
    } catch (e) { }
  })();
  if (!D.TF[prefs.tf]) prefs.tf = '15m';
  if (prefs.strategy !== 'auto' && !E.STRATEGIES.some(function (x) { return x.id === prefs.strategy; })) prefs.strategy = 'auto'; // old saved ids (fvg, qmbuy, ...) were removed
  var state = { candles: [], drawn: null, analysis: null, unsub: null, loading: false, busy: false, loadSeq: 0, alerted: {}, abort: null, tipN: 0 };
  var view;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function md(s) {
    return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\n)\s*[-*] (.+)/g, '$1&bull; $2').replace(/(^|\n)#{1,4} (.+)/g, '$1<b>$2</b>').replace(/\n/g, '<br>');
  }
  window.ATD_toast = function (m, b) { toast(m, b ? true : undefined); };
  function toast(msg, bad) { var t = $('toast'); t.textContent = msg; t.className = 'toast show' + (bad === 'good' ? ' good' : bad ? ' bad' : ''); clearTimeout(t._h); t._h = setTimeout(function () { t.className = 'toast'; }, 4500); }
  function dp() { return state.candles.length ? E.decimals(state.candles[state.candles.length - 1].close) : 2; }
  function f(v) { return isFinite(v) ? Number(v).toFixed(dp()) : '-'; }
  function tfSec() { return D.TF[prefs.tf].sec; }
  function savePrefs() { localStorage.setItem(PREF, JSON.stringify(prefs)); }

  var SHORT = { auto: 'Auto', qm: 'QM', smc: 'SMC', sr: 'S/R', sd: 'Supply/Demand' };
  var SYMSHORT = { PAXGUSDT: 'GOLD \u00b7 PAXG', BTCUSDT: 'BTC/USDT', ETHUSDT: 'ETH/USDT', SOLUSDT: 'SOL/USDT' };
  function updSym() { var s = D.sym(prefs.symbol); $('symShort').textContent = SYMSHORT[s.id] || s.id; $('symbol').title = s.label; }
  function markChips(id) { Array.prototype.forEach.call($('stratChips').children, function (b) { var on = b.dataset.id === id; b.classList.toggle('on', on); if (on) { var p = b.parentNode; p.scrollLeft = Math.max(0, b.offsetLeft - p.clientWidth / 2 + b.offsetWidth / 2); } }); }
  function showTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (x) { x.classList.toggle('active', x.dataset.tab === name); });
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (x) { x.classList.toggle('active', x.id === 'tab-' + name); });
    if (name === 'auto') { if (window.AUTO) window.AUTO.refresh(); if (window.BOT) window.BOT.refresh(); }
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
    var chips = [['Best setup now', 'What is the best setup right now?'], ['QM', 'Draw QM'], ['SMC order blocks', 'Draw SMC order blocks with entry, SL and TP'], ['Support & resistance', 'Draw support and resistance'], ['Supply & demand', 'Draw supply and demand'], ['What is QM?', 'What is QM and how does the desk trade it?'], ['Best time to trade gold', 'What is the best time to trade gold in MYT?'], ['Lot size', 'How do I size my lot?']];
    chips.forEach(function (c) { var b = document.createElement('button'); b.type = 'button'; b.textContent = c[0]; b.onclick = function () { sendChat(c[1]); }; $('chips').appendChild(b); });
    $('chatForm').onsubmit = function (e) { e.preventDefault(); if (state.busy) { if (state.abort) state.abort.abort(); return; } sendChat(); };
    $('chatInput').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); if (!state.busy) sendChat(); } });
    $('chatInput').addEventListener('input', function () { var t = this; t.style.height = 'auto'; t.style.height = Math.min(120, t.scrollHeight) + 'px'; });
    $('chatClear').onclick = function () { if (state.busy && state.abort) state.abort.abort(); chatStore = []; saveChat(); $('chatLog').innerHTML = ''; showWelcome(); toast('Chat cleared'); };
    updateMode();
  }
  function updateMode() {
    var P = PROVIDERS[settings.provider] || PROVIDERS.custom;
    $('chatMode').innerHTML = settings.key ? '<i class="dot live"></i><b>AI</b> &middot; ' + esc(P.label.replace(/ \(.*/, '')) + ' &middot; ' + esc(settings.model) : '<i class="dot"></i><b>BUILT-IN</b> &middot; <a href="#" id="openSet2">add free Gemini key</a>';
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
    var nm = (a.source === 'ai' && !a.aiStrategy) ? 'AI analysis' : (a.plan && a.plan.strategyName) || a.name, p = a.plan;
    el.innerHTML = '<b>' + esc(SYMSHORT[prefs.symbol] || prefs.symbol) + '</b><span>' + prefs.tf + '</span><span class="tag' + (p ? ' ' + p.direction : '') + '">' + esc(nm) + (a.id === 'auto' ? ' \u00b7 AUTO' : '') + (p ? ' \u00b7 ' + (p.direction === 'long' ? 'BUY' : 'SELL') : '') + '</span>';
  }
  function renderPlan(a) {
    legend(a);
    if (!a) { $('planCard').innerHTML = '<div class="plan none"><div class="ph"><span class="side">CLEARED</span><div class="pmeta"><div class="pname">Chart drawings removed</div><div class="ptype">Press Analyze or pick a strategy</div></div></div></div>'; markChips(null); renderStrats(); return; }
    var title = a.source === 'ai' ? (a.name + ' \u00b7 AI plan') : (a.id === 'auto' ? (a.plan ? a.plan.strategyName + ' (Auto pick)' : 'Auto: no setup') : a.name);
    markChips(a.source === 'ai' && !a.aiStrategy ? null : (a.aiStrategy && a.id === 'auto' ? 'auto' : a.id));
    var ctx = a.context;
    var chips = ctx ? '<div class="stats"><span>Trend<b class="' + (ctx.trend === 'up' ? 'up' : ctx.trend === 'down' ? 'dn' : '') + '">' + ctx.trend + '</b></span><span>ATR 14<b>' + ctx.atr + '</b></span><span>RSI 14<b>' + (ctx.rsi == null ? '-' : ctx.rsi) + '</b></span></div>' : '';
    $('planCard').innerHTML = planHtml(a.plan, title, a) + chips + (a.note ? '<p class="muted small note">' + esc(a.note) + '</p>' : '');
    renderStrats();
  }
  function renderStrats() {
    var list = state.list || [];
    if (!list.length) { $('stratList').innerHTML = '<p class="muted small hint">Load a chart to compare strategies.</p>'; return; }
    var cur = state.drawn && (state.drawn.source !== 'ai' || state.drawn.aiStrategy) ? (state.drawn.aiStrategy && state.drawn.id === 'auto' ? state.drawn.aiStrategy : state.drawn.id) : null;
    $('stratList').innerHTML = list.map(function (r) {
      var p = r.plan, on = r.id === cur ? ' on' : '', star = r.id === state.best ? '<i class="star" title="Auto pick">\u2605</i>' : '';
      if (!p) return '<button class="srow' + on + '" data-id="' + r.id + '"><span class="sn">' + esc(r.name) + '</span><span class="none">' + esc((r.note || 'no setup').slice(0, 30)) + '</span></button>';
      var l = p.direction === 'long';
      return '<button class="srow' + on + '" data-id="' + r.id + '"><span class="sn">' + star + esc(r.name) + '</span><span class="sd ' + (l ? 'long' : 'short') + '">' + (l ? 'BUY' : 'SELL') + '</span><span class="sc">' + p.confidence + '%</span><span class="sr">' + p.rr + '</span></button>';
    }).join('');
    Array.prototype.forEach.call($('stratList').querySelectorAll('.srow'), function (b) { b.onclick = function () { prefs.strategy = b.dataset.id; savePrefs(); analyze(b.dataset.id); showTab('plan'); toChart(); }; });
  }

  // ---------- chat ----------
  var CHAT_LS = 'atd_chat_v1', chatStore = [];
  try { chatStore = JSON.parse(localStorage.getItem(CHAT_LS) || '[]'); if (!Array.isArray(chatStore)) chatStore = []; } catch (e) { chatStore = []; }
  function saveChat() { try { chatStore = chatStore.slice(-80); localStorage.setItem(CHAT_LS, JSON.stringify(chatStore)); } catch (e) { } }
  function inline(s) {
    return s.replace(/\x60([^\x60\n]+)\x60/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>')
      .replace(/(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  }
  function md(src) {
    var F = String.fromCharCode(96, 96, 96), blocks = [];
    src = String(src == null ? '' : src);
    if ((src.split(F).length - 1) % 2 === 1) src += '\n' + F;
    src = src.replace(new RegExp(F + '[a-zA-Z]*\\n?([\\s\\S]*?)' + F, 'g'), function (_, c) { blocks.push(c.replace(/\n$/, '')); return '\u0000B' + (blocks.length - 1) + '\u0000'; });
    var lines = esc(src).split('\n'), out = [], list = null, tbl = null;
    function close() { if (list) { out.push('</' + list + '>'); list = null; } if (tbl) { out.push('</tbody></table></div>'); tbl = null; } }
    lines.forEach(function (ln) {
      var m;
      if (/^\s*\|.*\|\s*$/.test(ln)) {
        if (/^\s*\|?[\s:|-]+\|?\s*$/.test(ln) && /-/.test(ln)) return;
        var cells = ln.trim().replace(/^\||\|$/g, '').split('|');
        if (!tbl) { close(); tbl = 1; out.push('<div class="tw"><table><thead><tr>' + cells.map(function (c) { return '<th>' + inline(c.trim()) + '</th>'; }).join('') + '</tr></thead><tbody>'); }
        else out.push('<tr>' + cells.map(function (c) { return '<td>' + inline(c.trim()) + '</td>'; }).join('') + '</tr>');
        return;
      }
      if (tbl) close();
      if ((m = ln.match(/^\s*[-*\u2022] +(.+)/))) { if (list !== 'ul') { close(); list = 'ul'; out.push('<ul>'); } out.push('<li>' + inline(m[1]) + '</li>'); return; }
      if ((m = ln.match(/^\s*\d+[.)] +(.+)/))) { if (list !== 'ol') { close(); list = 'ol'; out.push('<ol>'); } out.push('<li>' + inline(m[1]) + '</li>'); return; }
      close();
      if ((m = ln.match(/^#{1,4} +(.+)/))) { out.push('<h5>' + inline(m[1]) + '</h5>'); return; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(ln)) { out.push('<hr>'); return; }
      if (!ln.trim()) { out.push('<div class="gap"></div>'); return; }
      out.push('<p>' + inline(ln) + '</p>');
    });
    close();
    return out.join('').replace(/\u0000B(\d+)\u0000/g, function (_, i) { return '<pre><code>' + esc(blocks[+i]) + '</code></pre>'; }).replace(/(<div class="gap"><\/div>)+/g, '<div class="gap"></div>');
  }
  var DOTS = '<span class="typing"><i></i><i></i><i></i></span>';
  function pinned() { var l = $('chatLog'); return l.scrollHeight - l.scrollTop - l.clientHeight < 80; }
  function toBottom(force) { var l = $('chatLog'); if (force || pinned()) l.scrollTop = l.scrollHeight; }
  function newMsg(role) {
    var d = document.createElement('div'); d.className = 'msg ' + role; d.innerHTML = '<div class="mb"></div>'; $('chatLog').appendChild(d); return d;
  }
  function setBody(el, html, force) { el.querySelector('.mb').innerHTML = html; toBottom(force); }
  function addActions(el, raw, drawnLabel) {
    var old = el.querySelector('.macts'); if (old) old.remove();
    var a = document.createElement('div'); a.className = 'macts';
    if (drawnLabel) { var d = document.createElement('span'); d.className = 'drawn'; d.textContent = 'Drawn: ' + drawnLabel; a.appendChild(d); var v = document.createElement('button'); v.type = 'button'; v.className = 'viewchart'; v.textContent = 'View chart \u2191'; v.onclick = toChart; a.appendChild(v); }
    var c = document.createElement('button'); c.type = 'button'; c.className = 'mcopy'; c.textContent = 'Copy';
    c.onclick = function () { var t = raw; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { c.textContent = 'Copied'; setTimeout(function () { c.textContent = 'Copy'; }, 1400); }, function () { toast('Copy failed', true); }); };
    a.appendChild(c); el.appendChild(a);
  }
  function renderStored(m) {
    var el = newMsg(m.r === 'u' ? 'user' : 'bot');
    setBody(el, m.r === 'u' ? '<p>' + esc(m.t).replace(/\n/g, '<br>') + '</p>' : md(m.t), true);
    if (m.r === 'b') addActions(el, m.t, m.d || null);
    return el;
  }
  function showWelcome() {
    var el = newMsg('bot'); el.classList.add('welcome');
    setBody(el, md(settings.key
      ? 'Ask me anything: how a strategy works, whether to trade now, risk, psychology. When you want a setup on the chart, just say so, for example **"draw QM"**, **"SMC order blocks"** or **"best trade now"**. I draw one strategy at a time.'
      : 'Built-in mode: I answer common questions (SMC, QM, supply/demand, risk, gold sessions in MYT) and draw a setup when you ask, for example **"draw QM"** or **"best setup now"**. For a free-flowing conversation add a Gemini key in Settings.'), true);
  }
  function restoreChat() { if (!chatStore.length) { showWelcome(); return; } chatStore.forEach(renderStored); toBottom(true); }
  function pushStore(r, t, d) { chatStore.push({ r: r, t: t, d: d || null, ts: Date.now() }); saveChat(); }
  function shortName(id) { return SHORT[id] || id; }
  function marketCtx() {
    if (!state.candles.length) return null;
    var a = state.analysis && state.analysis.context ? state.analysis : null, auto = state.list ? state.list.filter(function (r) { return r.id === state.best; })[0] : null;
    var last = state.candles[state.candles.length - 1];
    return { name: SYMSHORT[prefs.symbol] || prefs.symbol, tf: prefs.tf, price: f(last.close), trend: a ? a.context.trend : 'n/a', rsi: a ? a.context.rsi : '-', atr: a ? a.context.atr : '-', pick: auto ? auto.name : null, pickId: auto ? auto.id : null, pickShort: auto ? shortName(auto.id) : '' };
  }
  function planSentence(p, name) {
    if (!p) return 'No valid trade from **' + name + '** right now. The zones are drawn so you can see where to wait for a reaction.';
    return '**' + name + ': ' + (p.direction === 'long' ? 'BUY' : 'SELL') + '** (' + (p.orderType || p.status) + ')\n- Entry ' + f(p.entry) + '\n- Stop loss ' + f(p.sl) + '\n- TP1 / TP2 / TP3: ' + p.tp.map(f).join(' / ') + '\n- R:R to TP2 ' + p.rr + ' | confidence ' + p.confidence + '%\n- ' + p.reasons.slice(0, 3).join('\n- ');
  }
  function builtinReply(text) {
    var id = E.matchStrategy(text);
    var r = window.FAQ.route(text, id, { balance: settings.balance, riskPct: settings.riskPct, strategies: E.STRATEGIES, market: marketCtx(), shortName: shortName });
    if (r.kind === 'setup') {
      var a = analyze(r.id);
      if (!a) return { text: 'Chart data is not loaded yet. Try again in a moment.' };
      prefs.strategy = r.id; savePrefs();
      var nm = r.id === 'auto' ? (a.plan ? a.plan.strategyName + ' (Auto pick)' : 'Auto') : a.name;
      var qmNote = '', gone = text.toLowerCase().match(/\b(fvg|fair value|liquidity sweep|sweep|fib\w*|ema|rsi|divergence|breakout|retest|trend ?line|session breakout)\b/);
      if (gone && r.id === 'auto') qmNote = '\n\nNote: "' + gone[1] + '" is not a desk strategy. The desk draws QM, SMC, S/R and S/D, so I ran Auto across those.';
      if (r.id === 'qm' || (a.plan && a.plan.qmType)) { var want = /\b(buy|bullish|long)\b/.test(text.toLowerCase()) ? 'buy' : /\b(sell|bearish|short)\b/.test(text.toLowerCase()) ? 'sell' : null; var got = a.plan && a.plan.qmType; if (want && got && ((want === 'buy') !== (a.plan.direction === 'long'))) qmNote = '\n\nNote: QM picks the single best current pattern (Buy, Sell or TR flip). Right now that is a ' + (a.plan.direction === 'long' ? 'buy' : 'sell') + ', not a ' + want + '.'; }
      return { drew: nm, text: planSentence(a.plan, nm) + qmNote + '\n\n' + (r.id === 'auto' ? 'Auto ranked QM, SMC, S/R and S/D and drew only the winner.' : esc(a.desc)) + (a.note && !a.plan ? '\n' + esc(a.note) : '') + tipLine() };
    }
    return { text: r.text };
  }
  function tipLine() { state.tipN++; return (state.tipN === 1 || state.tipN % 4 === 0) ? '\n\nTip: add a free Gemini key in Settings for full conversation.' : ''; }

  function chartContext(userText) {
    var c = state.candles, n = c.length, s = D.sym(prefs.symbol), d = dp();
    var r = function (v) { return E.round(v, d); };
    var recent = c.slice(-30).map(function (k) { return [window.fmtMYT(k.time, true), r(k.open), r(k.high), r(k.low), r(k.close)]; });
    var hi = Math.max.apply(null, c.slice(-100).map(function (k) { return k.high; })), lo = Math.min.apply(null, c.slice(-100).map(function (k) { return k.low; }));
    var auto = E.runStrategy('auto', c, { tfSec: tfSec() });
    var strategies = auto.all.map(function (x) { return { id: x.id, name: x.name, plan: x.plan ? { direction: x.plan.direction, type: x.plan.orderType, entry: x.plan.entry, sl: x.plan.sl, tp: x.plan.tp, rr: x.plan.rr, confidence: x.plan.confidence, reasons: x.plan.reasons.slice(0, 2) } : null, zones: x.zones.slice(0, 3).map(function (z) { return { from: z.bottom, to: z.top, type: z.type, label: z.label }; }), note: x.note || undefined }; });
    return {
      symbol: prefs.symbol, description: s.label, timeframe: prefs.tf, now_MYT: window.fmtMYT(Math.floor(Date.now() / 1000), true),
      last_price: r(c[n - 1].close), atr14: auto.context.atr, rsi14: auto.context.rsi, ema_trend: auto.context.trend,
      range_100_bars: { high: r(hi), low: r(lo) }, selected_strategy_on_chart: prefs.strategy,
      user_account: { balance: settings.balance, risk_pct: settings.riskPct },
      engine_auto_pick: auto.plan ? { id: auto.plan.strategy, name: auto.plan.strategyName, direction: auto.plan.direction, entry: auto.plan.entry, sl: auto.plan.sl, tp: auto.plan.tp, score: auto.plan.confidence } : null,
      engine_strategies: strategies,
      recent_candles_MYT_OHLC: recent
    };
  }
  function systemPrompt(userText) {
    var ids = E.STRATEGIES.map(function (x) { return x.id + ' = ' + x.name; }).join('; ') + '; auto = best-confluence pick';
    return window.KNOWLEDGE + '\n\n== STRATEGY IDS ==\n' + ids + '\n\n== LIVE CHART CONTEXT (JSON, refreshed on every message) ==\n' + JSON.stringify(chartContext(userText));
  }
  function aiHistory() {
    var out = [], budget = 9000;
    for (var i = chatStore.length - 1; i >= 0 && out.length < 20; i--) {
      var m = chatStore[i], role = m.r === 'u' ? 'user' : 'assistant', content = m.t + (m.d ? '\n[drew ' + m.d + ' on the chart]' : '');
      budget -= content.length; if (budget < 0 && out.length >= 2) break;
      out.unshift({ role: role, content: content.slice(0, 4000) });
    }
    while (out.length && out[0].role !== 'user') out.shift();
    return out;
  }
  function parseAIJson(text) {
    var F = String.fromCharCode(96, 96, 96), blocks = [], re = new RegExp(F + '(?:json)?\\s*([\\s\\S]*?)' + F, 'g'), m;
    while ((m = re.exec(text))) blocks.push(m[1]);
    if (!blocks.length) { var i = text.search(/\{\s*"(strategy|zones|plan)"/); if (i >= 0) blocks.push(text.slice(i)); }
    for (var b = blocks.length - 1; b >= 0; b--) { try { var j = JSON.parse(blocks[b].trim()); if (j && (j.zones || j.plan !== undefined || j.strategy)) return j; } catch (e) { } }
    return null;
  }
  function stripJson(text, partial) {
    var F = String.fromCharCode(96, 96, 96), t = text.replace(new RegExp(F + '(?:json)?[\\s\\S]*?' + F, 'g'), '');
    if (partial) { var i = t.indexOf(F + 'json'); if (i < 0) i = t.indexOf(F); if (i >= 0) t = t.slice(0, i); var k = t.search(/\{\s*"strategy"/); if (k >= 0) t = t.slice(0, k); }
    else { var k2 = t.search(/\{\s*"(strategy|zones|plan)"[\s\S]*$/); if (k2 >= 0 && /"plan"|"zones"/.test(t.slice(k2))) t = t.slice(0, k2); }
    return t.trim();
  }
  function aiPlan(p, id, name) {
    var c = state.candles, last = c[c.length - 1].close, ok = function (v) { return isFinite(v) && Math.abs(v - last) / last < 0.3; };
    if (!p || !ok(+p.entry)) return null;
    var dir = /short|sell/i.test(p.direction) ? 'short' : 'long', s = dir === 'long' ? 1 : -1, entry = +p.entry, sl = +p.sl;
    var tp = (Array.isArray(p.tp) ? p.tp : [p.tp]).map(Number).filter(function (t) { return ok(t) && (t - entry) * s > 0; }).slice(0, 3);
    if (!ok(sl) || (entry - sl) * s <= 0 || !tp.length) return null;
    var risk = Math.abs(entry - sl);
    return { direction: dir, entry: entry, sl: sl, tp: tp, rr: Math.round(Math.abs((tp[1] || tp[0]) - entry) / risk * 10) / 10, confidence: isFinite(p.confidence) ? Math.min(90, Math.round(p.confidence)) : null, status: 'ai', orderType: dir === 'long' ? 'AI plan (buy)' : 'AI plan (sell)', reasons: [String(p.reason || 'AI analysis')], strategy: id || 'ai', strategyName: name || 'AI analysis' };
  }
  // draws exactly one strategy. Returns a label or null.
  function drawAI(j, userText) {
    var id = j.strategy && (j.strategy === 'auto' || E.STRATEGIES.some(function (x) { return x.id === j.strategy; })) ? j.strategy : (E.matchStrategy(userText || '') || null);
    var a;
    if (id) {
      var base = E.runStrategy(id, state.candles, { tfSec: tfSec() });
      var pid = id === 'auto' ? (base.best || 'auto') : id, pname = id === 'auto' ? (base.bestName || 'Auto') : base.name;
      var plan = j.plan === null ? null : aiPlan(j.plan, pid, pname);
      if (j.plan !== null && !plan) plan = base.plan;      // AI numbers invalid: keep the engine plan for this same strategy
      a = Object.assign({}, base, { plan: plan, source: 'ai', aiStrategy: pid, name: pname });
      if (!a.zones.length && Array.isArray(j.zones)) a.zones = aiZones(j.zones, 3);
      prefs.strategy = id; savePrefs();
    } else {
      var p2 = j.plan === null ? null : aiPlan(j.plan, 'ai', 'AI analysis');
      a = { source: 'ai', id: 'ai', name: 'AI analysis', zones: aiZones(j.zones || [], 6), plan: p2, markers: [], levels: [], lines: [] };
    }
    if (!a.zones.length && !a.plan && !a.lines.length) return null;
    state.drawn = a; view.draw(a); renderPlan(a);
    return (a.name || 'AI') + (a.plan ? ' ' + (a.plan.direction === 'long' ? 'BUY' : 'SELL') : ' (no trade)');
  }
  function aiZones(zs, max) {
    var c = state.candles, last = c[c.length - 1].close, t1 = c[Math.max(0, c.length - 80)].time;
    return zs.filter(function (z) { var a = +z.from, b = +z.to; return isFinite(a) && isFinite(b) && Math.abs(a - last) / last < 0.3 && Math.abs(b - last) / last < 0.3; }).slice(0, max).map(function (z) {
      return { top: Math.max(+z.from, +z.to), bottom: Math.min(+z.from, +z.to), t1: t1, t2: null, type: String(z.type || 'zone'), label: String(z.label || z.type || 'zone').slice(0, 28) };
    });
  }

  function aiError(res, body, j) {
    var m = (j && (j.error && (j.error.message || j.error) || j.message)) || (Array.isArray(j) && j[0] && j[0].error && j[0].error.message) || String(body).slice(0, 220);
    if (typeof m !== 'string') m = JSON.stringify(m);
    var P = PROVIDERS[settings.provider] || PROVIDERS.custom;
    if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(m))) m = 'API key rejected (' + res.status + '). Check the ' + P.label.replace(/ \(.*/, '') + ' key in Settings. ' + m;
    else if (res.status === 404) m = 'Model or URL not found (404). Check the model name "' + settings.model + '" in Settings. ' + m;
    else if (res.status === 429) m = 'Rate limit or free quota reached (429). Wait a minute, or switch provider or model in Settings. ' + m;
    return new Error(m);
  }
  async function callModel(msgs, opts) {
    opts = opts || {};
    var base = (settings.base || '').replace(/\/+$/, ''), url = base + '/chat/completions', res;
    var payload = { model: settings.model, messages: msgs, temperature: 0.5, max_tokens: opts.maxTokens || 2400, stream: !!opts.onDelta };
    try { res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + settings.key }, body: JSON.stringify(payload), signal: opts.signal }); }
    catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw new Error('Could not reach ' + (base || 'the API') + ' from the browser. Causes: no internet, a wrong Base URL, or a provider without browser (CORS) access. Gemini, Groq, OpenRouter, xAI and OpenAI all allow browser calls.');
    }
    if (!res.ok) { var body = await res.text(), j = null; try { j = JSON.parse(body); } catch (e) { } throw aiError(res, body, j); }
    var ctype = res.headers.get('content-type') || '';
    if (opts.onDelta && res.body && /event-stream/.test(ctype)) {
      var reader = res.body.getReader(), dec = new TextDecoder('utf-8'), buf = '', acc = '';
      while (true) {
        var chunk = await reader.read(); if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        var parts = buf.split(/\r?\n/); buf = parts.pop();
        for (var i = 0; i < parts.length; i++) {
          var line = parts[i].trim(); if (line.indexOf('data:') !== 0) continue;
          var data = line.slice(5).trim(); if (!data || data === '[DONE]') continue;
          try { var o = JSON.parse(data), dl = o.choices && o.choices[0] && o.choices[0].delta && o.choices[0].delta.content; if (dl) { acc += dl; opts.onDelta(acc); } } catch (e) { }
        }
      }
      if (!acc.trim()) throw new Error('The model returned an empty reply. Try again or pick another model.');
      return acc;
    }
    var jj = await res.json(), content = jj && jj.choices && jj.choices[0] && jj.choices[0].message && jj.choices[0].message.content;
    if (!content) throw new Error('The model returned an empty reply. Try again or pick another model.');
    if (opts.onDelta) opts.onDelta(content);
    return content;
  }
  function setSendMode(busy) {
    var b = $('chatForm').querySelector('.send');
    b.innerHTML = busy ? '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1.5"/></svg>' : '<svg viewBox="0 0 24 24"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>';
    b.setAttribute('aria-label', busy ? 'Stop' : 'Send'); b.classList.toggle('stop', busy);
  }
  async function sendChat(textArg) {
    var inp = $('chatInput'), text = (textArg != null ? textArg : inp.value).trim();
    if (!text || state.busy) return;
    if (!state.candles.length) { toast('Chart data not loaded yet', true); return; }
    var w = document.querySelector('#chatLog .welcome'); if (w) w.remove();
    inp.value = ''; inp.style.height = 'auto'; showTab('chat');
    renderStored({ r: 'u', t: text }); pushStore('u', text);
    state.busy = true; setSendMode(true);
    var el = newMsg('bot'); setBody(el, DOTS, true);
    try {
      if (!settings.key) {
        await new Promise(function (r) { setTimeout(r, 380); });
        var r = builtinReply(text);
        setBody(el, md(r.text), true); addActions(el, r.text, r.drew); pushStore('b', r.text, r.drew);
      } else {
        var ctrl = state.abort = new AbortController(), msgs = [{ role: 'system', content: systemPrompt(text) }].concat(aiHistory()), raf = 0, latest = '';
        var paint = function () { raf = 0; var shown = stripJson(latest, true); setBody(el, shown ? md(shown) + '<span class="caret"></span>' : DOTS); };
        var reply = '';
        try {
          reply = await callModel(msgs, { signal: ctrl.signal, onDelta: function (acc) { latest = acc; if (!raf) raf = requestAnimationFrame(paint); } });
        } catch (e) {
          if (e && e.name === 'AbortError') reply = latest; else throw e;
        }
        if (raf) cancelAnimationFrame(raf);
        var j = parseAIJson(reply), clean = stripJson(reply, false) || (j ? 'Here is the setup.' : '');
        if (!clean && !j) { setBody(el, '<span class="muted">Stopped.</span>', true); chatStore.pop(); saveChat(); }
        else {
          var label = null;
          if (j) { try { label = drawAI(j, text); } catch (e2) { label = null; } }
          setBody(el, md(clean), true); addActions(el, clean, label); pushStore('b', clean, label);
          if (j && !label) { var n = el.querySelector('.macts'); if (n) n.insertAdjacentHTML('afterbegin', '<span class="drawn muted">No drawable setup in this reply</span>'); }
        }
      }
    } catch (e) {
      setBody(el, '<p class="err">' + esc(e.message) + '</p><p class="muted small">Using built-in mode for this question:</p>', true);
      var r2 = builtinReply(text), el2 = newMsg('bot'); setBody(el2, md(r2.text), true); addActions(el2, r2.text, r2.drew); pushStore('b', r2.text, r2.drew);
    } finally { state.busy = false; state.abort = null; setSendMode(false); toBottom(true); }
  }

  // ---------- settings ----------
  var tmpPk = {};
  function fillProviderFields(pv) {
    var P = PROVIDERS[pv] || PROVIDERS.custom, s = tmpPk[pv] || {};
    $('setBase').value = s.base || P.base; $('setModel').value = s.model || P.model; $('setKey').value = s.key || ''; $('setKey').placeholder = P.ph;
    var dl = $('modelList'); dl.innerHTML = P.models.map(function (m) { return '<option value="' + esc(m) + '">'; }).join('');
    var kl = $('keyLink'); kl.hidden = !P.keyUrl; kl.href = P.keyUrl || '#'; kl.textContent = P.keyLabel || '';
  }
  function openSettings() {
    var dlg = $('settingsDlg'), topic = (window.ATD_CONFIG && window.ATD_CONFIG.ntfyTopic) || '';
    tmpPk = JSON.parse(JSON.stringify(settings.pk || {}));
    $('setProvider').innerHTML = Object.keys(PROVIDERS).map(function (k) { return '<option value="' + k + '">' + esc(PROVIDERS[k].label) + '</option>'; }).join('');
    $('setProvider').value = settings.provider; $('setProvider').dataset.cur = settings.provider;
    tmpPk[settings.provider] = { key: settings.key, base: settings.base, model: settings.model };
    fillProviderFields(settings.provider);
    $('setTd').value = settings.tdKey; $('setBal').value = settings.balance; $('setRisk').value = settings.riskPct; $('setAlertMin').value = settings.alertMin || 70;
    $('ntfyTopic').textContent = topic || 'not configured'; $('ntfyLink').href = 'https://ntfy.sh/' + encodeURIComponent(topic);
    $('setProvider').onchange = function () {
      var old = this.dataset.cur; tmpPk[old] = { key: $('setKey').value.trim(), base: $('setBase').value.trim(), model: $('setModel').value.trim() };
      this.dataset.cur = this.value; fillProviderFields(this.value);
    };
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
      var pv = $('setProvider').value, PV = PROVIDERS[pv] || PROVIDERS.custom;
      tmpPk[pv] = { key: $('setKey').value.trim(), base: $('setBase').value.trim() || PV.base, model: $('setModel').value.trim() || PV.model };
      settings = { provider: pv, base: tmpPk[pv].base, model: tmpPk[pv].model, key: tmpPk[pv].key, pk: tmpPk, tdKey: $('setTd').value.trim(), balance: +$('setBal').value || 10000, riskPct: +$('setRisk').value || 0.5, alertMin: Math.max(40, Math.min(90, +$('setAlertMin').value || 70)) };
      localStorage.setItem(LS, JSON.stringify(settings)); $('settingsDlg').close(); updateMode(); toast('Settings saved on this device', 'good');
      if (tdChanged && D.sym(prefs.symbol).src === 'twelve') loadMarket(); else if (state.drawn) renderPlan(state.drawn);
    };
    $('setClear').onclick = function (e) { e.preventDefault(); settings.key = ''; settings.tdKey = ''; settings.pk = {}; tmpPk = {}; localStorage.setItem(LS, JSON.stringify(settings)); $('setKey').value = ''; $('setTd').value = ''; updateMode(); toast('Keys removed'); };
    $('setTest').onclick = async function (e) {
      e.preventDefault();
      var b = this, key = $('setKey').value.trim(), base = $('setBase').value.trim(), model = $('setModel').value.trim(), out = $('testOut');
      if (!key) { out.textContent = 'Paste a key first.'; out.className = 'small err'; return; }
      var saved = { base: settings.base, model: settings.model, key: settings.key, provider: settings.provider };
      settings.base = base; settings.model = model; settings.key = key; settings.provider = $('setProvider').value;
      b.disabled = true; out.textContent = 'Testing...'; out.className = 'small muted';
      try { var t0 = Date.now(), reply = await callModel([{ role: 'user', content: 'Reply with the single word OK.' }], { maxTokens: 400 }); out.textContent = 'Connected (' + (Date.now() - t0) + ' ms): ' + reply.trim().slice(0, 40); out.className = 'small up'; }
      catch (err) { out.textContent = err.message.slice(0, 260); out.className = 'small err'; }
      finally { settings.base = saved.base; settings.model = saved.model; settings.key = saved.key; settings.provider = saved.provider; b.disabled = false; }
    };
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

  // ---------- auto-trade tab: shows the MT5 EA signal ----------
  var AUTO = window.AUTO = { sig: null, err: null, at: 0, timer: 0, tick: 0 };
  function sigUrl() { return (window.ATD_CONFIG && window.ATD_CONFIG.signalUrl) || ''; }
  AUTO.refresh = function () {
    var url = sigUrl(); if (!url) return;
    var feed = $('sigFeed'); feed.textContent = 'checking...';
    return fetch(url + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (r.status === 404) { AUTO.sig = null; AUTO.err = 'not-started'; return; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json().then(function (j) { AUTO.sig = j; AUTO.err = null; });
    }).catch(function (e) { AUTO.err = 'Could not load the signal (' + (e.message || e) + ')'; }).then(function () { AUTO.at = Date.now(); renderSignal(); });
  };
  function ago(sec) { sec = Math.max(0, Math.round(sec)); return sec < 90 ? sec + 's' : sec < 5400 ? Math.round(sec / 60) + ' min' : Math.round(sec / 3600) + ' h'; }
  function renderSignal() {
    var el = $('sigCard'), s = AUTO.sig, now = Math.floor(Date.now() / 1000), feed = $('sigFeed');
    if (!el) return;
    feed.textContent = AUTO.at ? 'updated ' + ago((Date.now() - AUTO.at) / 1000) + ' ago' : '';
    if (AUTO.err === 'not-started') { el.innerHTML = '<div class="sigbox none"><b>NO FEED YET</b><p class="small muted">The first scan creates the feed (runs every 5 min). Try again shortly.</p></div>'; return; }
    if (AUTO.err) { el.innerHTML = '<div class="sigbox none"><b>OFFLINE</b><p class="small err">' + esc(AUTO.err) + '</p></div>'; return; }
    if (!s) { el.innerHTML = '<div class="skeleton"><i></i><i></i><i></i></div>'; return; }
    var fp = function (v) { return Number(v).toFixed(2); };
    if (s.status !== 'live') {
      el.innerHTML = '<div class="sigbox none"><div class="sigtop"><span class="badge">NO LIVE QM SIGNAL</span></div><p class="small muted">' + esc(s.reason || 'Waiting for a QM setup that passes the filters.') + '</p><p class="small muted">The EA stays idle and cancels any unfilled pending order from an older signal.</p></div>';
      return;
    }
    var left = s.expiresAt - now, expired = left <= 0, buy = s.side === 'BUY';
    el.innerHTML = '<div class="sigbox ' + (expired ? 'exp' : buy ? 'long' : 'short') + '">'
      + '<div class="sigtop"><span class="badge ' + (expired ? '' : buy ? 'up' : 'dn') + '">' + (expired ? 'EXPIRED' : 'LIVE') + '</span><b>' + esc(s.label) + '</b><span class="side ' + (buy ? 'up' : 'dn') + '">' + esc(s.side) + '</span></div>'
      + '<div class="sigtype">' + esc(s.orderType.toUpperCase()) + ' &middot; confidence <b>' + s.confidence + '%</b> &middot; R:R ' + s.rr + '</div>'
      + '<table class="sigtbl"><tr><td>Entry</td><td>' + fp(s.entry) + '</td></tr><tr><td>Stop loss</td><td>' + fp(s.sl) + '</td></tr><tr><td>TP1 / TP2 / TP3</td><td>' + fp(s.tp1) + ' / ' + fp(s.tp2) + ' / ' + fp(s.tp3) + '</td></tr>'
      + '<tr><td>Created</td><td>' + esc(window.fmtMYT(s.createdAt, true)) + ' MYT</td></tr><tr><td>Expires</td><td>' + esc(window.fmtMYT(s.expiresAt, true)) + ' MYT &middot; ' + (expired ? 'expired' : 'in ' + ago(left)) + '</td></tr></table>'
      + '<p class="small muted">Levels are ' + esc(s.source || 'PAXGUSDT') + ' prices (ref ' + fp(s.refPrice) + '). The EA converts them to your broker\'s XAUUSD and never trades the same id twice.<br>id <code>' + esc(s.id) + '</code></p></div>';
  }
  function initAuto() {
    $('sigUrl').textContent = sigUrl();
    $('sigRefresh').onclick = function () { AUTO.refresh(); };
    $('sigChart').onclick = function () { prefs.strategy = 'qm'; savePrefs(); analyze('qm'); showTab('plan'); toChart(); };
    $('copySig').onclick = function () { copyText(sigUrl()); };
    Array.prototype.forEach.call(document.querySelectorAll('[data-copy]'), function (b) { b.onclick = function () { copyText(b.dataset.copy); }; });
    setInterval(function () { if ($('tab-auto').classList.contains('active')) { AUTO.tick++; renderSignal(); if (AUTO.tick % 15 === 0) AUTO.refresh(); } }, 2000);
    AUTO.refresh();
  }
  function copyText(t) { (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Copied'); }, function () { toast('Copy failed', true); }); }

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
      else if (k === 't' || k === 'T') showTab('auto');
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
    initControls(); initSettings(); initExport(); initKeys(); initInstall(); initAuto();
    $('retryBtn').onclick = function () { loadMarket(); };
    window.addEventListener('online', function () { if (!state.candles.length || $('chartErr').hidden === false) loadMarket(); });
    restoreChat();
    loadMarket();
  });
  window.ATD = { showTab: showTab, state: state, analyze: analyze, parseAIJson: parseAIJson, drawAI: drawAI, builtinReply: builtinReply, chartContext: chartContext, md: md, store: function () { return chatStore; }, aiHistory: aiHistory, systemPrompt: systemPrompt };
})();
