/* Bot tab: setup keys, ntfy heartbeat dashboard, HMAC-signed commands. No MT5 password is ever used. */
(function () {
  'use strict';
  var NTFY = 'https://ntfy.sh', KEY = 'atd_bot_v1';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var B = window.BOT = { cfg: null, hb: null, fetchedAt: 0, err: null, pending: null, lastWatch: 0, timer: 0 };
  function rnd(n) { var a = new Uint8Array(n), s = ''; crypto.getRandomValues(a); var al = 'abcdefghijklmnopqrstuvwxyz0123456789'; for (var i = 0; i < n; i++) s += al[a[i] % 36]; return s; }
  function load() { try { B.cfg = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { B.cfg = null; } }
  function save() { localStorage.setItem(KEY, JSON.stringify(B.cfg)); }
  function toast(m, bad) { if (window.ATD_toast) window.ATD_toast(m, bad); }
  function copy(t) { (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Copied'); }, function () { toast('Copy failed', true); }); }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  async function hmac(key, msg) {
    var enc = new TextEncoder();
    var k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
  }
  B.hmac = hmac;
  // command: c = start|pause|stoptoday|set|watch|ping ; a = "k=v;k=v"
  B.send = async function (c, a) {
    if (!B.cfg) throw new Error('Generate keys first');
    a = a || '';
    var t = Math.floor(Date.now() / 1000), n = rnd(12);
    var s = await hmac(B.cfg.pin, c + '|' + a + '|' + t + '|' + n);
    var r = await fetch(NTFY + '/' + B.cfg.cmd, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ c: c, a: a, t: t, n: n, s: s }) });
    if (!r.ok) throw new Error('ntfy HTTP ' + r.status);
    if (c !== 'watch') B.pending = { n: n, c: c, at: Date.now() };
    return n;
  };
  B.poll = async function () {
    if (!B.cfg) return;
    try {
      var r = await fetch(NTFY + '/' + B.cfg.hb + '/json?poll=1&since=3h', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var txt = await r.text(), best = null;
      txt.split('\n').forEach(function (l) {
        if (!l.trim()) return;
        try { var ev = JSON.parse(l); if (ev.event !== 'message') return; var m = JSON.parse(ev.message); if (m && m.app === 'qmdesk' && (!best || m.t >= best.t)) best = m; } catch (e) { }
      });
      B.hb = best; B.err = null;
    } catch (e) { B.err = 'Cannot reach ntfy.sh (' + (e.message || e) + ')'; }
    B.fetchedAt = Date.now();
    render();
  };
  function age() { return B.hb ? Math.floor(Date.now() / 1000) - B.hb.t : null; }
  function online() { var a = age(); return a != null && a <= Math.max(120, (B.hb.next || 900) * 2 + 60); }
  function fmtAge(s) { return s < 90 ? s + 's' : s < 5400 ? Math.round(s / 60) + ' min' : Math.round(s / 3600) + ' h'; }
  function money(h, v) { return h.cent ? '$' + (v / 100).toFixed(2) + ' <span class="muted">(' + v.toFixed(0) + ' ' + esc(h.cur) + ')</span>' : '$' + v.toFixed(2); }
  function row(k, v) { return '<tr><td>' + k + '</td><td>' + v + '</td></tr>'; }
  function render() {
    var el = $('botBox'); if (!el) return;
    if (!B.cfg) {
      el.innerHTML = '<div class="botsetup"><b>Set up your bot</b><p class="small muted">This makes private channel names and a secret PIN in this browser. Nothing is sent anywhere yet. You never enter an MT5 password on this site.</p><button id="botGen" type="button" class="primary">Generate my keys</button></div>';
      $('botGen').onclick = function () { B.cfg = { hb: 'qmdesk-hb-' + rnd(22), cmd: 'qmdesk-cmd-' + rnd(22), pin: rnd(10), at: Date.now() }; save(); render(); B.poll(); };
      return;
    }
    var h = B.hb, on = online(), html = '';
    html += '<div class="botstat"><span class="badge ' + (on ? 'up' : 'dn') + '">' + (on ? 'ONLINE' : 'OFFLINE') + '</span>'
      + '<span class="small muted">' + (h ? 'last heartbeat ' + fmtAge(age()) + ' ago' : (B.err ? esc(B.err) : 'no heartbeat yet')) + '</span>'
      + (h ? '<span class="state ' + esc(h.state) + '">' + esc(h.state.replace('_', ' ')) + '</span>' : '') + '</div>';
    if (B.err) html += '<p class="small err">' + esc(B.err) + '</p>';
    var checks = [];
    if (!h) checks.push('No heartbeat received. On the VPS: MT5 is open and logged in, EA attached to an XAUUSD chart with the three inputs below, Algo Trading is green, and <b>https://ntfy.sh</b> is in Tools &gt; Options &gt; Expert Advisors &gt; Allow WebRequest.');
    else {
      if (!on) checks.push('EA offline: no heartbeat for ' + fmtAge(age()) + '. MT5 may be closed, the VPS off, or ntfy blocked.');
      (h.blocks || []).forEach(function (b) { checks.push(esc(b)); });
      if (h.conn === 0) checks.push('MT5 is not connected to the broker.');
    }
    html += '<div class="health ' + (checks.length ? 'bad' : 'ok') + '"><b>' + (checks.length ? 'Needs attention' : 'Health: all clear') + '</b>' + (checks.length ? '<ul>' + checks.map(function (c) { return '<li>' + c + '</li>'; }).join('') + '</ul>' : '<p class="small muted">Algo trading on, spread OK, inside hours, no risk block.</p>') + '</div>';
    if (h) {
      html += '<table class="sigtbl">' + row('Account', esc(h.acct) + ' &middot; ' + esc(h.srv) + (h.demo ? ' &middot; demo' : ' &middot; <b class="err">REAL</b>'))
        + row('Balance / equity', money(h, h.bal) + ' / ' + money(h, h.eq)) + row('Today P/L', money(h, h.dpnl))
        + row(esc(h.sym) + ' ' + esc(h.tf), 'spread ' + h.spr + ' pts &middot; bid ' + h.bid + ' &middot; ' + esc(h.src))
        + row('Sizing', (h.mode === 'risk' ? 'risk ' + h.risk + '%' : h.lot + ' lot fixed') + ' &middot; cap ' + h.maxrisk + '% &middot; max spread ' + h.maxspr + (h.cent ? ' &middot; cent' : ' &middot; standard'))
        + row('Status', esc(h.status)) + '</table>';
      if ((h.pos || []).length) html += '<h5>Open positions</h5><table class="sigtbl">' + h.pos.map(function (p) { return row(esc(p.s) + ' ' + p.v + ' @ ' + p.o, 'SL ' + p.sl + ' TP ' + p.tp + ' <b class="' + (p.p >= 0 ? 'up' : 'dn') + '">' + p.p + '</b>'); }).join('') + '</table>';
      if ((h.ord || []).length) html += '<h5>Pending orders</h5><table class="sigtbl">' + h.ord.map(function (p) { return row(esc(p.s) + ' ' + p.v + ' @ ' + p.o, 'SL ' + p.sl + ' TP ' + p.tp); }).join('') + '</table>';
      if (h.qm) html += '<h5>Last QM setup seen</h5><p class="small"><b>' + esc(h.qm.label) + ' ' + esc(h.qm.side) + '</b> ' + esc(h.qm.ot) + ' (' + esc(h.qm.st) + ') entry ' + h.qm.entry + ' SL ' + h.qm.sl + ' TP ' + h.qm.tp + ' &middot; conf ' + h.qm.conf + '% &middot; ' + fmtAge(Math.floor(Date.now() / 1000) - h.qm.at) + ' ago<br><span class="muted">' + esc(h.qm.dec) + '</span></p>';
      else html += '<p class="small muted">No QM setup on the broker chart right now.</p>';
      html += '<h5>Journal</h5><div class="jr">' + ((h.jr || []).slice().reverse().map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') || '<span class="muted small">empty</span>') + '</div>';
    }
    // controls
    var p = B.pending, pst = '';
    if (p) pst = (h && h.ack === p.n) ? '<span class="up">Applied by the EA &#10003;</span>' : (Date.now() - p.at > 90000 ? '<span class="err">No acknowledgement yet. EA offline, PIN mismatch or PC clock off.</span>' : 'Sent, waiting for the EA (up to ~30 s)...');
    html += '<h5>Controls</h5><div class="ctl"><button type="button" class="sm" data-bc="start">Start</button><button type="button" class="sm" data-bc="pause">Pause</button><button type="button" class="sm" data-bc="stoptoday">Stop today</button><span class="small" id="botAck">' + pst + '</span></div>';
    var d = h || {};
    html += '<form id="botSet" class="ctlform"><label>Mode<select id="bsMode"><option value="fixed">Fixed lot (small SL)</option><option value="risk">Risk %</option></select></label>'
      + '<label>Lot<input id="bsLot" inputmode="decimal" value="' + (d.lot || 0.01) + '"></label><label>Risk %<input id="bsRisk" inputmode="decimal" value="' + (d.risk || 2) + '"></label>'
      + '<label>Max spread (pts)<input id="bsSpr" inputmode="numeric" value="' + (d.maxspr || 60) + '"></label>'
      + '<label>Account<select id="bsAcc"><option value="auto">Auto-detect</option><option value="standard">Standard</option><option value="cent">Cent</option></select></label>'
      + '<button class="primary sm" type="submit">Apply to EA</button></form>';
    // keep form selections stable across re-render
    var keep = B.form; el.innerHTML = html;
    if ($('bsMode')) { $('bsMode').value = (keep && keep.mode) || d.mode || 'fixed'; $('bsAcc').value = (keep && keep.acc) || d.acc || 'auto'; }
    Array.prototype.forEach.call(el.querySelectorAll('[data-bc]'), function (b) { b.onclick = function () { B.send(b.dataset.bc, '').then(function () { toast('Command sent'); B.poll(); }, function (e) { toast(e.message, true); }); }; });
    var f = $('botSet'); if (f) {
      ['bsMode', 'bsAcc'].forEach(function (i) { $(i).onchange = function () { B.form = { mode: $('bsMode').value, acc: $('bsAcc').value }; }; });
      f.onsubmit = function (e) {
        e.preventDefault();
        var a = 'mode=' + $('bsMode').value + ';lot=' + parseFloat($('bsLot').value) + ';risk=' + parseFloat($('bsRisk').value) + ';maxspread=' + parseInt($('bsSpr').value, 10) + ';acc=' + $('bsAcc').value;
        if (/NaN/.test(a)) { toast('Check the numbers', true); return; }
        B.send('set', a).then(function () { toast('Settings sent'); B.poll(); }, function (er) { toast(er.message, true); });
      };
    }
    renderSetup();
  }
  function renderSetup() {
    var el = $('botSetup'); if (!el || !B.cfg) return;
    var rows = [['InpNtfyServer', NTFY], ['InpHbTopic', B.cfg.hb], ['InpCmdTopic', B.cfg.cmd], ['InpPin', B.cfg.pin]];
    el.innerHTML = rows.map(function (r) { return '<div class="copyrow"><span class="small muted kn">' + r[0] + '</span><code>' + esc(r[1]) + '</code><button type="button" class="sm" data-cp="' + esc(r[1]) + '">Copy</button></div>'; }).join('')
      + '<p class="small muted">Anyone with these names can read the bot status, and only the PIN signs commands. Do not share them. <button id="botReset" type="button" class="ghost sm">Reset keys</button></p>';
    Array.prototype.forEach.call(el.querySelectorAll('[data-cp]'), function (b) { b.onclick = function () { copy(b.dataset.cp); }; });
    $('botReset').onclick = function () { if (confirm('Generate new keys? You must paste the new values into the EA inputs.')) { B.cfg = null; B.hb = null; localStorage.removeItem(KEY); render(); $('botSetup').innerHTML = '<p class="small muted">Generate keys to see the EA inputs.</p>'; } };
  }
  function tick() {
    var vis = $('tab-auto') && $('tab-auto').classList.contains('active') && !document.hidden;
    if (!vis || !B.cfg) return;
    B.tk = (B.tk || 0) + 1;
    if (B.tk % 8 === 0) B.poll(); else render();
    if (Date.now() - B.lastWatch > 8 * 60000) { B.lastWatch = Date.now(); B.send('watch', '').catch(function () { }); }
  }
  B.refresh = function () { load(); render(); if (B.cfg) B.poll(); };
  window.addEventListener('DOMContentLoaded', function () {
    load(); render(); if (!B.cfg && $('botSetup')) $('botSetup').innerHTML = '<p class="small muted">Generate keys to see the EA inputs.</p>';
    B.timer = setInterval(tick, 2500);
    if (B.cfg) B.poll();
  });
})();
