# AI Trading Desk

**Live site:** https://sharvin0345.github.io/ai-trading-desk/ (installable on iPhone as "AI Desk")

A free, static trading terminal for XAUUSD (gold), crypto and forex. It shows a live chart, runs a deterministic engine of 14 strategies, and draws **one strategy at a time**: its zones, pattern points, entry, stop loss and TP1/TP2/TP3. You can export the drawing to TradingView as Pine Script and get push alerts on your phone when a setup goes live.

> Every strategy here can lose. The plans are probabilities, not guarantees. Not financial advice.

## Features

- **Terminal UI**
  - Dark, dense layout with monospaced tabular prices.
  - A feed status indicator (live, reconnecting or offline), the data source and the last update time (MYT).
  - Loading and error states with a retry button.
  - Keyboard shortcuts on laptops (press `?`).
- **Data**
  - Binance REST plus websocket, no key needed: PAXG (gold proxy), BTC, ETH, SOL.
  - With a free Twelve Data key: real XAU/USD, EUR/USD, GBP/USD, USD/JPY.
- **Strategies** (`js/engine.js`)
  1. Support & resistance
  2. Supply & demand
  3. SMC order blocks + BOS/CHoCH
  4. ICT fair value gaps
  5. Liquidity sweep
  6. EMA 20/50/200 pullback
  7. Breakout & retest
  8. Fibonacci golden zone
  9. RSI divergence
  10. **QM Buy**: bullish Quasimodo. Lower low (head), then a close above the prior high. Buy limit at the left-shoulder low (QML), stop below the head.
  11. **QM Sell**: the mirror of QM Buy.
  12. **QM TR**: failed-QM trap. A QM Buy that closes below its head flips to a Sell, and a failed QM Sell flips to a Buy. Entry is on the retest of the broken head and the stop goes beyond the QML. The failed pattern is drawn faded.
  13. **Trendline**: auto trendline through 3+ swing touches. Trades the bounce, or the break and retest.
  14. London/NY session breakout of the Asia range (07:00-15:00 MYT).
- **Auto** scores every strategy for confluence, but draws **only the winning strategy's own objects**. Every plan carries exactly one strategy name.
- **Pine export (TradingView)**: Pine v5 with boxes for zones, polylines for QM patterns and trendlines, entry/SL/TP lines, and a price-offset input for PAXG vs your broker's XAUUSD.
- **Installable PWA**:
  - The app manifest, icons and a service worker are included.
  - The app shell is cached; market data is fetched network-first.
  - iOS Safari shows a dismissible "Add to Home Screen" hint.
- **Alerts**: phone push through ntfy.sh from GitHub Actions, plus in-app toasts and notifications while the site is open.

## Install on iPhone

Open the live site in **Safari**, then tap **Share → Add to Home Screen**.

## Phone alerts (ntfy)

`.github/workflows/alerts.yml` runs `scripts/alerts.mjs` every 5 minutes. GitHub often delays scheduled runs by 5-15 minutes. Each run:

1. Loads closed PAXG/USDT 15m and 1h candles. It tries Binance data-api, then Binance, OKX and KuCoin as fallbacks.
2. Runs the same engine as the site.
3. Sends **one** ntfy notification per **new** setup that passes every filter:
   - The setup is live.
   - Confidence is at least 70%.
   - It does not trade against the 1h trend.
   - It is outside quiet hours.

Each notification includes the strategy, BUY/SELL, entry, SL, TP1/TP2/TP3, R:R, confidence and the time in MYT. Tapping it opens the chart on that strategy. Duplicates are blocked by a state file kept in the Actions cache, plus a per-strategy cooldown.

**Subscribe:**

1. Install **ntfy** from the App Store.
2. Tap **+** and enter the topic `aidesk-sharvin-676hnppg2r` (server ntfy.sh). The web view is https://ntfy.sh/aidesk-sharvin-676hnppg2r.
3. Allow notifications.

The topic is also shown in the site's Settings, and it is stored as the repo variable `NTFY_TOPIC`.

**Configure** by editing `alerts.config.json` and pushing. You can change the symbol, timeframe, trend timeframe and filter, `minConfidence`, `strategies` (`"all"` or a list of ids such as `["qmbuy","qmsell","qmtr","trendline","smc"]`), `statuses` (`"active"` or `"pending"`), `cooldownMinutes` and quiet hours (MYT).

To send a test notification, run **Actions → Setup alerts → Run workflow** with "test" ticked, or use `gh workflow run alerts.yml -f test=true`.

## Keyboard shortcuts (laptop)

| Key | Action |
|---|---|
| `1`-`6` | Change timeframe |
| `[` `]` | Previous / next strategy |
| `0` | Auto |
| `A` | Analyze |
| `E` | Pine export |
| `C` | Clear drawings |
| `P` `L` `M` | Plan / Strategies / Chat tab |
| `/` | Jump to the chat box |
| `S` | Settings |
| `?` | Show all shortcuts |

## Settings and keys

All keys are stored only in your browser.

| Setting | Where |
|---|---|
| Twelve Data key (real XAU/USD and forex) | https://twelvedata.com/pricing (free Basic plan) |
| AI chat key (optional) | xAI https://console.x.ai, OpenRouter or OpenAI |
| Balance / risk % | Used for the XAUUSD lot size (1 lot = 100 oz) |

## Limitations

- TradingView has no public API for drawing on your account, which is why the Pine export exists. Pine trendline extensions follow bar time, so they can drift slightly across weekend gaps on spot XAUUSD.
- Alerts and the default chart use PAXG, which can differ from spot XAUUSD by a few dollars and trades on weekends.
- GitHub cron is best-effort (often 5-15 minutes late). GitHub also disables scheduled workflows in public repos after 60 days without commits. Re-enable it in the Actions tab if that happens.
- The ntfy topic is public in this repo. Anyone who reads it could subscribe to it or post to it. To change it, update `NTFY_TOPIC` and `js/config.js`.
- In-app notifications on iPhone only work from the Home Screen app (iOS 16.4+).

## Development

The site is plain static files with no build step:

- Serve locally: `python3 -m http.server`
- Engine test: `node test/engine.test.mjs`
- Alert dry run: `DRY=1 node scripts/alerts.mjs` (add `SOURCE=okx` to force a data source)
