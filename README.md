# AI Trading Desk

**Live site:** https://sharvin0345.github.io/ai-trading-desk/

A free, static AI trading assistant for XAUUSD (gold), crypto and forex. It loads a live candlestick chart, runs 10 strategies on it, and draws the zones, entry, stop loss and take profits on the chart. You can ask an AI in plain language (for example "best gold setup now" or "draw SMC order blocks") and it draws its answer. Then you can export the drawing to TradingView as Pine Script.

> Every strategy here can lose. The zones and plans are probabilities, not guarantees. This is not financial advice.

## Features

- **Clean mobile-first UI**: sticky header with symbol pill and live price, segmented timeframes, strategy chips, a Plan / Strategies / AI Chat tab panel, and a full dashboard layout on laptops.
- **Live chart** built on TradingView Lightweight Charts v4. It has a dark theme, works on iPhone, shows times in MYT (UTC+8), and offers 1m / 5m / 15m / 1h / 4h / 1d.
- **Data:** Binance public REST plus a websocket, with no key needed:
  - Gold (PAXG/USDT, used as a proxy for XAUUSD)
  - BTC, ETH, SOL
  - With a free Twelve Data key: real **XAU/USD**, EUR/USD, GBP/USD and USD/JPY (refreshed by polling every 2-5 minutes)
- **Strategy engine** (deterministic JS in `js/engine.js`):
  1. Support & resistance (swing clustering)
  2. Supply & demand (base + impulse, fresh zones)
  3. SMC order blocks with BOS / CHoCH markers
  4. ICT fair value gaps (unfilled)
  5. Liquidity sweeps (stop hunts of swing highs and lows)
  6. EMA 20/50/200 trend pullback
  7. Breakout and retest
  8. Fibonacci golden zone (0.5 to 0.618, with extension targets)
  9. RSI divergence
  10. Session breakout: the Asia range (07:00-15:00 MYT) broken during London or NY
  - **Auto** runs all ten and picks the setup with the best confluence score.
  - Each plan includes direction, order type, entry, SL, TP1/TP2/TP3 (R multiples and the next zones), R:R, a confidence score capped at 90%, and its reasons.
  - Lot size for gold is calculated from your balance and risk %.
- **AI chat** works with xAI Grok (default), OpenRouter, OpenAI, or any OpenAI-compatible endpoint.
  - The system prompt holds a large trading knowledge base: price action, SMC/ICT, Wyckoff, supply/demand, harmonics, indicators, scalping/swing, risk, gold specifics and news.
  - Every question is sent with the live chart context and the engine output.
  - The AI replies with a JSON block that the site draws.
  - With no key, a built-in mode answers by running the strategy you name.
- **Export to TradingView** generates a Pine Script v5 indicator with boxes for zones, plus entry/SL/TP lines, labels and a summary table. It has a price-offset input for PAXG versus your broker's XAUUSD.

## How to use

1. Open the live site. Pick the symbol and timeframe, then press **Analyze**, or choose a strategy from the dropdown.
2. In the **AI chat** tab, ask a question or tap one of the quick chips.
3. Press **Export to TradingView** and copy the code. In TradingView, open the Pine Editor, paste the code over the old script, then press Save and **Add to chart**. The Basic plan saves only one script, so overwrite it each time.

## Adding API keys (Settings, the gear icon)

Keys are stored only in your browser's localStorage. They are sent only to the provider you choose.

| Setting | Where to get it | Notes |
|---|---|---|
| AI provider **xAI** | https://console.x.ai: create an API key | Base URL `https://api.x.ai/v1`, model `grok-4-latest` (or any model listed in your console) |
| OpenRouter (optional) | https://openrouter.ai/keys | Base URL `https://openrouter.ai/api/v1`, model e.g. `x-ai/grok-4` |
| OpenAI (optional) | https://platform.openai.com/api-keys | Base URL `https://api.openai.com/v1`, model e.g. `gpt-4o-mini` |
| Twelve Data (optional) | https://twelvedata.com/pricing: free Basic key | Unlocks real XAU/USD and forex. The free tier allows 800 requests a day. |
| Balance / risk % | Your own numbers | Used for the XAUUSD lot-size line (1 lot = 100 oz) |

## Limitations

- TradingView has no public API that lets websites draw on your account, which is why the Pine Script export exists.
- PAXG is a tokenised-gold proxy. It can differ from spot XAUUSD by a few dollars and it trades on weekends. Use the Twelve Data XAU/USD feed or the Pine offset input to match your broker.
- AI answers can be wrong. Treat them as a second opinion and always check them on your own chart.

## Development

The site is plain static files with no build step. Serve it locally with `python3 -m http.server` and run the engine test with `node test/engine.test.mjs` (it fetches live Binance klines and runs every strategy on 4 symbols and 6 timeframes).
