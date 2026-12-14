// Builds the QM signal (signal.json) that the MT5 EA polls. Pure function, shared by the scanner and tests.
// Prices are PAXGUSDT (a gold token). The EA maps them to the broker's XAUUSD.
export const SCHEMA = 1;

const TYPE = { buy: 'Buy', sell: 'Sell', tr: 'TR' };
const TYPE_ID = { buy: 'b', sell: 's', tr: 't' };

export function signalConfig(cfg) {
  return Object.assign({ enabled: true, minConfidence: 60, trendFilter: true, statuses: ['active', 'pending'], expiryBarsPending: 8, expiryBarsActive: 2 }, cfg.signal || {});
}

// qm: result of Engine.runStrategy('qm') (or the "qm" entry of auto.all); prev: previous signal.json or null
// returns { signal, changed, reason }
export function buildSignal(qm, o) {
  const sc = o.sc, now = o.now, prev = o.prev || null;
  const base = { schema: SCHEMA, source: o.symbol, timeframe: o.tf, trendTimeframe: o.htfName };
  const none = (reason, lastId) => Object.assign({ schema: SCHEMA, status: 'none', reason: reason, lastId: lastId || (prev && (prev.id || prev.lastId)) || null }, { source: o.symbol, timeframe: o.tf });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const finish = (sig, why) => ({ signal: sig, changed: !same(prev, sig), reason: why });

  const p = qm && qm.plan;
  if (!sc.enabled) return finish(none('disabled'), 'disabled');
  if (!p) return finish(none('no QM setup'), 'no plan');
  const why = [];
  if (!sc.statuses.includes(p.status)) why.push('status ' + p.status);
  if (p.confidence < sc.minConfidence) why.push('conf ' + p.confidence + ' < ' + sc.minConfidence);
  if (sc.trendFilter && ((o.htf === 'up' && p.direction === 'short') || (o.htf === 'down' && p.direction === 'long'))) why.push('against ' + o.htfName + ' trend');
  const type = p.qmType || 'buy';
  const id = 'qm-' + TYPE_ID[type] + '-' + (p.direction === 'long' ? 'l' : 's') + '-' + (p.anchor || Math.round(o.lastT / 60));
  if (why.length) return finish(none('filtered: ' + why.join(', '), prev && prev.status === 'live' ? prev.id : undefined), 'filtered');
  // same setup as before: keep the original signal (no commit spam; entry of an "active" signal would otherwise change every bar)
  if (prev && prev.status === 'live' && prev.id === id) {
    if (now <= prev.expiresAt) return finish(prev, 'unchanged');
    return finish(none('expired', id), 'expired');
  }
  if (prev && prev.status === 'none' && prev.lastId === id) return finish(prev, 'already published once (expired or invalidated)');
  const tfSec = o.tfSec, active = p.status === 'active';
  const sig = Object.assign(base, {
    status: 'live', id: id, side: p.direction === 'long' ? 'BUY' : 'SELL', qmType: TYPE[type], label: qm.name,
    orderType: active ? 'market' : p.orderType, planStatus: p.status,
    entry: p.entry, sl: p.sl, tp1: p.tp[0], tp2: p.tp[1], tp3: p.tp[2], rr: p.rr, confidence: p.confidence,
    refPrice: o.refPrice, refTime: o.lastT, createdAt: now, expiresAt: now + tfSec * (active ? sc.expiryBarsActive : sc.expiryBarsPending),
    note: 'Prices are ' + o.symbol + ' (gold token). The EA converts them to the broker symbol.'
  });
  return finish(sig, 'new signal ' + id);
}
