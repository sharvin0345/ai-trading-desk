/* AI Trading Desk - deterministic strategy engine (no dependencies). Works in browser and Node. */
(function (root) {
  'use strict';

  // ---------- helpers ----------
  function ema(vals, p) {
    var k = 2 / (p + 1), out = new Array(vals.length), prev = null, sum = 0;
    for (var i = 0; i < vals.length; i++) {
      if (i < p) { sum += vals[i]; out[i] = null; if (i === p - 1) { prev = sum / p; out[i] = prev; } continue; }
      prev = vals[i] * k + prev * (1 - k); out[i] = prev;
    }
    return out;
  }
  function rsi(closes, p) {
    p = p || 14; var out = new Array(closes.length).fill(null), g = 0, l = 0;
    for (var i = 1; i < closes.length; i++) {
      var ch = closes[i] - closes[i - 1], up = Math.max(ch, 0), dn = Math.max(-ch, 0);
      if (i <= p) { g += up; l += dn; if (i === p) { g /= p; l /= p; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } continue; }
      g = (g * (p - 1) + up) / p; l = (l * (p - 1) + dn) / p;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    return out;
  }
  function atrArr(c, p) {
    p = p || 14; var out = new Array(c.length).fill(null), a = 0;
    for (var i = 0; i < c.length; i++) {
      var tr = i === 0 ? c[i].high - c[i].low : Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
      if (i < p) { a += tr; if (i === p - 1) { a /= p; out[i] = a; } continue; }
      a = (a * (p - 1) + tr) / p; out[i] = a;
    }
    return out;
  }
  function pivots(c, left, right) {
    var highs = [], lows = [];
    for (var i = left; i < c.length - right; i++) {
      var isH = true, isL = true;
      for (var j = i - left; j <= i + right; j++) {
        if (j === i) continue;
        if (c[j].high >= c[i].high && (j > i || c[j].high > c[i].high)) isH = false;
        if (c[j].low <= c[i].low && (j > i || c[j].low < c[i].low)) isL = false;
        if (!isH && !isL) break;
      }
      if (isH) highs.push({ i: i, price: c[i].high, time: c[i].time });
      if (isL) lows.push({ i: i, price: c[i].low, time: c[i].time });
    }
    return { highs: highs, lows: lows };
  }
  function decimals(price) { return price >= 1000 ? 2 : price >= 10 ? 2 : price >= 1 ? 4 : 6; }
  function rnd(v, dp) { var m = Math.pow(10, dp); return Math.round(v * m) / m; }
  function bull(k) { return k.close > k.open; }
  function bear(k) { return k.close < k.open; }
  function body(k) { return Math.abs(k.close - k.open); }

  // ---------- context ----------
  function buildContext(c, opts) {
    opts = opts || {};
    var closes = c.map(function (k) { return k.close; });
    var A = atrArr(c, 14), n = c.length, last = c[n - 1];
    var ctx = {
      c: c, n: n, last: last, close: last.close, atrA: A, atr: A[n - 1] || (last.high - last.low) || last.close * 0.001,
      ema20: ema(closes, 20), ema50: ema(closes, 50), ema200: ema(closes, 200), rsi: rsi(closes, 14),
      dp: decimals(last.close), tfSec: opts.tfSec || (n > 1 ? c[n - 1].time - c[n - 2].time : 900)
    };
    var e50 = ctx.ema50[n - 1], e200 = ctx.ema200[n - 1] || ctx.ema50[n - 1];
    ctx.trend = (e50 && e200) ? (e50 > e200 && ctx.close > e50 ? 'up' : e50 < e200 && ctx.close < e50 ? 'down' : 'range') : 'range';
    return ctx;
  }

  // ---------- trade plan ----------
  function makePlan(ctx, o) {
    // o: {dir:'long'|'short', entry, sl, status, base, reasons:[], targets:[prices], strategy, fixedTp:[...]}
    var dir = o.dir, s = dir === 'long' ? 1 : -1, entry = o.entry, sl = o.sl;
    var risk = Math.abs(entry - sl);
    if (!(risk > 0) || risk < ctx.atr * 0.15) { risk = Math.max(risk, ctx.atr * 0.5); sl = entry - s * risk; }
    if (risk > ctx.atr * 6) return null; // stop too wide to be sensible
    var tp;
    if (o.fixedTp) tp = o.fixedTp.slice(0, 3);
    else {
      var cands = (o.targets || []).filter(function (p) { return (p - entry) * s >= risk * 1.5; })
        .sort(function (a, b) { return (a - b) * s; });
      var tp1 = entry + s * risk;
      var tp2 = cands.length ? cands[0] : entry + s * risk * 2;
      if ((tp2 - entry) * s > risk * 4) tp2 = entry + s * risk * 2;
      var rest = cands.filter(function (p) { return (p - tp2) * s >= risk * 0.8; });
      var tp3 = rest.length && (rest[0] - entry) * s <= risk * 6 ? rest[0] : entry + s * Math.max(risk * 3, (tp2 - entry) * s + risk);
      tp = [tp1, tp2, tp3];
    }
    var rr = Math.abs(tp[1] - entry) / risk;
    var reasons = (o.reasons || []).slice(), conf = o.base || 45;
    var trendAligned = (ctx.trend === 'up' && dir === 'long') || (ctx.trend === 'down' && dir === 'short');
    var counter = (ctx.trend === 'up' && dir === 'short') || (ctx.trend === 'down' && dir === 'long');
    if (trendAligned) { conf += 10; reasons.push('With the EMA 50/200 trend (' + ctx.trend + ')'); }
    else if (counter) { conf -= 10; reasons.push('Counter-trend vs EMA 50/200 (' + ctx.trend + ') - reduce size'); }
    else reasons.push('Market is ranging on EMA 50/200');
    if (o.status === 'active') { conf += 6; reasons.push('Trigger is live now'); } else reasons.push('Pending order - wait for price to reach entry');
    if (rr >= 2) { conf += 4; reasons.push('R:R to TP2 is ' + rr.toFixed(1)); }
    var r = ctx.rsi[ctx.n - 1];
    if (r != null) {
      if (dir === 'long' && r > 75) { conf -= 6; reasons.push('RSI overbought (' + r.toFixed(0) + ')'); }
      if (dir === 'short' && r < 25) { conf -= 6; reasons.push('RSI oversold (' + r.toFixed(0) + ')'); }
    }
    conf = Math.max(5, Math.min(92, Math.round(conf)));
    var dp = ctx.dp;
    return {
      strategy: o.strategy, direction: dir, status: o.status || 'pending', orderType: o.status === 'active' ? 'market' : (dir === 'long' ? (entry < ctx.close ? 'buy limit' : 'buy stop') : (entry > ctx.close ? 'sell limit' : 'sell stop')),
      entry: rnd(entry, dp), sl: rnd(sl, dp), tp: tp.map(function (p) { return rnd(p, dp); }),
      risk: rnd(risk, dp), rr: Math.round(rr * 10) / 10, confidence: conf, reasons: reasons
    };
  }
  function zoneTargets(zones, dir, entry) {
    var out = [];
    zones.forEach(function (z) {
      if (dir === 'long' && z.bottom > entry) out.push(z.bottom);
      if (dir === 'short' && z.top < entry) out.push(z.top);
    });
    return out;
  }
  function Z(top, bottom, t1, t2, type, label) {
    return { top: Math.max(top, bottom), bottom: Math.min(top, bottom), t1: t1, t2: t2 == null ? null : t2, type: type, label: label };
  }

  // ---------- 1. Support / Resistance (swing clustering) ----------
  function srLevels(ctx) {
    var p = pivots(ctx.c, 5, 5), tol = ctx.atr * 0.6;
    var pts = p.highs.concat(p.lows).sort(function (a, b) { return a.price - b.price; });
    var groups = [], g = null;
    pts.forEach(function (pt) {
      if (g && pt.price - g.min <= tol) { g.pts.push(pt); g.max = pt.price; }
      else { g = { pts: [pt], min: pt.price, max: pt.price }; groups.push(g); }
    });
    var zones = [];
    groups.forEach(function (gr) {
      if (gr.pts.length < 2) return;
      var top = gr.max, bot = gr.min, mid = (top + bot) / 2;
      if (top - bot < ctx.atr * 0.3) { top = mid + ctx.atr * 0.15; bot = mid - ctx.atr * 0.15; }
      var t1 = Math.min.apply(null, gr.pts.map(function (x) { return x.time; }));
      var lastI = Math.max.apply(null, gr.pts.map(function (x) { return x.i; }));
      zones.push({ top: top, bottom: bot, t1: t1, t2: null, touches: gr.pts.length, lastI: lastI });
    });
    zones.forEach(function (z) {
      z.type = z.bottom > ctx.close ? 'resistance' : z.top < ctx.close ? 'support' : (ctx.close - z.bottom < z.top - ctx.close ? 'support' : 'resistance');
      z.label = (z.type === 'support' ? 'Support' : 'Resistance') + ' x' + z.touches;
    });
    zones.sort(function (a, b) { return Math.abs((a.top + a.bottom) / 2 - ctx.close) - Math.abs((b.top + b.bottom) / 2 - ctx.close); });
    return zones.slice(0, 6);
  }
  function stratSR(ctx) {
    var zones = srLevels(ctx), last = ctx.last, A = ctx.atr;
    var sup = zones.filter(function (z) { return z.type === 'support'; }).sort(function (a, b) { return b.top - a.top; })[0];
    var res = zones.filter(function (z) { return z.type === 'resistance'; }).sort(function (a, b) { return a.bottom - b.bottom; })[0];
    var plan = null, res2 = zones.filter(function (z) { return z.type === 'resistance'; }), sup2 = zones.filter(function (z) { return z.type === 'support'; });
    var longActive = sup && last.low <= sup.top + A * 0.2 && last.close > sup.top - A * 0.1 && bull(last) && (Math.min(last.open, last.close) - last.low) >= body(last) * 0.5;
    var shortActive = res && last.high >= res.bottom - A * 0.2 && last.close < res.bottom + A * 0.1 && bear(last) && (last.high - Math.max(last.open, last.close)) >= body(last) * 0.5;
    if (longActive) plan = makePlan(ctx, { strategy: 'sr', dir: 'long', status: 'active', entry: last.close, sl: sup.bottom - A * 0.3, base: 48 + Math.min(sup.touches, 5) * 2, reasons: ['Bullish rejection wick at support (' + sup.touches + ' touches)'], targets: zoneTargets(res2, 'long', last.close) });
    else if (shortActive) plan = makePlan(ctx, { strategy: 'sr', dir: 'short', status: 'active', entry: last.close, sl: res.top + A * 0.3, base: 48 + Math.min(res.touches, 5) * 2, reasons: ['Bearish rejection wick at resistance (' + res.touches + ' touches)'], targets: zoneTargets(sup2, 'short', last.close) });
    else if (sup && (ctx.trend !== 'down' || !res)) plan = makePlan(ctx, { strategy: 'sr', dir: 'long', status: 'pending', entry: sup.top, sl: sup.bottom - A * 0.3, base: 40 + Math.min(sup.touches, 5) * 2, reasons: ['Buy limit at top of support zone (' + sup.touches + ' touches)'], targets: zoneTargets(res2, 'long', sup.top) });
    else if (res) plan = makePlan(ctx, { strategy: 'sr', dir: 'short', status: 'pending', entry: res.bottom, sl: res.top + A * 0.3, base: 40 + Math.min(res.touches, 5) * 2, reasons: ['Sell limit at bottom of resistance zone (' + res.touches + ' touches)'], targets: zoneTargets(sup2, 'short', res.bottom) });
    return { zones: zones.map(function (z) { return Z(z.top, z.bottom, z.t1, null, z.type, z.label); }), markers: [], plan: plan };
  }

  // ---------- 2. Supply & Demand ----------
  function sdZones(ctx) {
    var c = ctx.c, A = ctx.atr, n = ctx.n, out = [];
    for (var j = 3; j < n - 1; j++) {
      var imp = c[j], a = ctx.atrA[j] || A;
      if (body(imp) < a * 1.2) continue;
      var k = j - 1, base = [];
      while (k >= j - 3 && k >= 0 && body(c[k]) <= (c[k].high - c[k].low) * 0.5 + 1e-12 && (c[k].high - c[k].low) <= a * 1.2) { base.push(c[k]); k--; }
      if (!base.length) continue;
      var isDemand = bull(imp), top, bot;
      if (isDemand) { bot = Math.min.apply(null, base.map(function (b) { return b.low; })); top = Math.max.apply(null, base.map(function (b) { return Math.max(b.open, b.close); })); }
      else { top = Math.max.apply(null, base.map(function (b) { return b.high; })); bot = Math.min.apply(null, base.map(function (b) { return Math.min(b.open, b.close); })); }
      if (top - bot < A * 0.1) { if (isDemand) top = bot + A * 0.2; else bot = top - A * 0.2; }
      var broken = false, tests = 0;
      for (var m = j + 1; m < n; m++) {
        if (isDemand) { if (c[m].close < bot) { broken = true; break; } if (c[m].low <= top) tests++; }
        else { if (c[m].close > top) { broken = true; break; } if (c[m].high >= bot) tests++; }
      }
      if (broken) continue;
      out.push({ top: top, bottom: bot, t1: base[base.length - 1].time, type: isDemand ? 'demand' : 'supply', tests: tests, i: j, strength: body(imp) / a });
    }
    // de-duplicate overlapping zones (keep most recent)
    out.sort(function (a, b) { return b.i - a.i; });
    var keep = [];
    out.forEach(function (z) { if (!keep.some(function (q) { return q.type === z.type && z.bottom <= q.top && z.top >= q.bottom; })) keep.push(z); });
    return keep.slice(0, 6);
  }
  function stratSD(ctx) {
    var zs = sdZones(ctx), A = ctx.atr, last = ctx.last, plan = null;
    var dem = zs.filter(function (z) { return z.type === 'demand' && z.bottom < ctx.close; }).sort(function (a, b) { return b.top - a.top; })[0];
    var sup = zs.filter(function (z) { return z.type === 'supply' && z.top > ctx.close; }).sort(function (a, b) { return a.bottom - b.bottom; })[0];
    function freshTxt(z) { return z.tests === 0 ? 'fresh (untested)' : 'tested ' + z.tests + 'x'; }
    var pickLong = dem && (!sup || ctx.trend === 'up' || (ctx.trend === 'range' && ctx.close - dem.top < sup.bottom - ctx.close));
    if (pickLong) {
      var act = last.low <= dem.top && last.close >= dem.bottom && bull(last);
      plan = makePlan(ctx, { strategy: 'sd', dir: 'long', status: act ? 'active' : 'pending', entry: act ? last.close : dem.top, sl: dem.bottom - A * 0.2, base: 44 + (dem.tests === 0 ? 8 : 0) + Math.min(6, dem.strength * 2), reasons: ['Demand zone ' + freshTxt(dem) + ', impulse ' + dem.strength.toFixed(1) + 'x ATR'], targets: zoneTargets(zs.filter(function (z) { return z.type === 'supply'; }), 'long', dem.top) });
    } else if (sup) {
      var act2 = last.high >= sup.bottom && last.close <= sup.top && bear(last);
      plan = makePlan(ctx, { strategy: 'sd', dir: 'short', status: act2 ? 'active' : 'pending', entry: act2 ? last.close : sup.bottom, sl: sup.top + A * 0.2, base: 44 + (sup.tests === 0 ? 8 : 0) + Math.min(6, sup.strength * 2), reasons: ['Supply zone ' + freshTxt(sup) + ', impulse ' + sup.strength.toFixed(1) + 'x ATR'], targets: zoneTargets(zs.filter(function (z) { return z.type === 'demand'; }), 'short', sup.bottom) });
    }
    return { zones: zs.map(function (z) { return Z(z.top, z.bottom, z.t1, null, z.type, (z.type === 'demand' ? 'Demand' : 'Supply') + (z.tests === 0 ? ' (fresh)' : '')); }), markers: [], plan: plan };
  }

  // ---------- 3. SMC: BOS / CHoCH + order blocks ----------
  function smcStructure(ctx) {
    var c = ctx.c, n = ctx.n, L = 3, p = pivots(c, L, L);
    var hiQ = p.highs.slice(), loQ = p.lows.slice(), lastHigh = null, lastLow = null, trend = 0, events = [], obs = [];
    var hi = 0, lo = 0;
    for (var i = 0; i < n; i++) {
      while (hi < hiQ.length && hiQ[hi].i + L <= i) { lastHigh = { i: hiQ[hi].i, price: hiQ[hi].price, time: hiQ[hi].time, broken: false }; hi++; }
      while (lo < loQ.length && loQ[lo].i + L <= i) { lastLow = { i: loQ[lo].i, price: loQ[lo].price, time: loQ[lo].time, broken: false }; lo++; }
      if (lastHigh && !lastHigh.broken && c[i].close > lastHigh.price) {
        lastHigh.broken = true; var t = trend === -1 ? 'CHoCH' : 'BOS'; trend = 1;
        events.push({ i: i, time: c[i].time, dir: 1, type: t, level: lastHigh.price, from: lastHigh.time });
        for (var k = i - 1; k >= Math.max(0, i - 20); k--) if (bear(c[k])) { obs.push({ dir: 1, top: c[k].high, bottom: c[k].low, time: c[k].time, i: k, by: t, ev: i }); break; }
      }
      if (lastLow && !lastLow.broken && c[i].close < lastLow.price) {
        lastLow.broken = true; var t2 = trend === 1 ? 'CHoCH' : 'BOS'; trend = -1;
        events.push({ i: i, time: c[i].time, dir: -1, type: t2, level: lastLow.price, from: lastLow.time });
        for (var k2 = i - 1; k2 >= Math.max(0, i - 20); k2--) if (bull(c[k2])) { obs.push({ dir: -1, top: c[k2].high, bottom: c[k2].low, time: c[k2].time, i: k2, by: t2, ev: i }); break; }
      }
    }
    obs.forEach(function (ob) {
      ob.mitigated = false; ob.tapped = false;
      for (var m = ob.ev + 1; m < n; m++) {
        if (ob.dir === 1) { if (c[m].close < ob.bottom) { ob.mitigated = true; break; } if (c[m].low <= ob.top) ob.tapped = true; }
        else { if (c[m].close > ob.top) { ob.mitigated = true; break; } if (c[m].high >= ob.bottom) ob.tapped = true; }
      }
    });
    return { events: events, obs: obs, trend: trend };
  }
  function stratSMC(ctx) {
    var s = smcStructure(ctx), A = ctx.atr, last = ctx.last, plan = null;
    var live = s.obs.filter(function (o) { return !o.mitigated; }).slice(-4);
    var markers = s.events.slice(-6).map(function (e) {
      return { time: e.time, position: e.dir === 1 ? 'aboveBar' : 'belowBar', color: e.type === 'CHoCH' ? '#f0b90b' : (e.dir === 1 ? '#26a69a' : '#ef5350'), shape: e.dir === 1 ? 'arrowUp' : 'arrowDown', text: e.type };
    });
    var lastEv = s.events[s.events.length - 1];
    if (lastEv) {
      var ob = live.filter(function (o) { return o.dir === lastEv.dir; }).sort(function (a, b) { return lastEv.dir === 1 ? b.top - a.top : a.bottom - b.bottom; })
        .filter(function (o) { return lastEv.dir === 1 ? o.bottom < ctx.close : o.top > ctx.close; })[0];
      if (ob) {
        var dir = lastEv.dir === 1 ? 'long' : 'short';
        var inside = last.low <= ob.top && last.high >= ob.bottom;
        var act = inside && (dir === 'long' ? bull(last) : bear(last));
        var others = s.obs.filter(function (o) { return o.dir !== lastEv.dir && !o.mitigated; }).map(function (o) { return { top: o.top, bottom: o.bottom }; });
        var swingT = s.events.filter(function (e) { return e.dir === lastEv.dir; }).map(function (e) { return e.level; });
        plan = makePlan(ctx, {
          strategy: 'smc', dir: dir, status: act ? 'active' : 'pending',
          entry: act ? last.close : (dir === 'long' ? ob.top : ob.bottom), sl: dir === 'long' ? ob.bottom - A * 0.2 : ob.top + A * 0.2,
          base: 46 + (lastEv.type === 'CHoCH' ? 4 : 6) + (ob.tapped ? 0 : 6),
          reasons: [lastEv.type + ' ' + (lastEv.dir === 1 ? 'bullish' : 'bearish') + ' at ' + rnd(lastEv.level, ctx.dp), (ob.tapped ? 'Order block already tapped' : 'Unmitigated order block (first touch)')],
          targets: zoneTargets(others, dir, ctx.close).concat(swingT.filter(function (p) { return dir === 'long' ? p > ctx.close : p < ctx.close; }))
        });
      }
    }
    var zones = live.map(function (o) { return Z(o.top, o.bottom, o.time, null, o.dir === 1 ? 'bull_ob' : 'bear_ob', (o.dir === 1 ? 'Bullish OB' : 'Bearish OB') + ' (' + o.by + ')'); });
    return { zones: zones, markers: markers, plan: plan, structure: s.trend === 1 ? 'bullish' : s.trend === -1 ? 'bearish' : 'none' };
  }

  // ---------- 4. ICT Fair Value Gaps ----------
  function fvgs(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr, out = [];
    for (var i = 2; i < n; i++) {
      var a = c[i - 2], b = c[i];
      if (a.high < b.low && b.low - a.high >= A * 0.1) out.push({ dir: 1, top: b.low, bottom: a.high, time: a.time, i: i });
      if (a.low > b.high && a.low - b.high >= A * 0.1) out.push({ dir: -1, top: a.low, bottom: b.high, time: a.time, i: i });
    }
    return out.filter(function (g) {
      for (var m = g.i + 1; m < n; m++) {
        if (g.dir === 1 && c[m].low <= g.bottom) return false;
        if (g.dir === -1 && c[m].high >= g.top) return false;
      }
      return true;
    }).slice(-6);
  }
  function stratFVG(ctx) {
    var gs = fvgs(ctx), A = ctx.atr, last = ctx.last, plan = null;
    var bullG = gs.filter(function (g) { return g.dir === 1 && g.bottom < ctx.close; }).sort(function (a, b) { return b.top - a.top; })[0];
    var bearG = gs.filter(function (g) { return g.dir === -1 && g.top > ctx.close; }).sort(function (a, b) { return a.bottom - b.bottom; })[0];
    var useLong = bullG && (ctx.trend === 'up' || (ctx.trend === 'range' && (!bearG || ctx.close - bullG.top <= bearG.bottom - ctx.close)) || !bearG);
    if (useLong && bullG) {
      var act = last.low <= bullG.top && bull(last);
      plan = makePlan(ctx, { strategy: 'fvg', dir: 'long', status: act ? 'active' : 'pending', entry: act ? last.close : bullG.top, sl: bullG.bottom - A * 0.3, base: 46, reasons: ['Unfilled bullish FVG (' + rnd(bullG.bottom, ctx.dp) + ' - ' + rnd(bullG.top, ctx.dp) + ')'], targets: zoneTargets(gs.filter(function (g) { return g.dir === -1; }), 'long', bullG.top) });
    } else if (bearG) {
      var act2 = last.high >= bearG.bottom && bear(last);
      plan = makePlan(ctx, { strategy: 'fvg', dir: 'short', status: act2 ? 'active' : 'pending', entry: act2 ? last.close : bearG.bottom, sl: bearG.top + A * 0.3, base: 46, reasons: ['Unfilled bearish FVG (' + rnd(bearG.bottom, ctx.dp) + ' - ' + rnd(bearG.top, ctx.dp) + ')'], targets: zoneTargets(gs.filter(function (g) { return g.dir === 1; }), 'short', bearG.bottom) });
    }
    return { zones: gs.map(function (g) { return Z(g.top, g.bottom, g.time, null, g.dir === 1 ? 'bull_fvg' : 'bear_fvg', g.dir === 1 ? 'Bull FVG' : 'Bear FVG'); }), markers: [], plan: plan };
  }

  // ---------- 5. Liquidity sweep ----------
  function stratSweep(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr, p = pivots(c, 5, 5), sweeps = [];
    for (var i = Math.max(10, n - 40); i < n; i++) {
      p.lows.forEach(function (pl) {
        if (pl.i >= i - 3 || pl.i < i - 100) return;
        if (!(c[i].low < pl.price && c[i].close > pl.price)) return;
        for (var m = pl.i + 1; m < i; m++) if (c[m].low < pl.price) return;
        sweeps.push({ dir: 1, i: i, time: c[i].time, level: pl.price, lvlTime: pl.time, extreme: c[i].low });
      });
      p.highs.forEach(function (ph) {
        if (ph.i >= i - 3 || ph.i < i - 100) return;
        if (!(c[i].high > ph.price && c[i].close < ph.price)) return;
        for (var m = ph.i + 1; m < i; m++) if (c[m].high > ph.price) return;
        sweeps.push({ dir: -1, i: i, time: c[i].time, level: ph.price, lvlTime: ph.time, extreme: c[i].high });
      });
    }
    var markers = sweeps.slice(-4).map(function (s) { return { time: s.time, position: s.dir === 1 ? 'belowBar' : 'aboveBar', color: '#ab47bc', shape: 'circle', text: s.dir === 1 ? 'SSL' : 'BSL' }; });
    var zones = sweeps.slice(-4).map(function (s) { return Z(s.level, s.extreme, s.lvlTime, s.time + ctx.tfSec * 10, s.dir === 1 ? 'bull_sweep' : 'bear_sweep', s.dir === 1 ? 'Sell-side liquidity taken' : 'Buy-side liquidity taken'); });
    var lastS = sweeps[sweeps.length - 1], plan = null;
    if (lastS && lastS.i >= n - 12) {
      var dir = lastS.dir === 1 ? 'long' : 'short', valid = dir === 'long' ? ctx.close > lastS.extreme && ctx.close - lastS.level < A * 2.5 : ctx.close < lastS.extreme && lastS.level - ctx.close < A * 2.5;
      if (valid) {
        var srz = srLevels(ctx);
        plan = makePlan(ctx, { strategy: 'sweep', dir: dir, status: 'active', entry: ctx.close, sl: dir === 'long' ? lastS.extreme - A * 0.2 : lastS.extreme + A * 0.2, base: 50 + (lastS.i >= n - 4 ? 6 : 0), reasons: [(dir === 'long' ? 'Stops below swing low ' : 'Stops above swing high ') + rnd(lastS.level, ctx.dp) + ' were swept and price closed back inside', (n - 1 - lastS.i) + ' bars ago'], targets: zoneTargets(srz, dir, ctx.close) });
      }
    }
    return { zones: zones, markers: markers, plan: plan };
  }

  // ---------- 6. EMA 20/50/200 trend pullback ----------
  function stratEMA(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr, e20 = ctx.ema20, e50 = ctx.ema50, e200 = ctx.ema200, last = ctx.last, plan = null;
    var lines = [
      { name: 'EMA 20', color: '#42a5f5', data: c.map(function (k, i) { return e20[i] == null ? null : { time: k.time, value: e20[i] }; }).filter(Boolean) },
      { name: 'EMA 50', color: '#f0b90b', data: c.map(function (k, i) { return e50[i] == null ? null : { time: k.time, value: e50[i] }; }).filter(Boolean) },
      { name: 'EMA 200', color: '#ba68c8', data: c.map(function (k, i) { return e200[i] == null ? null : { time: k.time, value: e200[i] }; }).filter(Boolean) }
    ];
    var a20 = e20[n - 1], a50 = e50[n - 1], a200 = e200[n - 1] || a50;
    var zones = [];
    if (a20 && a50) zones.push(Z(Math.max(a20, a50), Math.min(a20, a50), c[Math.max(0, n - 20)].time, null, 'ema', 'EMA 20-50 pullback zone'));
    var up = a20 > a50 && a50 > a200 && ctx.close > a200, dn = a20 < a50 && a50 < a200 && ctx.close < a200;
    var srz = srLevels(ctx);
    if (up) {
      var touched = false, lowMin = Infinity;
      for (var i = n - 5; i < n; i++) { if (c[i].low <= e20[i] + A * 0.1) touched = true; lowMin = Math.min(lowMin, c[i].low); }
      if (touched && ctx.close > a20 && bull(last)) plan = makePlan(ctx, { strategy: 'ema', dir: 'long', status: 'active', entry: ctx.close, sl: Math.min(lowMin, a50) - A * 0.3, base: 52, reasons: ['EMA 20 > 50 > 200 stacked bullish', 'Pullback to EMA 20 rejected with bullish close'], targets: zoneTargets(srz, 'long', ctx.close) });
      else plan = makePlan(ctx, { strategy: 'ema', dir: 'long', status: 'pending', entry: a20, sl: a50 - A * 0.5, base: 44, reasons: ['EMA 20 > 50 > 200 stacked bullish', 'Wait for pullback into EMA 20-50'], targets: zoneTargets(srz, 'long', a20) });
    } else if (dn) {
      var touched2 = false, hiMax = -Infinity;
      for (var j = n - 5; j < n; j++) { if (c[j].high >= e20[j] - A * 0.1) touched2 = true; hiMax = Math.max(hiMax, c[j].high); }
      if (touched2 && ctx.close < a20 && bear(last)) plan = makePlan(ctx, { strategy: 'ema', dir: 'short', status: 'active', entry: ctx.close, sl: Math.max(hiMax, a50) + A * 0.3, base: 52, reasons: ['EMA 20 < 50 < 200 stacked bearish', 'Pullback to EMA 20 rejected with bearish close'], targets: zoneTargets(srz, 'short', ctx.close) });
      else plan = makePlan(ctx, { strategy: 'ema', dir: 'short', status: 'pending', entry: a20, sl: a50 + A * 0.5, base: 44, reasons: ['EMA 20 < 50 < 200 stacked bearish', 'Wait for pullback into EMA 20-50'], targets: zoneTargets(srz, 'short', a20) });
    }
    return { zones: zones, markers: [], plan: plan, lines: lines, note: up ? 'EMAs stacked bullish' : dn ? 'EMAs stacked bearish' : 'EMAs not stacked - no pullback trade' };
  }

  // ---------- 7. Breakout & retest ----------
  function stratBreakout(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr, levels = srLevels(ctx), best = null;
    levels.forEach(function (z) {
      for (var j = n - 1; j >= Math.max(1, n - 60); j--) {
        if (c[j].close > z.top && c[j - 1].close <= z.top && ctx.close > z.bottom) { if (!best || j > best.j) best = { z: z, j: j, dir: 1 }; break; }
        if (c[j].close < z.bottom && c[j - 1].close >= z.bottom && ctx.close < z.top) { if (!best || j > best.j) best = { z: z, j: j, dir: -1 }; break; }
      }
    });
    var zones = [], markers = [], plan = null;
    if (best) {
      var z = best.z, dir = best.dir === 1 ? 'long' : 'short', retest = -1;
      for (var m = best.j + 1; m < n; m++) {
        if (best.dir === 1 && c[m].low <= z.top + A * 0.25 && c[m].close > z.bottom) retest = m;
        if (best.dir === -1 && c[m].high >= z.bottom - A * 0.25 && c[m].close < z.top) retest = m;
      }
      zones.push(Z(z.top, z.bottom, z.t1, null, best.dir === 1 ? 'retest_long' : 'retest_short', 'Broken ' + (best.dir === 1 ? 'resistance -> support' : 'support -> resistance')));
      markers.push({ time: c[best.j].time, position: best.dir === 1 ? 'aboveBar' : 'belowBar', color: '#42a5f5', shape: best.dir === 1 ? 'arrowUp' : 'arrowDown', text: 'Breakout' });
      if (retest > 0) markers.push({ time: c[retest].time, position: best.dir === 1 ? 'belowBar' : 'aboveBar', color: '#42a5f5', shape: 'circle', text: 'Retest' });
      var act = retest >= n - 6 && (best.dir === 1 ? bull(ctx.last) && ctx.close > z.top : bear(ctx.last) && ctx.close < z.bottom);
      var others = levels.filter(function (q) { return q !== z; });
      plan = makePlan(ctx, { strategy: 'breakout', dir: dir, status: act ? 'active' : 'pending', entry: act ? ctx.close : (best.dir === 1 ? z.top : z.bottom), sl: best.dir === 1 ? z.bottom - A * 0.3 : z.top + A * 0.3, base: 46 + (retest > 0 ? 6 : 0), reasons: ['Close ' + (best.dir === 1 ? 'above' : 'below') + ' level ' + rnd(best.dir === 1 ? z.top : z.bottom, ctx.dp) + ' ' + (n - 1 - best.j) + ' bars ago', retest > 0 ? 'Level retested and held' : 'Waiting for retest of the broken level'], targets: zoneTargets(others, dir, ctx.close) });
    }
    return { zones: zones, markers: markers, plan: plan };
  }

  // ---------- 8. Fibonacci retracement ----------
  function stratFib(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr, start = Math.max(0, n - 120), hiI = start, loI = start;
    for (var i = start; i < n; i++) { if (c[i].high > c[hiI].high) hiI = i; if (c[i].low < c[loI].low) loI = i; }
    var hi = c[hiI].high, lo = c[loI].low, R = hi - lo;
    if (R < A * 3) return { zones: [], markers: [], plan: null, levels: [], note: 'No clear swing to measure' };
    var up = loI < hiI, t1 = c[Math.min(hiI, loI)].time, levels = [];
    function lvl(r) { return up ? hi - R * r : lo + R * r; }
    [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].forEach(function (r) { levels.push({ price: lvl(r), label: 'Fib ' + r }); });
    [-0.272, -0.618].forEach(function (r) { levels.push({ price: lvl(r), label: 'Ext ' + (1 - r).toFixed(3) }); });
    var g1 = lvl(0.5), g2 = lvl(0.618), plan = null, dir = up ? 'long' : 'short';
    var zones = [Z(g1, g2, t1, null, up ? 'golden_long' : 'golden_short', 'Golden zone 0.5-0.618')];
    var inZone = ctx.close <= Math.max(g1, g2) && ctx.close >= Math.min(g1, g2);
    var invalid = up ? ctx.close < lvl(0.786) : ctx.close > lvl(0.786);
    var beyond = up ? ctx.close > Math.max(g1, g2) : ctx.close < Math.min(g1, g2);
    if (!invalid && (inZone || beyond)) {
      var entry = inZone ? ctx.close : (g1 + g2) / 2, sl = up ? lvl(0.786) - A * 0.3 : lvl(0.786) + A * 0.3;
      var act = inZone && (up ? bull(ctx.last) : bear(ctx.last));
      plan = makePlan(ctx, { strategy: 'fib', dir: dir, status: act ? 'active' : 'pending', entry: act ? ctx.close : entry, sl: sl, base: 46 + (inZone ? 4 : 0), fixedTp: [up ? hi : lo, lvl(-0.272), lvl(-0.618)], reasons: ['Swing ' + (up ? 'up' : 'down') + ' ' + rnd(lo, ctx.dp) + ' -> ' + rnd(hi, ctx.dp) + ' (' + (R / A).toFixed(1) + 'x ATR)', inZone ? 'Price is in the 0.5-0.618 golden zone' : 'Limit order in the golden zone'] });
    }
    return { zones: zones, markers: [], plan: plan, levels: levels };
  }

  // ---------- 9. RSI divergence ----------
  function stratRSI(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr, R = ctx.rsi, p = pivots(c, 3, 3), found = null;
    var lows = p.lows.filter(function (x) { return x.i >= n - 80; }), highs = p.highs.filter(function (x) { return x.i >= n - 80; });
    for (var a = lows.length - 1; a >= 1 && !found; a--) {
      var L2 = lows[a], L1 = lows[a - 1];
      if (L2.i < n - 25) break;
      if (R[L1.i] != null && R[L2.i] != null && L2.price < L1.price && R[L2.i] > R[L1.i] && R[L2.i] < 45) found = { dir: 1, p1: L1, p2: L2 };
    }
    var fh = null;
    for (var b = highs.length - 1; b >= 1 && !fh; b--) {
      var H2 = highs[b], H1 = highs[b - 1];
      if (H2.i < n - 25) break;
      if (R[H1.i] != null && R[H2.i] != null && H2.price > H1.price && R[H2.i] < R[H1.i] && R[H2.i] > 55) fh = { dir: -1, p1: H1, p2: H2 };
    }
    if (fh && (!found || fh.p2.i > found.p2.i)) found = fh;
    var zones = [], markers = [], plan = null, rv = R[n - 1];
    if (found) {
      var d = found.dir, dir = d === 1 ? 'long' : 'short';
      markers.push({ time: found.p1.time, position: d === 1 ? 'belowBar' : 'aboveBar', color: '#f0b90b', shape: 'circle', text: 'RSI ' + R[found.p1.i].toFixed(0) });
      markers.push({ time: found.p2.time, position: d === 1 ? 'belowBar' : 'aboveBar', color: '#f0b90b', shape: d === 1 ? 'arrowUp' : 'arrowDown', text: 'Div ' + R[found.p2.i].toFixed(0) });
      zones.push(Z(found.p2.price, found.p2.price + d * A * 0.5, found.p1.time, null, d === 1 ? 'div_long' : 'div_short', (d === 1 ? 'Bullish' : 'Bearish') + ' RSI divergence'));
      var valid = d === 1 ? ctx.close > found.p2.price : ctx.close < found.p2.price;
      if (valid) plan = makePlan(ctx, { strategy: 'rsi', dir: dir, status: 'active', entry: ctx.close, sl: found.p2.price - d * A * 0.3, base: 44 + (n - 1 - found.p2.i <= 8 ? 6 : 0), reasons: ['Price ' + (d === 1 ? 'lower low' : 'higher high') + ' but RSI ' + (d === 1 ? 'higher low' : 'lower high') + ' (' + R[found.p1.i].toFixed(0) + ' -> ' + R[found.p2.i].toFixed(0) + ')'], targets: zoneTargets(srLevels(ctx), dir, ctx.close) });
    }
    return { zones: zones, markers: markers, plan: plan, note: 'RSI(14) now ' + (rv == null ? '-' : rv.toFixed(1)) };
  }

  // ---------- 10. London / NY session breakout (UTC+8) ----------
  var MYT = 8 * 3600;
  function stratSession(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr;
    if (ctx.tfSec > 3600) return { zones: [], markers: [], plan: null, note: 'Session breakout needs 1h or lower timeframe' };
    var lastT = c[n - 1].time, day = Math.floor((lastT + MYT) / 86400) * 86400 - MYT;
    var asiaS = day + 7 * 3600, asiaE = day + 15 * 3600;
    if (lastT < asiaS + 3600) { day -= 86400; asiaS -= 86400; asiaE -= 86400; }
    var rng = c.filter(function (k) { return k.time >= asiaS && k.time < asiaE; });
    if (rng.length < 3) return { zones: [], markers: [], plan: null, note: 'Not enough Asia-session candles loaded' };
    var hi = Math.max.apply(null, rng.map(function (k) { return k.high; })), lo = Math.min.apply(null, rng.map(function (k) { return k.low; })), mid = (hi + lo) / 2;
    var zones = [Z(hi, lo, asiaS, asiaE, 'session', 'Asia range 07:00-15:00 MYT')], markers = [], plan = null;
    var after = c.filter(function (k) { return k.time >= asiaE && k.time < asiaE + 10 * 3600; });
    var br = null;
    for (var i = 0; i < after.length; i++) {
      if (after[i].close > hi) { br = { dir: 1, k: after[i] }; break; }
      if (after[i].close < lo) { br = { dir: -1, k: after[i] }; break; }
    }
    var sl, wide = (hi - lo) > A * 4;
    if (br) {
      var hr = ((br.k.time + MYT) % 86400) / 3600, sess = hr >= 21 || hr < 2 ? 'NY' : 'London';
      markers.push({ time: br.k.time, position: br.dir === 1 ? 'aboveBar' : 'belowBar', color: '#42a5f5', shape: br.dir === 1 ? 'arrowUp' : 'arrowDown', text: sess + ' BO' });
      var dir = br.dir === 1 ? 'long' : 'short';
      var buf = Math.min((hi - lo) / 2, A * 1.5);
      sl = br.dir === 1 ? hi - buf - A * 0.2 : lo + buf + A * 0.2;
      var stopped = br.dir === 1 ? c.some(function (k) { return k.time > br.k.time && k.low < sl; }) : c.some(function (k) { return k.time > br.k.time && k.high > sl; });
      if (!stopped) {
        var near = br.dir === 1 ? ctx.close - hi < A * 1.5 : lo - ctx.close < A * 1.5;
        plan = makePlan(ctx, { strategy: 'session', dir: dir, status: near ? 'active' : 'pending', entry: near ? ctx.close : (br.dir === 1 ? hi : lo), sl: sl, base: 48, reasons: [sess + ' session closed ' + (br.dir === 1 ? 'above' : 'below') + ' the Asia range', near ? 'Price still near the range edge' : 'Extended - wait for retest of range edge'], targets: [] });
      } else zones[0].label += ' (breakout failed)';
    } else if (lastT < asiaE + 10 * 3600) {
      var d = ctx.trend === 'down' ? 'short' : 'long';
      plan = makePlan(ctx, { strategy: 'session', dir: d, status: 'pending', entry: d === 'long' ? hi + A * 0.1 : lo - A * 0.1, sl: d === 'long' ? hi - Math.min((hi - lo) / 2, A * 1.5) - A * 0.1 : lo + Math.min((hi - lo) / 2, A * 1.5) + A * 0.1, base: 40, reasons: ['No breakout yet - ' + (d === 'long' ? 'buy stop above' : 'sell stop below') + ' the Asia range (London opens 15:00-16:00 MYT, NY ~21:30 MYT)'], targets: [] });
    }
    return { zones: zones, markers: markers, plan: plan };
  }


  // ---------- 11-14. Quasimodo (QM Buy / QM Sell / QM TR) + Trendline ----------
  function swingSeq(c, L) {
    var p = pivots(c, L, L), out = [];
    var all = p.highs.map(function (x) { return { i: x.i, price: x.price, time: x.time, t: 'H' }; })
      .concat(p.lows.map(function (x) { return { i: x.i, price: x.price, time: x.time, t: 'L' }; }))
      .sort(function (a, b) { return a.i - b.i; });
    all.forEach(function (s) {
      var last = out[out.length - 1];
      if (last && last.t === s.t) { if ((s.t === 'H' && s.price > last.price) || (s.t === 'L' && s.price < last.price)) out[out.length - 1] = s; }
      else out.push(s);
    });
    return out;
  }
  function findQMs(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr, s = swingSeq(c, 3), res = [];
    for (var k = 0; k + 2 < s.length; k++) {
      var a = s[k], b = s[k + 1], d = s[k + 2];
      var bullQ = a.t === 'L' && b.t === 'H' && d.t === 'L' && d.price < a.price - A * 0.2;
      var bearQ = a.t === 'H' && b.t === 'L' && d.t === 'H' && d.price > a.price + A * 0.2;
      if (!bullQ && !bearQ) continue;
      var brk = -1;
      for (var m = d.i + 1; m < n && m <= d.i + 60; m++) {
        if (bullQ && c[m].close > b.price) { brk = m; break; }
        if (bearQ && c[m].close < b.price) { brk = m; break; }
        if (bullQ && c[m].close < d.price) break;
        if (bearQ && c[m].close > d.price) break;
      }
      if (brk < 0) continue;
      var failAt = -1, filled = -1;
      for (var m2 = brk + 1; m2 < n; m2++) {
        if (bullQ) { if (c[m2].close < d.price) { failAt = m2; break; } if (filled < 0 && c[m2].low <= a.price) filled = m2; }
        else { if (c[m2].close > d.price) { failAt = m2; break; } if (filled < 0 && c[m2].high >= a.price) filled = m2; }
      }
      res.push({ dir: bullQ ? 1 : -1, prev: s[k - 1] || null, ls: a, mid: b, head: d, brk: brk, filled: filled, failAt: failAt });
    }
    return res;
  }
  function qmDrawing(ctx, q, faded) {
    var c = ctx.c, A = ctx.atr, bullQ = q.dir === 1, col = faded ? '#5d606b' : '#ffa726';
    var pts = [];
    if (q.prev) pts.push({ time: q.prev.time, value: q.prev.price });
    pts.push({ time: q.ls.time, value: q.ls.price }, { time: q.mid.time, value: q.mid.price }, { time: q.head.time, value: q.head.price }, { time: c[q.brk].time, value: c[q.brk].close });
    var markers = [
      { time: q.ls.time, position: bullQ ? 'belowBar' : 'aboveBar', color: col, shape: 'circle', text: 'LS' },
      { time: q.head.time, position: bullQ ? 'belowBar' : 'aboveBar', color: col, shape: 'circle', text: 'Head' },
      { time: c[q.brk].time, position: bullQ ? 'aboveBar' : 'belowBar', color: col, shape: bullQ ? 'arrowUp' : 'arrowDown', text: 'QM break' }
    ];
    var L = q.ls.price;
    var zone = Z(bullQ ? L + A * 0.25 : L - A * 0.25, bullQ ? L - A * 0.1 : L + A * 0.1, q.ls.time, null, faded ? 'qml_faded' : (bullQ ? 'qml_long' : 'qml_short'), faded ? 'Failed QML' : 'QML ' + rnd(L, ctx.dp));
    return { line: { name: faded ? 'Failed QM' : 'QM', color: col, data: pts, pine: true, style: faded ? 'dashed' : 'solid' }, markers: markers, zone: zone };
  }
  function qmTargets(ctx, dir, from) {
    var p = pivots(ctx.c, 4, 4), lv = dir === 'long' ? p.highs.map(function (x) { return x.price; }).filter(function (v) { return v > from; }) : p.lows.map(function (x) { return x.price; }).filter(function (v) { return v < from; });
    return lv.concat(zoneTargets(srLevels(ctx), dir, from));
  }
  function qmSetup(ctx, q, id, label) {
    var A = ctx.atr, last = ctx.last, n = ctx.n, bullQ = q.dir === 1, L = q.ls.price, dir = bullQ ? 'long' : 'short';
    var dr = qmDrawing(ctx, q, false), plan = null, age = n - 1 - q.brk;
    var atLevel = bullQ ? (last.low <= L + A * 0.2 && last.close > L - A * 0.1) : (last.high >= L - A * 0.2 && last.close < L + A * 0.1);
    var act = atLevel && (bullQ ? bull(last) : bear(last));
    var waiting = bullQ ? ctx.close > L : ctx.close < L;
    if (act || waiting) plan = makePlan(ctx, {
      strategy: id, dir: dir, status: act ? 'active' : 'pending', entry: act ? ctx.close : L,
      sl: bullQ ? q.head.price - A * 0.3 : q.head.price + A * 0.3, base: 50 + (q.filled < 0 ? 6 : 0) + (age <= 30 ? 4 : 0),
      reasons: [label + ': ' + (bullQ ? 'lower low (head ' + rnd(q.head.price, ctx.dp) + ') then close above ' : 'higher high (head ' + rnd(q.head.price, ctx.dp) + ') then close below ') + rnd(q.mid.price, ctx.dp), 'Entry at QML (left shoulder) ' + rnd(L, ctx.dp) + (q.filled < 0 ? ' - first retest' : ' - already retested once'), 'Stop beyond the head'],
      targets: qmTargets(ctx, dir, L)
    });
    return { zones: [dr.zone], markers: dr.markers, lines: [dr.line], plan: plan };
  }
  function latestQM(ctx, dir, needValid) {
    var qs = findQMs(ctx).filter(function (q) { return q.dir === dir && q.brk >= ctx.n - 120 && (!needValid || q.failAt < 0); });
    return qs[qs.length - 1] || null;
  }
  function stratQMBuy(ctx) {
    var q = latestQM(ctx, 1, true);
    if (!q) return { zones: [], markers: [], plan: null, note: 'No active bullish QM in the last 120 bars' };
    return qmSetup(ctx, q, 'qmbuy', 'Bullish QM');
  }
  function stratQMSell(ctx) {
    var q = latestQM(ctx, -1, true);
    if (!q) return { zones: [], markers: [], plan: null, note: 'No active bearish QM in the last 120 bars' };
    return qmSetup(ctx, q, 'qmsell', 'Bearish QM');
  }
  function stratQMTR(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr, last = ctx.last;
    var qs = findQMs(ctx).filter(function (q) { return q.failAt >= 0 && q.failAt >= n - 40; });
    var q = qs[qs.length - 1];
    if (!q) return { zones: [], markers: [], plan: null, note: 'No failed QM in the last 40 bars' };
    var failedBuy = q.dir === 1, dir = failedBuy ? 'short' : 'long', H = q.head.price, L = q.ls.price;
    var dr = qmDrawing(ctx, q, true);
    var sl = failedBuy ? Math.max(L, H) + A * 0.3 : Math.min(L, H) - A * 0.3;
    var stopped = false, retest = -1;
    for (var m = q.failAt + 1; m < n; m++) {
      if (failedBuy) { if (c[m].high > sl) { stopped = true; break; } if (c[m].high >= H - A * 0.2) retest = m; }
      else { if (c[m].low < sl) { stopped = true; break; } if (c[m].low <= H + A * 0.2) retest = m; }
    }
    var lbl = failedBuy ? 'QM TR (failed QM Buy -> Sell)' : 'QM TR (failed QM Sell -> Buy)';
    var markers = dr.markers.concat([{ time: c[q.failAt].time, position: failedBuy ? 'aboveBar' : 'belowBar', color: failedBuy ? '#ef5350' : '#26a69a', shape: failedBuy ? 'arrowDown' : 'arrowUp', text: 'QM failed' }]);
    var zones = [dr.zone, Z(H + A * 0.15, H - A * 0.15, q.head.time, null, failedBuy ? 'qmtr_short' : 'qmtr_long', 'Broken head - flip level')];
    var plan = null;
    if (!stopped) {
      var act = (retest >= n - 4 || q.failAt >= n - 2) && (failedBuy ? bear(last) && ctx.close < H : bull(last) && ctx.close > H);
      var waiting = failedBuy ? ctx.close < H : ctx.close > H;
      if (act || waiting) plan = makePlan(ctx, {
        strategy: 'qmtr', dir: dir, status: act ? 'active' : 'pending', entry: act ? ctx.close : H, sl: sl, base: 52 + (n - 1 - q.failAt <= 10 ? 4 : 0),
        reasons: [lbl, (failedBuy ? 'Candle closed below the QM head ' : 'Candle closed above the QM head ') + rnd(H, ctx.dp) + ' ' + (n - 1 - q.failAt) + ' bars ago - trapped traders', retest > 0 ? 'Head level retested from the other side' : 'Entry on retest of the broken head', 'Stop beyond the QML plus ATR buffer'],
        targets: qmTargets(ctx, dir, H)
      });
    }
    return { zones: zones, markers: markers, lines: [dr.line], plan: plan, label: lbl, note: stopped ? 'Flip trade already stopped out' : null };
  }
  function findTrendline(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr, p = pivots(c, 4, 4), tol = A * 0.3, best = null;
    [['L', p.lows], ['H', p.highs]].forEach(function (pair) {
      var t = pair[0], pts = pair[1].filter(function (x) { return x.i >= n - 220; });
      for (var ai = 0; ai < pts.length; ai++) for (var bi = ai + 1; bi < pts.length; bi++) {
        var a = pts[ai], b = pts[bi];
        if (b.i - a.i < 8) continue;
        if (t === 'L' && b.price <= a.price) continue;
        if (t === 'H' && b.price >= a.price) continue;
        var slope = (b.price - a.price) / (b.i - a.i), val = function (i) { return a.price + slope * (i - a.i); };
        var brokenAt = -1;
        for (var m = a.i; m < n; m++) {
          if (t === 'L' && c[m].close < val(m) - A * 0.3) { brokenAt = m; break; }
          if (t === 'H' && c[m].close > val(m) + A * 0.3) { brokenAt = m; break; }
        }
        if (brokenAt >= 0 && (brokenAt <= b.i || brokenAt < n - 25)) continue;
        var end = brokenAt >= 0 ? brokenAt : n;
        var touches = pts.filter(function (x) { return x.i >= a.i && x.i < end && Math.abs(x.price - val(x.i)) <= tol; });
        if (touches.length < 3) continue;
        var score = touches.length * 10 + touches[touches.length - 1].i / n * 8;
        if (!best || score > best.score) best = { t: t, a: a, b: b, slope: slope, val: val, touches: touches, brokenAt: brokenAt, score: score };
      }
    });
    return best;
  }
  function stratTrendline(ctx) {
    var c = ctx.c, n = ctx.n, A = ctx.atr, last = ctx.last, tl = findTrendline(ctx);
    if (!tl) return { zones: [], markers: [], plan: null, note: 'No trendline with 3+ swing touches' };
    var sup = tl.t === 'L', now = tl.val(n - 1), col = sup ? '#26a69a' : '#ef5350';
    var line = { name: sup ? 'Rising trendline' : 'Falling trendline', color: col, data: [{ time: tl.a.time, value: tl.a.price }, { time: c[n - 1].time, value: now }], pine: true, extend: true, style: 'solid' };
    var markers = tl.touches.slice(-5).map(function (x) { return { time: x.time, position: sup ? 'belowBar' : 'aboveBar', color: col, shape: 'circle', text: 'T' }; });
    var plan = null, base = 46 + Math.min(3, tl.touches.length - 3) * 4;
    if (tl.brokenAt < 0) {
      var near = sup ? (last.low <= now + A * 0.3 && last.close >= now - A * 0.1) : (last.high >= now - A * 0.3 && last.close <= now + A * 0.1);
      var act = near && (sup ? bull(last) : bear(last)), lo5 = Math.min.apply(null, c.slice(-5).map(function (k) { return k.low; })), hi5 = Math.max.apply(null, c.slice(-5).map(function (k) { return k.high; }));
      plan = makePlan(ctx, {
        strategy: 'trendline', dir: sup ? 'long' : 'short', status: act ? 'active' : 'pending', entry: act ? ctx.close : now,
        sl: sup ? (act ? Math.min(lo5, now) : now) - A * 0.6 : (act ? Math.max(hi5, now) : now) + A * 0.6, base: base,
        reasons: [(sup ? 'Rising support' : 'Falling resistance') + ' trendline with ' + tl.touches.length + ' swing touches', act ? 'Bounce candle off the line' : 'Limit at the line - wait for the touch'],
        targets: zoneTargets(srLevels(ctx), sup ? 'long' : 'short', now)
      });
    } else {
      markers.push({ time: c[tl.brokenAt].time, position: sup ? 'belowBar' : 'aboveBar', color: '#42a5f5', shape: sup ? 'arrowDown' : 'arrowUp', text: 'TL break' });
      var retest = -1, ext = sup ? -Infinity : Infinity;
      for (var m = tl.brokenAt + 1; m < n; m++) {
        if (sup) { ext = Math.max(ext, c[m].high); if (c[m].high >= tl.val(m) - A * 0.2) retest = m; }
        else { ext = Math.min(ext, c[m].low); if (c[m].low <= tl.val(m) + A * 0.2) retest = m; }
      }
      var dir = sup ? 'short' : 'long', valid = sup ? ctx.close < now + A * 0.3 : ctx.close > now - A * 0.3;
      if (valid) {
        var act2 = retest >= n - 4 && (sup ? bear(last) && ctx.close < now : bull(last) && ctx.close > now);
        var slp = sup ? Math.max(isFinite(ext) ? ext : now, now) + A * 0.3 : Math.min(isFinite(ext) ? ext : now, now) - A * 0.3;
        plan = makePlan(ctx, { strategy: 'trendline', dir: dir, status: act2 ? 'active' : 'pending', entry: act2 ? ctx.close : now, sl: slp, base: base + (retest > 0 ? 4 : 0), reasons: ['Trendline (' + tl.touches.length + ' touches) broken ' + (n - 1 - tl.brokenAt) + ' bars ago', retest > 0 ? 'Line retested from the other side' : 'Wait for retest of the broken line'], targets: zoneTargets(srLevels(ctx), dir, now) });
      }
    }
    return { zones: [], markers: markers, lines: [line], plan: plan };
  }

  // ---------- registry ----------
  var STRATEGIES = [
    { id: 'sr', name: 'Support & Resistance', fn: stratSR, keywords: ['support', 'resistance', 's/r', 'sr zone', 'key level', 'levels'], desc: 'Clusters swing highs/lows that price reacted to at least twice into zones. Buy rejection at support, sell rejection at resistance.' },
    { id: 'sd', name: 'Supply & Demand', fn: stratSD, keywords: ['supply', 'demand', 's&d', 'rally base', 'drop base'], desc: 'Finds small-bodied base candles followed by an impulsive move (>=1.2x ATR). Fresh, unbroken zones are where institutions likely left orders.' },
    { id: 'smc', name: 'SMC Order Blocks + BOS/CHoCH', fn: stratSMC, keywords: ['smc', 'order block', 'ob', 'bos', 'choch', 'structure', 'smart money', 'break of structure'], desc: 'Tracks market structure: close beyond the last swing = BOS (with trend) or CHoCH (trend flip). The last opposite candle before the break is the order block.' },
    { id: 'fvg', name: 'ICT Fair Value Gaps', fn: stratFVG, keywords: ['fvg', 'fair value', 'imbalance', 'ict', 'gap'], desc: 'Three-candle imbalances where candle 1 and candle 3 wicks do not overlap. Price often returns to rebalance them.' },
    { id: 'sweep', name: 'Liquidity Sweep', fn: stratSweep, keywords: ['liquidity', 'sweep', 'stop hunt', 'grab', 'bsl', 'ssl', 'turtle soup'], desc: 'A wick takes out a prior swing high/low (where stops sit) and closes back inside - a classic reversal trigger.' },
    { id: 'ema', name: 'EMA 20/50/200 Pullback', fn: stratEMA, keywords: ['ema', 'moving average', 'pullback', 'trend'], desc: 'Only trades when EMA 20/50/200 are stacked. Enters on a pullback to the EMA 20-50 band in the trend direction.' },
    { id: 'breakout', name: 'Breakout & Retest', fn: stratBreakout, keywords: ['breakout', 'retest', 'break and retest', 'flip'], desc: 'A level is broken with a candle close, then retested from the other side (resistance becomes support or vice versa).' },
    { id: 'fib', name: 'Fibonacci Golden Zone', fn: stratFib, keywords: ['fib', 'fibonacci', 'golden zone', '0.618', 'retracement', 'ote'], desc: 'Measures the last 120-bar swing and buys/sells the 0.5-0.618 retracement, stop beyond 0.786, targets the swing extreme and 1.272/1.618 extensions.' },
    { id: 'rsi', name: 'RSI Divergence', fn: stratRSI, keywords: ['rsi', 'divergence', 'div', 'overbought', 'oversold'], desc: 'Price makes a lower low (higher high) while RSI(14) makes a higher low (lower high) - momentum is fading.' },
    { id: 'qmbuy', name: 'QM Buy', fn: stratQMBuy, keywords: ['qm buy', 'quasimodo buy', 'bullish qm', 'qml buy', 'bullish quasimodo'], desc: 'Bullish Quasimodo: lower low (head) then a close above the prior high. Buy limit at the left-shoulder low (QML), stop below the head.' },
    { id: 'qmsell', name: 'QM Sell', fn: stratQMSell, keywords: ['qm sell', 'quasimodo sell', 'bearish qm', 'qml sell', 'bearish quasimodo'], desc: 'Bearish Quasimodo: higher high (head) then a close below the prior low. Sell limit at the left-shoulder high (QML), stop above the head.' },
    { id: 'qmtr', name: 'QM TR', fn: stratQMTR, keywords: ['qm tr', 'qmtr', 'failed qm', 'qm trap', 'quasimodo trap'], desc: 'Failed-QM reversal trap: when a QM Buy closes below its head it flips to a Sell (and a failed QM Sell flips to a Buy). Entry on the retest of the broken head, stop beyond the QML.' },
    { id: 'trendline', name: 'Trendline', fn: stratTrendline, keywords: ['trendline', 'trend line', 'tl bounce', 'tl break'], desc: 'Auto trendline through 3+ swing touches. Trades the bounce off an intact line, or the break and retest of a broken one.' },
    { id: 'session', name: 'London/NY Session Breakout', fn: stratSession, keywords: ['session', 'london', 'new york', 'ny', 'asia', 'asian range', 'open'], desc: 'Marks the Asia range (07:00-15:00 MYT) and trades the first London/NY candle close outside it.' }
  ];

  function runStrategy(id, candles, opts) {
    if (!candles || candles.length < 60) throw new Error('Need at least 60 candles');
    var ctx = buildContext(candles, opts);
    if (id === 'auto') return runAuto(ctx);
    var s = STRATEGIES.filter(function (x) { return x.id === id; })[0];
    if (!s) throw new Error('Unknown strategy ' + id);
    return finish(s, s.fn(ctx), ctx);
  }
  function finish(s, r, ctx) {
    r.id = s.id; r.name = s.name; if (r.label) r.name = r.label; if (r.plan) { r.plan.strategy = s.id; r.plan.strategyName = s.name; } r.desc = s.desc; r.zones = r.zones || []; r.markers = r.markers || []; r.lines = r.lines || []; r.levels = r.levels || [];
    r.zones.forEach(function (z) { z.top = rnd(z.top, ctx.dp); z.bottom = rnd(z.bottom, ctx.dp); });
    r.context = { close: ctx.close, atr: rnd(ctx.atr, ctx.dp), trend: ctx.trend, rsi: ctx.rsi[ctx.n - 1] == null ? null : Math.round(ctx.rsi[ctx.n - 1] * 10) / 10, dp: ctx.dp };
    return r;
  }
  function runAuto(ctx) {
    var results = STRATEGIES.map(function (s) {
      try { return finish(s, s.fn(ctx), ctx); } catch (e) { return { id: s.id, name: s.name, zones: [], markers: [], plan: null, error: String(e && e.message || e) }; }
    });
    var plans = results.filter(function (r) { return r.plan; });
    var tol = ctx.atr * 0.3;
    plans.forEach(function (r) {
      var p = r.plan, bonus = 0, conf = [];
      results.forEach(function (o) {
        if (o === r) return;
        var hit = o.zones.some(function (z) { var zc = zoneColor(z.type), against = (zc === '#26a69a' && p.direction === 'short') || (zc === '#ef5350' && p.direction === 'long'); return !against && p.entry <= z.top + tol && p.entry >= z.bottom - tol; });
        if (hit) { bonus += 4; conf.push('zone'); }
        if (o.plan) { if (o.plan.direction === p.direction) { bonus += 2; conf.push('agree'); } else bonus -= 3; }
      });
      bonus = Math.max(-15, Math.min(18, bonus));
      r.confluence = { score: Math.max(5, Math.min(90, p.confidence + bonus)), bonus: bonus, with: conf };
    });
    plans.sort(function (a, b) { return b.confluence.score - a.confluence.score; });
    var best = plans[0] || null, zones = [], markers = [], levels = [], lines = [];
    if (best) {
      // single-strategy drawing: only the winning strategy's own objects
      zones = best.zones.slice(); markers = best.markers.slice(); levels = best.levels || []; lines = best.lines || [];
    }
    var agreeN = best ? best.confluence.with.filter(function (x) { return x === 'agree'; }).length : 0, zoneN = best ? best.confluence.with.filter(function (x) { return x === 'zone'; }).length : 0;
    var plan = best ? Object.assign({}, best.plan, { confidence: best.confluence.score, ownConfidence: best.plan.confidence, reasons: best.plan.reasons.concat(['Selected by Auto: ' + agreeN + ' other strategies point the same way' + (zoneN ? ', ' + zoneN + ' have a zone at this entry' : '') + ' (score ' + best.confluence.score + '%)']), strategy: best.id, strategyName: best.name }) : null;
    return {
      id: 'auto', name: 'Auto (best confluence)', desc: 'Runs every strategy and picks the setup with the most confluence.',
      zones: zones, markers: markers, levels: levels, lines: lines, plan: plan, best: best ? best.id : null, bestName: best ? best.name : null,
      results: results.map(function (r) { return { id: r.id, name: r.name, plan: r.plan, score: r.confluence ? r.confluence.score : null, zones: r.zones.length, note: r.note || r.error || null }; }),
      all: results,
      context: { close: ctx.close, atr: rnd(ctx.atr, ctx.dp), trend: ctx.trend, rsi: ctx.rsi[ctx.n - 1] == null ? null : Math.round(ctx.rsi[ctx.n - 1] * 10) / 10, dp: ctx.dp }
    };
  }
  function matchStrategy(text) {
    var t = ' ' + String(text || '').toLowerCase() + ' ', best = null, bestLen = 0;
    STRATEGIES.forEach(function (s) {
      s.keywords.forEach(function (k) {
        var re = new RegExp('(^|[^a-z0-9])' + k.replace(/[.*+?^()|[\]\\\/&]/g, '\\$&') + '([^a-z0-9]|$)');
        if (re.test(t) && k.length > bestLen) { best = s.id; bestLen = k.length; }
      });
    });
    return best;
  }

  function zoneColor(type) {
    var t = String(type || '').toLowerCase();
    if (/session|asia/.test(t)) return '#7e57c2';
    if (/ema/.test(t)) return '#42a5f5';
    if (/golden|fib/.test(t)) return '#f0b90b';
    if (/faded/.test(t)) return '#5d606b';
    if (/support|demand|bull|long|buy|ssl/.test(t)) return '#26a69a';
    if (/resist|supply|bear|short|sell|bsl/.test(t)) return '#ef5350';
    return '#f0b90b';
  }
  root.Engine = { zoneColor: zoneColor, STRATEGIES: STRATEGIES, runStrategy: runStrategy, matchStrategy: matchStrategy, buildContext: buildContext, ema: ema, rsi: rsi, atr: atrArr, pivots: pivots, decimals: decimals, round: rnd };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Engine;
})(typeof window !== 'undefined' ? window : globalThis);
