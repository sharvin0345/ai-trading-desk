// node test/signal.test.mjs - unit tests for the signal feed logic (no network)
import { buildSignal, signalConfig } from '../scripts/signal.mjs';
let fails = 0; const ck = (n, ok, x) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? ' ' + x : '')); };
const sc = signalConfig({});
const plan = (o) => Object.assign({ direction: 'short', status: 'pending', orderType: 'sell limit', entry: 3712, sl: 3728.5, tp: [3695.5, 3685.6, 3668.3], rr: 1.6, confidence: 66, qmType: 'sell', anchor: '100-200' }, o);
const qm = (p) => ({ id: 'qm', name: 'QM · Sell', plan: p });
const base = { sc, tf: '15m', tfSec: 900, symbol: 'PAXGUSDT', htf: 'down', htfName: '1h', lastT: 1800000000, refPrice: 3665 };
const T0 = 1800000100;

let r = buildSignal(qm(plan()), Object.assign({ now: T0, prev: null }, base));
ck('new live signal', r.signal.status === 'live' && r.changed && r.signal.id === 'qm-s-s-100-200' && r.signal.side === 'SELL' && r.signal.qmType === 'Sell');
ck('expiry = 8 bars for pending', r.signal.expiresAt === T0 + 8 * 900);
ck('has refPrice + source', r.signal.refPrice === 3665 && r.signal.source === 'PAXGUSDT');
const live = r.signal;

r = buildSignal(qm(plan({ entry: 3713, sl: 3729 })), Object.assign({ now: T0 + 300, prev: live }, base));
ck('same id again -> unchanged, no commit', !r.changed && r.signal === live);

r = buildSignal(qm(plan({ status: 'active', orderType: 'market' })), Object.assign({ now: T0 + 300, prev: live }, base));
ck('pending -> active keeps same signal (EA already has the id)', !r.changed);

r = buildSignal(qm(plan({ anchor: '100-300' })), Object.assign({ now: T0 + 300, prev: live }, base));
ck('new anchor -> new id, changed', r.changed && r.signal.id === 'qm-s-s-100-300');

r = buildSignal(qm(null), Object.assign({ now: T0 + 300, prev: live }, base));
ck('plan gone -> status none (EA cancels pending)', r.changed && r.signal.status === 'none' && r.signal.lastId === live.id);
const none = r.signal;
r = buildSignal(qm(null), Object.assign({ now: T0 + 600, prev: none }, base));
ck('none stays none, no commit', !r.changed);

r = buildSignal(qm(plan()), Object.assign({ now: T0 + 900, prev: none }, base));
ck('invalidated id is not republished', !r.changed && r.signal.status === 'none');

r = buildSignal(qm(plan()), Object.assign({ now: T0 + 8 * 900 + 10, prev: live }, base));
ck('expired -> none with lastId', r.changed && r.signal.status === 'none' && r.signal.reason === 'expired');

r = buildSignal(qm(plan({ confidence: 50 })), Object.assign({ now: T0, prev: null }, base));
ck('low confidence filtered', r.signal.status === 'none' && /conf/.test(r.signal.reason));
r = buildSignal(qm(plan({ direction: 'long', qmType: 'buy', orderType: 'buy limit' })), Object.assign({ now: T0, prev: null }, base));
ck('against 1h trend filtered', r.signal.status === 'none' && /trend/.test(r.signal.reason));
r = buildSignal(qm(plan({ direction: 'long', qmType: 'tr', orderType: 'buy limit', anchor: '5-9' })), Object.assign({ now: T0, prev: null }, base, { htf: 'up' }));
ck('TR long id/type', r.signal.id === 'qm-t-l-5-9' && r.signal.qmType === 'TR' && r.signal.side === 'BUY');
r = buildSignal(qm(plan({ status: 'active', orderType: 'sell limit' })), Object.assign({ now: T0, prev: null }, base));
ck('active -> market order, 2-bar expiry', r.signal.orderType === 'market' && r.signal.expiresAt === T0 + 2 * 900);
r = buildSignal(qm(plan()), Object.assign({ now: T0, prev: null }, base, { sc: Object.assign({}, sc, { enabled: false }) }));
ck('disabled', r.signal.status === 'none');
console.log(fails ? 'FAILURES ' + fails : 'ALL OK'); process.exit(fails ? 1 : 0);
