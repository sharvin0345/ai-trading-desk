/* Built-in (no API key) assistant: small local FAQ + intent router. Works in browser and Node. */
(function (root) {
  'use strict';
  var TOPICS = [];
  function T(id, re, a, opts) { TOPICS.push({ id: id, re: re, a: a, concept: !!(opts && opts.concept) }); }

  T('gemini', /\b(gemini|groq|openrouter|api key|ai key|free ai|add (a )?key|get (a )?key|full (chat|conversation)|smarter)\b/,
    '**Full AI conversation (free)**\n- Get a free key at aistudio.google.com/apikey (Google sign-in, no card).\n- Open **Settings**, AI chat, provider **Google Gemini**, paste the key, **Save**, then tap **Test**.\n- Keys stay in this browser only. Groq and OpenRouter also have free keys.');
  T('alerts', /\b(alert|alerts|ntfy|notification|notifications|notify|push)\b/,
    '**Phone alerts**\n- A GitHub Action scans gold (PAXG, 15m, 1h trend filter) about every 5 min and sends one ntfy push per new live setup with confidence 70% or more: strategy, BUY/SELL, entry, SL, TP1-3, R:R, time in MYT.\n- Subscribe: install **ntfy** from the App Store, tap **+**, enter your topic (Settings shows it with a Copy button), allow notifications.\n- GitHub cron can run 5-15 min late. While this site is open you also get an in-app toast when a setup on the selected strategy goes live.');
  T('pine', /\b(pine|tradingview|trading view|export)\b/,
    '**Export to TradingView**\n- Pick one strategy, press **Pine export** (E), then **Copy code**.\n- TradingView: Pine Editor, paste, Save, Add to chart. Basic plan keeps one script, so overwrite it.\n- It draws that strategy only: zones, the QM pattern line, entry, SL and TP1-3. If your chart is XAUUSD and the levels came from PAXG, set the "Price offset" input to the difference.');
  T('install', /\b(home screen|install|pwa|add to home|app on (my )?iphone)\b/,
    '**Install on iPhone**\n- Open the site in **Safari**, tap Share, then **Add to Home Screen**. It then opens full screen like an app and the shell loads offline.\n- In-app notifications on iPhone only work from the Home Screen app (iOS 16.4+). For phone alerts with the site closed, use ntfy.');
  T('shortcuts', /\b(shortcut|shortcuts|keyboard|hotkey|hotkeys)\b/,
    '**Keyboard (laptop)**\n- 1-6 timeframe, [ ] previous/next strategy (Auto, QM, SMC, S/R, S/D), 0 Auto\n- A analyze, E Pine export, C clear\n- P / L / M plan, strategies, chat; / focus chat; S settings; ? help');
  T('howto', /\b(how (do i|to|can i) use|how does (this|the) (site|app|website|desk)|getting started|tutorial|guide me|walk me)\b/,
    '**Using the desk**\n1. Pick the symbol and timeframe at the top (Gold is PAXG, a gold-token proxy).\n2. Pick **one** strategy chip (QM, SMC, S/R, S/D), or **Auto** to let the engine choose the best-scoring one. The chart only draws that strategy.\n3. **Plan** tab: entry, SL, TP1-3, R:R, confidence, lot size. **Strategies** tab compares the 5. Tap a row to draw it.\n4. **Pine export** puts it on TradingView; ntfy sends alerts to your phone.');
  T('strategies', /\b(what strateg|list (of )?strateg|strategies (do you|are there|available)|which strateg)/,
    function (c) { return '**Strategies on the desk**\n' + (c.strategies || []).map(function (s) { return '- ' + s.name; }).join('\n') + '\nQM covers Buy, Sell and the TR flip: it draws only the best current one. Say "draw QM" or tap a chip to run it, or ask "what is QM TR".'; });
  T('auto', /\b(auto mode|what is auto|how does auto|best confluence|auto pick)\b/,
    '**Auto mode**\nIt runs QM, SMC, S/R and S/D, scores each valid setup by its own quality plus agreement from the others, and draws **only the winner**. The score is a ranking, not a win probability.');
  T('confidence', /(confidence|score|accura|win ?rate|guarantee|100 ?%|never lose|holy grail|sure win)/,
    '**Accuracy, honestly**\nNo strategy is 100% accurate, and nobody sells one honestly. The confidence figure ranks setups (structure, trend alignment, trigger, R:R, confluence). It is capped at 90% and is **not** a win rate.\nThe edge comes from positive R:R, small risk per trade and consistent execution. Journal at least 30 trades per strategy before trusting it.');
  T('tf', /\b(which|what|best) (time ?frame|tf|chart)|time ?frame (to|should)|\bmulti ?timeframe\b|top.?down/,
    '**Timeframes for gold (M1/M5/M15 trader)**\n- **1h** (and 4h) for bias: trend, key zones, where liquidity sits.\n- **15m** for the setup: zone, QM, order block, supply/demand.\n- **5m / 1m** for the entry trigger: CHoCH or rejection candle inside the 15m zone.\nTrade in the 1h direction when you can. Use keys 1-6 to switch timeframes.');
  T('times', /\b(best time|good time|when (should|to|do) (i )?(trade|enter)|trading hours|what time|which session|kill ?zone|london open|ny open|new york open)\b/,
    '**Best gold times (MYT, UTC+8)**\n- **London open:** about 16:00 (15:00 in summer). First sweep and move of the day.\n- **New York open:** about 21:30 (20:30 in summer), with US data at 21:30. Best liquidity is the **London/NY overlap, about 21:00-00:00**.\n- **Asia (07:00-15:00):** quiet range. The desk marks it for the session breakout strategy.\n- Avoid the daily rollover (about 05:00-06:00, wide spreads) and the 15-30 min around red USD news.\nRight now (Dec) US clocks are on winter time, so use the first times.');
  T('risk', /\b(lot|lots|position siz|lot siz|risk (per|management|%|percent)|how much (to )?(risk|trade)|money management|stop out|margin)\b/,
    function (c) {
      var bal = c.balance || 10000, rp = c.riskPct || 0.5, usd = bal * rp / 100;
      return '**Risk and lot size (XAUUSD)**\n- Risk 0.25-1% per trade (0.5% on prop challenges). Stop for the day after 2 losses or -2%.\n- Lots = risk USD / (SL distance in USD x 100). 1.00 USD move = 100 USD per 1.0 lot (1 USD per 0.01 lot).\n- Your settings: ' + rp + '% of $' + bal + ' = $' + usd.toFixed(0) + '. A 10 USD stop is ' + (usd / (10 * 100)).toFixed(2) + ' lots; a 20 USD stop is ' + (usd / (20 * 100)).toFixed(2) + ' lots.\n- The Plan tab shows the size for each setup automatically.';
    });
  T('sl', /\b(stop loss|where.*\bsl\b|place.*stop|stop placement|\bsl\b)/,
    '**Stop loss placement**\nPut it where the idea is wrong, not at a random distance: beyond the head for QM, beyond the zone for supply/demand and order blocks, beyond the swept wick after a liquidity sweep. Add a small ATR buffer (0.2-0.5 ATR) so spread and wicks do not tag you. Then size the lot from that distance, never the other way round.');
  T('tp', /\b(take profit|\btp\b|tp1|tp2|tp3|risk reward|reward ratio|r:r|\brr\b|partial)/,
    '**Take profit and R:R**\n- TP1 is about 1R, TP2 about 2R or the next zone, TP3 about 3R or further liquidity.\n- Common plan: close 50% at TP1, move SL to breakeven, trail the rest.\n- With 2R targets you only need a win rate above about 34% to break even. Aim for setups with at least 1.5R to TP2.');
  T('news', /\b(news|nfp|cpi|fomc|high impact|red folder|powell|fed\b)/,
    '**News**\nGold reacts hard to US data (CPI, NFP, FOMC, PCE). Do not open trades 15-30 min before or after red USD news and protect or close scalps before the release. NFP/CPI land at about 21:30 MYT in winter (20:30 in summer). If you run an EA, pause it about 10 min before and resume once the spread normalises.');
  T('psych', /\b(psycholog|emotion|emotional|fomo|revenge|discipline|fear|greed|tilt|overtrad|patience|losing streak|stress|anxious|nervous|mindset|blew|blown)\b/,
    '**Trading psychology**\n- After a loss, step away for 15 minutes. Revenge trading is the account killer, not the loss itself.\n- Rules before the session: max 2 losses/day, max trades, fixed risk %. When a rule is hit, you are done.\n- FOMO: if you are not at your zone, you do not have a trade. The next setup always comes.\n- Judge yourself on process (did I follow the plan?), not on one trade. Screenshot and journal every trade.');
  T('prop', /\b(ftmo|prop firm|prop|challenge|drawdown|daily loss|funded)\b/,
    '**Prop-firm discipline (FTMO style)**\nTypical limits: 5% max daily loss, 10% max total loss. Risk 0.25-0.5% per trade so a bad day cannot get near the limit, pause around red news, and avoid stacking correlated trades. Hitting profit targets comes from not breaking rules.');
  T('martingale', /\b(martingale|grid|averag(e|ing) down|ea\b|expert advisor|bot)\b/,
    '**Martingale / grid EAs**\nThey win small often and can lose the account in one strong trend. If you run one: cap max lots and layers, set a hard equity stop and daily loss limit, use a trend filter, and test on demo first. Doubling down is not a strategy.');
  T('data', /\b(paxg|xauusd|spot gold|twelve ?data|data source|why (is )?the price|price different|binance)\b/,
    '**Gold data**\nThe default gold chart is **PAXG/USDT** from Binance (a token backed by physical gold). It tracks spot XAUUSD but can differ by a few dollars and trades on weekends. Add a free Twelve Data key in Settings to chart real XAU/USD. For TradingView exports use the Price offset input.');
  T('pip', /\b(pip|pips|point value|tick value|how much is 1 usd)\b/,
    '**Gold units**\n1.00 USD move = 100 USD per 1.0 lot, 10 USD per 0.1 lot, 1 USD per 0.01 lot. Brokers quote gold to 2 decimals, so 0.10 is 10 cents.');

  // ---- concepts ----
  T('smc', /\b(smc|smart money)\b/,
    '**Smart Money Concepts (SMC)**\nA way to read structure and liquidity: institutions need liquidity, so price hunts obvious highs/lows (liquidity sweep), shifts structure (BOS/CHoCH), then returns to an order block or fair value gap before moving on.\nWorkflow: 1h bias, wait for a sweep, CHoCH, then enter at the OB/FVG with SL beyond it. Tap the SMC chip to see it on your chart.', { concept: true });
  T('ob', /\b(order block|orderblock|ob)\b/,
    '**Order block (OB)**\nThe last opposite-coloured candle before an impulsive move that breaks structure. A bullish OB is the last down candle before a rally that breaks a swing high. Best when it is unmitigated (price has not returned), came with displacement, and sits in discount for longs / premium for shorts. Enter on the first touch with SL beyond the block.', { concept: true });
  T('fvg', /\b(fvg|fair value gap|imbalance)\b/,
    '**Fair value gap (FVG)**\nThree-candle imbalance: candle 1 high is below candle 3 low (bullish) or the reverse (bearish). Price often returns to rebalance it, and the 50% level is a common entry. A FVG that is already filled is dead. (Concept only: the desk draws QM, SMC, S/R and S/D.)', { concept: true });
  T('bos', /\b(bos|choch|break of structure|change of character|market structure)\b/,
    '**BOS and CHoCH**\n- **BOS:** a candle closes beyond the last swing in the trend direction. Trend continues.\n- **CHoCH:** the first close beyond a swing against the trend. An early warning of reversal.\nUse a CHoCH after a liquidity sweep as the trigger, then enter on the pullback to the order block.', { concept: true });
  T('liquidity', /\b(liquidity|sweep|stop hunt|equal highs|equal lows|bsl|ssl|turtle soup)\b/,
    '**Liquidity and sweeps**\nStops cluster above equal highs/swing highs (buy-side) and below equal lows (sell-side). A sweep is a wick through that level that closes back inside, taking the stops before a reversal. Wait for the close back inside, then target the opposite liquidity.', { concept: true });
  T('sd', /\b(supply|demand|supply and demand|supply & demand|s&d)\b/,
    '**Supply and demand**\nZones where a small base was followed by a strong impulse. Demand = base then rally; supply = base then drop. Fresh (untested) zones with a strong departure work best; every retest weakens them. Entry at the near edge, SL beyond the far edge.', { concept: true });
  T('sr', /\b(support|resistance|s\/r|key level|round number)\b/,
    '**Support and resistance**\nTreat them as zones, not lines. The more reactions and the higher the timeframe, the stronger. A clean break flips the role (old resistance becomes support). Gold also respects round numbers (every 10 / 50 / 100 USD).', { concept: true });
  T('qmtr', /\b(qm ?tr|qmtr|failed qm|qm trap|quasimodo trap)\b/,
    '**QM TR (failed QM trap), one of the three QM types**\nWhen a QM Buy fails (a candle closes below its head), the buyers are trapped, so it flips to a **SELL**: entry on the retest of the broken head, SL above the QML plus an ATR buffer, TPs by R and next liquidity. A failed QM Sell flips to a **BUY**. On the desk it shows as "QM · TR (failed Buy → Sell)". The chart draws the failed pattern faded plus the flip levels. Say "draw QM" to run it.');
  T('qm', /\b(qm|quasimodo|qml|over and under)\b/,
    '**Quasimodo (QM)**\nA reversal pattern. Bullish: left shoulder low, a high, then a lower low (the head), then a close above that high. Entry is a limit at the left-shoulder level (the QML), SL below the head plus an ATR buffer. QM Sell is the mirror. If it fails (close beyond the head) it flips into the **TR** trap trade.\nOn the desk **QM is one strategy**: it checks Buy, Sell and TR and draws only the single best current setup, labelled "QM · Buy", "QM · Sell" or "QM · TR". A live TR flip wins, otherwise the most recent valid QM. Say "draw QM" to run it.');
  T('wyckoff', /\b(wyckoff|accumulation|distribution|spring|upthrust)\b/,
    '**Wyckoff**\nAccumulation: selling climax, range, a spring (sweep of the range low), then a sign of strength. Distribution is the mirror with an upthrust. It is the same liquidity-sweep idea as SMC on a bigger canvas.', { concept: true });
  T('premium', /\b(premium|discount|equilibrium)\b/,
    '**Premium and discount**\nSplit the current range at 50%. Above is premium (sell zone), below is discount (buy zone). Longs from discount and shorts from premium put the odds on your side.', { concept: true });

  T('market', /\b(price now|what('?s| is) (gold|the market|xau)|trend now|market (now|today)|bias|outlook|how is gold|gold doing|current)\b/,
    function (c) {
      if (!c.market) return 'The chart is still loading. Ask again in a moment.';
      var m = c.market;
      return '**' + m.name + ' ' + m.tf + '**\n- Price ' + m.price + ', EMA trend **' + m.trend + '**, RSI ' + m.rsi + ', ATR ' + m.atr + '.\n- Auto currently favours: ' + (m.pick ? '**' + m.pick + '**' : 'no valid setup') + '.\nSay "draw ' + (m.pickId ? m.pickShort : 'best setup') + '" and I will put it on the chart.';
    });

  var GREET = /^(hi|hii+|hello|hey|heya|yo|hai|helo|salam|assalamualaikum|vanakkam|good (morning|afternoon|evening|night)|sup|wassup|what'?s up)\b/;
  var THANKS = /\b(thanks|thank you|thx|terima kasih|tq|ty|nandri|cheers)\b/;
  var HOWARE = /\bhow are (you|u)|how'?s it going|apa khabar\b/;
  var WHO = /\b(who are you|what are you|what can you do|what do you do|your name|help me|commands)\b/;
  var CONCEPT = /(what is|what's|whats|what are|explain|meaning|define|tell me about|apa itu|what does .* mean|how does .* work|how do .* work|teach me)/;
  var FORCE_SETUP = /\b(best (trade|setup)|trade now|setup now|any setup|signal now|should i (buy|sell)|buy or sell|where (to|should i) (buy|sell|enter)|give me (a |an )?(setup|trade|entry|signal))\b|\b(draw|plot)\b/;
  var VERB = /\b(draw|show|plot|mark|analy[sz]e|analysis|setup|set-up|signal|run|find|check|apply|display|scan|entry|trade|pull up|use)\b/;
  var GENERIC = /\b(best|setup|signal|trade|entry|chart|gold|market|now|auto|xau|today)\b/;

  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9\s\/&.:%+-]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function find(t) {
    for (var i = 0; i < TOPICS.length; i++) if (TOPICS[i].re.test(t)) return TOPICS[i];
    return null;
  }
  var TIP = '\n\n_Tip: for full conversation, add a free Gemini key in Settings (aistudio.google.com/apikey)._';
  var count = 0;
  function tip(force) { count++; return (force || count === 1 || count % 5 === 0) ? TIP.replace(/_/g, '') : ''; }

  // route(text, strategyId, ctx) -> { kind:'setup', id } | { kind:'text', text }
  function route(text, strategyId, ctx) {
    var t = norm(text);
    ctx = ctx || {};
    if (!t) return { kind: 'text', text: 'Ask me anything about the desk, the strategies, risk or gold sessions, or say "draw QM" to run a setup.' };
    if (GREET.test(t) && t.split(' ').length <= 5) return { kind: 'text', text: 'Hi Sharvin. I am the Desk assistant. Ask me how a strategy works, when to trade gold, how to size a lot, or say **"draw SMC"** / **"best setup now"** and I will put it on the chart.' + tip() };
    if (THANKS.test(t) && t.split(' ').length <= 6) return { kind: 'text', text: 'Anytime. Trade the plan, not the P&L.' };
    if (HOWARE.test(t)) return { kind: 'text', text: 'All good and ready. What do you want to look at: a setup, a concept, or your risk plan?' };
    if (WHO.test(t)) return { kind: 'text', text: '**Desk assistant (built-in mode)**\n- I answer common questions: SMC, order blocks, BOS/CHoCH, QM (Buy, Sell, TR), supply/demand, S/R, risk and lot size, gold sessions in MYT, psychology, alerts and how to use the site.\n- I run and draw one strategy when you ask ("draw QM", "draw SMC", "best setup now").\n- For free-form conversation and market opinions, add a free Gemini key in Settings.' };
    var concept = CONCEPT.test(t), force = FORCE_SETUP.test(t);
    var timeQ = /\b(best time|good time|when (should|to|do)|trading hours|what time|which session)\b/.test(t);
    var INFO = ['risk', 'sl', 'tp', 'news', 'psych', 'prop', 'martingale', 'data', 'pip', 'tf', 'times', 'alerts', 'pine', 'install', 'shortcuts', 'howto', 'strategies', 'auto', 'confidence', 'gemini'];
    var pre = find(t), infoQ = !!(pre && INFO.indexOf(pre.id) >= 0 && !/\b(draw|plot|best (trade|setup)|trade now|setup now)\b/.test(t));
    var wantsSetup = !timeQ && !infoQ && (force || (!concept && VERB.test(t) && (strategyId || GENERIC.test(t))));
    if (wantsSetup && !/\b(shortcut|keyboard|alert|ntfy|install|export)\b/.test(t)) return { kind: 'setup', id: strategyId || 'auto' };
    var topic = find(t);
    if (topic) {
      var a = typeof topic.a === 'function' ? topic.a(ctx) : topic.a;
      if (topic.concept && strategyId) a += '\n\nSay "draw ' + (ctx.shortName ? ctx.shortName(strategyId) : strategyId) + '" to see it on the chart.';
      return { kind: 'text', text: a + (topic.id === 'gemini' ? '' : tip()), topic: topic.id };
    }
    if (strategyId) return { kind: 'text', text: 'Say **"draw ' + (ctx.shortName ? ctx.shortName(strategyId) : strategyId) + '"** to run that strategy on the current chart, or ask "what is ' + (ctx.shortName ? ctx.shortName(strategyId) : strategyId) + '" for the explanation.' };
    return { kind: 'text', text: 'I am in built-in mode, so I can answer set questions. Try: **what is an order block**, **best time to trade gold**, **how do I size a lot**, **which timeframe**, **how do alerts work**, or **draw QM**.' + tip(true) };
  }
  root.FAQ = { route: route, find: find, norm: norm, topics: TOPICS };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.FAQ;
})(typeof window !== 'undefined' ? window : globalThis);
