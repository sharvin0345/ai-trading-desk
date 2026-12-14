/* Market data: Binance (default, no key) and Twelve Data (optional key) */
(function (root) {
  'use strict';
  var SYMBOLS = [
    { id: 'PAXGUSDT', label: 'Gold (PAXG proxy for XAUUSD)', src: 'binance', gold: true },
    { id: 'BTCUSDT', label: 'Bitcoin BTC/USDT', src: 'binance' },
    { id: 'ETHUSDT', label: 'Ethereum ETH/USDT', src: 'binance' },
    { id: 'SOLUSDT', label: 'Solana SOL/USDT', src: 'binance' },
    { id: 'XAU/USD', label: 'XAU/USD spot gold (Twelve Data key)', src: 'twelve', gold: true },
    { id: 'EUR/USD', label: 'EUR/USD (Twelve Data key)', src: 'twelve' },
    { id: 'GBP/USD', label: 'GBP/USD (Twelve Data key)', src: 'twelve' },
    { id: 'USD/JPY', label: 'USD/JPY (Twelve Data key)', src: 'twelve' }
  ];
  var TF = {
    '1m': { sec: 60, td: '1min' }, '5m': { sec: 300, td: '5min' }, '15m': { sec: 900, td: '15min' },
    '1h': { sec: 3600, td: '1h' }, '4h': { sec: 14400, td: '4h' }, '1d': { sec: 86400, td: '1day' }
  };
  var REST = ['https://data-api.binance.vision', 'https://api.binance.com'];
  var WS = ['wss://data-stream.binance.vision/ws/', 'wss://stream.binance.com:9443/ws/'];

  function sym(id) { return SYMBOLS.filter(function (s) { return s.id === id; })[0] || SYMBOLS[0]; }
  function parseBinance(k) { return { time: k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }; }

  async function binanceHistory(id, tf, limit) {
    var lastErr;
    for (var i = 0; i < REST.length; i++) {
      try {
        var r = await fetch(REST[i] + '/api/v3/klines?symbol=' + id + '&interval=' + tf + '&limit=' + (limit || 1000));
        if (!r.ok) throw new Error('Binance HTTP ' + r.status);
        var j = await r.json();
        return j.map(parseBinance);
      } catch (e) { lastErr = e; }
    }
    throw new Error('Could not load Binance data (' + (lastErr && lastErr.message) + ')');
  }
  function tdTime(dt) { return Math.round(Date.parse(dt.length <= 10 ? dt + 'T00:00:00Z' : dt.replace(' ', 'T') + 'Z') / 1000); }
  async function twelveHistory(id, tf, key, size) {
    if (!key) throw new Error('Add a free Twelve Data API key in Settings to load ' + id);
    var url = 'https://api.twelvedata.com/time_series?symbol=' + encodeURIComponent(id) + '&interval=' + TF[tf].td + '&outputsize=' + (size || 1000) + '&timezone=UTC&order=asc&apikey=' + encodeURIComponent(key);
    var r = await fetch(url), j = await r.json();
    if (j.status === 'error' || !j.values) throw new Error('Twelve Data: ' + (j.message || 'no data'));
    var out = j.values.map(function (v) { return { time: tdTime(v.datetime), open: +v.open, high: +v.high, low: +v.low, close: +v.close, volume: +(v.volume || 0) }; });
    out.sort(function (a, b) { return a.time - b.time; });
    return out.filter(function (c, i) { return i === 0 || c.time !== out[i - 1].time; });
  }
  async function history(id, tf, opts) {
    var s = sym(id);
    return s.src === 'twelve' ? twelveHistory(id, tf, opts && opts.tdKey) : binanceHistory(id, tf, 1000);
  }
  // live updates: onBar(bar, closed)
  function subscribe(id, tf, onBar, opts) {
    var s = sym(id), stopped = false, ws = null, timer = null, attempt = 0;
    if (s.src === 'binance') {
      var connect = function () {
        if (stopped) return;
        var url = WS[attempt % WS.length] + id.toLowerCase() + '@kline_' + tf;
        try { ws = new WebSocket(url); } catch (e) { attempt++; timer = setTimeout(connect, 3000); return; }
        ws.onmessage = function (ev) {
          try { var k = JSON.parse(ev.data).k; onBar({ time: k.t / 1000, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v }, !!k.x); } catch (e) { }
        };
        ws.onopen = function () { if (opts && opts.onStatus) opts.onStatus('live'); };
        ws.onclose = function () { if (stopped) return; if (opts && opts.onStatus) opts.onStatus('reconnecting'); attempt++; timer = setTimeout(connect, Math.min(15000, 1500 * attempt)); };
        ws.onerror = function () { try { ws.close(); } catch (e) { } };
      };
      connect();
    } else {
      var every = Math.max(120, Math.min(TF[tf].sec, 300)) * 1000, lastT = 0;
      var poll = async function () {
        if (stopped) return;
        try {
          var bars = await twelveHistory(id, tf, opts && opts.tdKey, 3);
          bars.forEach(function (b, i) { onBar(b, i < bars.length - 1); });
          if (opts && opts.onStatus) opts.onStatus('polling every ' + every / 1000 + 's');
        } catch (e) { if (opts && opts.onStatus) opts.onStatus('poll error: ' + e.message); }
        timer = setTimeout(poll, every);
      };
      timer = setTimeout(poll, every);
    }
    return function () { stopped = true; clearTimeout(timer); if (ws) { ws.onclose = null; try { ws.close(); } catch (e) { } } };
  }
  root.Data = { SYMBOLS: SYMBOLS, TF: TF, sym: sym, history: history, subscribe: subscribe };
})(typeof window !== 'undefined' ? window : globalThis);
