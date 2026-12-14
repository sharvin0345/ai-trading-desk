# QM Desk Bot (MT5 Expert Advisor)

Free, demo-first gold bot. The EA runs on your Windows PC/VPS, finds **QM** setups natively on your broker's XAUUSD chart and trades them. The website **Bot** tab is the dashboard and remote control. **No MT5 password is ever stored or sent anywhere** - you log in to MT5 yourself.

- EA: `mt5/QM_DeskBot.mq5` (compiled clean with the real MetaEditor: 0 errors, 0 warnings)
- Download: https://raw.githubusercontent.com/sharvin0345/ai-trading-desk/main/mt5/QM_DeskBot.mq5
- Site: https://sharvin0345.github.io/ai-trading-desk/ -> **Bot** tab

## Install (Windows PC or VPS, 4 GB RAM is enough)
1. Install MT5 from your broker and log in to the **demo** account.
2. Open the site's **Bot** tab and press **Generate my keys**. Copy the three values (topic names and PIN).
3. MT5: **File > Open Data Folder > MQL5 > Experts**, paste `QM_DeskBot.mq5`. Press F4, open it, F7 to compile.
4. **Tools > Options > Expert Advisors**: tick *Allow WebRequest for listed URL* and add `https://ntfy.sh` (Website/Both mode also needs `https://raw.githubusercontent.com`, and `https://data-api.binance.vision` for exact PAXG mapping). Restart MT5.
5. Open an **XAUUSD M15** chart, drag **QM_DeskBot** on it, tick *Allow Algo Trading*, paste **InpHbTopic**, **InpCmdTopic**, **InpPin** on the Inputs tab, OK.
6. Press the toolbar **Algo Trading** button (green). The Bot tab turns ONLINE within a minute. Keep MT5 open (the iPhone MT5 app cannot run EAs).

## Inputs (defaults)
| Input | Default | Meaning |
|---|---|---|
| InpSource | Native | Native QM on broker candles / Website signal / Both |
| InpTF, InpBars | M15, 1000 | engine timeframe and history |
| InpTrendFilter, InpTrendTF | true, H1 | skip setups against the H1 EMA50/200 trend |
| InpMinConfidence | 60 | site confidence score |
| InpTpTarget | 2 | TP1/2/3 |
| InpLotMode, InpFixedLot, InpRiskPercent | Fixed, 0.01, 2 | sizing |
| InpMaxRiskPercent | 15 | skip (and log) if the SL would lose more than this % of balance |
| InpMaxSlDist | 0 (off) | "small SL" filter in USD price units |
| InpMaxSpreadPts | 60 | skip above this spread |
| InpMaxDriftUsd | 5 | skip if price is further than this from the planned entry |
| InpDailyLossUsd | 0 (off) | stop for the day after this loss |
| InpUseHours, InpStartHour, InpEndHour | false, 8, 23 | server-time window |
| InpAccType | Auto | Standard / Cent (cent: values shown /100 in USD) |
| InpHardMaxLot | 0.10 | remote commands can never exceed this lot |
| InpExpiryBars | 8 | cancel an unfilled pending order after N bars |
| InpNtfyServer, InpHbTopic, InpCmdTopic, InpPin | https://ntfy.sh, -, -, - | from the Bot tab |
| InpIdleHbMin / InpFastHbSec | 15 / 45 | heartbeat intervals (idle / website open) |
| InpMaxMsgPerDay | 200 | ntfy.sh free limit is 250/day per IP |
| InpCmdMaxAgeSec | 180 | commands older than this are rejected |
| InpMagic, InpComment | 5150001, QMDesk | one trade at a time per magic |

Behaviour: one trade at a time, never trades the same setup id twice (kept in GlobalVariables across restarts), pending orders are cancelled on expiry or when the setup is withdrawn, an optional push (InpSendPush).

## Security
ntfy topics are public, so the topic names are long random strings and every command is HMAC-SHA256 signed with your PIN over `command|args|timestamp|nonce`. The EA rejects bad signatures, stale commands (> 3 min), replays and out-of-order timestamps. Heartbeats contain a masked account number, balance, positions and the journal, never a password.

## Website signal mode (optional)
`.github/workflows/alerts.yml` publishes `signal.json` (QM only) to the `signal` branch when it changes: https://raw.githubusercontent.com/sharvin0345/ai-trading-desk/signal/signal.json . Prices are PAXG, converted to the broker price by the EA. Cron runs every 5 min and is often 5-15 min late.

## Differences from the site's QM
Same logic ported from `js/engine.js` (pivots 3/3, QM Buy/Sell/TR, S/R zone targets, confidence), run on closed broker bars (broker XAUUSD, not PAXG), so levels and ids can differ a little. Ids use UTC minutes of the head and break bars.

## Not tested live
Compiled only. No live broker run, the engine port is not numerically diffed against engine.js, the EA's HMAC is reviewed but not run against the browser's, and ntfy delivery from the VPS is unproven. Test on a demo first.
