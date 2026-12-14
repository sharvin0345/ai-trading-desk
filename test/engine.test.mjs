// node test/engine.test.mjs  - loads engine + pine, fetches Binance klines, runs every strategy
import fs from 'node:fs';
const load = f => (0, eval)(fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8'));
load('engine.js'); if (fs.existsSync(new URL('../js/pine.js', import.meta.url))) load('pine.js');
const E = globalThis.Engine;
const syms = ['PAXGUSDT', 'BTCUSDT', 'ETHUSDT', 'SOLUSDT'], tfs = ['1m', '5m', '15m', '1h', '4h', '1d'];
let fails = 0; const qmTypes = {};
if (E.STRATEGIES.map(x => x.id).join() !== 'qm,smc,sr,sd') { console.log('STRATEGY LIST WRONG', E.STRATEGIES.map(x => x.id)); process.exit(1); }
for (const s of syms) for (const tf of tfs) {
  const r = await fetch('https://data-api.binance.vision/api/v3/klines?symbol=' + s + '&interval=' + tf + '&limit=500');
  const raw = await r.json();
  const c = raw.map(k => ({ time: k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }));
  const tfSec = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 }[tf];
  const row = [];
  for (const st of E.STRATEGIES.map(x => x.id).concat('auto')) {
    try {
      const res = E.runStrategy(st, c, { tfSec });
      if (res.plan) {
        const p = res.plan, s1 = p.direction === 'long' ? 1 : -1;
        const ok = (p.entry - p.sl) * s1 > 0 && p.tp.every(t => (t - p.entry) * s1 > 0) && p.confidence < 100;
        if (!ok) { fails++; console.log('BAD PLAN', s, tf, st, JSON.stringify(p)); }
      }
      for (const z of res.zones) if (!(z.top >= z.bottom) || !isFinite(z.top) || !z.t1) { fails++; console.log('BAD ZONE', s, tf, st, JSON.stringify(z)); }
      if (st === 'qm' && res.plan) { const ok2 = /^QM \u00b7 (Buy|Sell|TR)/.test(res.plan.strategyName) && res.name === res.plan.strategyName; if (!ok2) { fails++; console.log('BAD QM LABEL', res.plan.strategyName, res.name); } qmTypes[res.plan.strategyName] = (qmTypes[res.plan.strategyName] || 0) + 1; }
      row.push(st + ':' + res.zones.length + (res.plan ? (res.plan.direction[0] + res.plan.confidence) : '-'));
      if (globalThis.Pine && st === 'auto') { const code = globalThis.Pine.generate({ symbol: s, tf, analysis: res }); if (!code.includes('//@version=5')) { fails++; } }
    } catch (e) { fails++; console.log('ERR', s, tf, st, e.stack); }
  }
  console.log(s.padEnd(8), tf.padEnd(3), row.join(' '));
}
console.log('QM labels seen:', JSON.stringify(qmTypes));
console.log(fails ? 'FAILURES: ' + fails : 'ALL OK');
process.exit(fails ? 1 : 0);
