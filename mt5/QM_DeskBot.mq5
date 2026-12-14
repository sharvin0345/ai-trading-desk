//+------------------------------------------------------------------+
//|                                              QM_DeskBot.mq5      |
//|  AI Trading Desk bot for MetaTrader 5 (free, no credentials).     |
//|  - Native QM engine (QM Buy / QM Sell / QM TR) on the broker's    |
//|    own XAUUSD candles, ported from the website's engine.js        |
//|  - optional: website signal.json (GitHub) as a source             |
//|  - sends a heartbeat to a private ntfy topic (website dashboard)  |
//|  - receives signed commands (HMAC-SHA256 + timestamp + nonce)     |
//|  Demo first. Every trade can lose. Not financial advice.          |
//+------------------------------------------------------------------+
#property copyright "AI Trading Desk"
#property link      "https://sharvin0345.github.io/ai-trading-desk/"
#property version   "2.00"
#property description "Trades QM setups (QM Buy, QM Sell, QM TR) natively on XAUUSD; dashboard and control from the AI Trading Desk website."
#property description "Allow WebRequest for https://ntfy.sh (and https://raw.githubusercontent.com for the website signal source)."

#include <Trade\Trade.mqh>

enum ENUM_SRC      { SRC_NATIVE = 0,  // Native QM engine on broker candles
                     SRC_WEBSITE = 1, // Website signal.json only
                     SRC_BOTH = 2 };  // Both (one trade at a time)
enum ENUM_LOT_MODE { LOT_FIXED = 0,   // Fixed lot (skip if SL risk above the cap)
                     LOT_RISK = 1 };  // Risk % of balance
enum ENUM_ACC_TYPE { ACC_AUTO = 0,    // Auto-detect
                     ACC_STANDARD = 1,
                     ACC_CENT = 2 };
enum ENUM_MAP_MODE { MAP_AUTO = 0,    // Website source: live PAXG price (falls back to Relative)
                     MAP_RELATIVE = 1,
                     MAP_FIXED = 2 };

//--- source
input ENUM_SRC       InpSource       = SRC_NATIVE;  // Signal source
input ENUM_TIMEFRAMES InpTF          = PERIOD_M15;  // QM timeframe (native)
input int            InpBars         = 1000;        // Candles used by the engine (300-3000)
input bool           InpTrendFilter  = true;        // Skip setups against the 1h EMA 50/200 trend (like the site)
input ENUM_TIMEFRAMES InpTrendTF     = PERIOD_H1;   // Trend timeframe
input int            InpExpiryBars   = 8;           // Cancel an unfilled pending order after this many bars
//--- what to trade
input bool           InpTradeQMBuy   = true;        // Trade QM Buy
input bool           InpTradeQMSell  = true;        // Trade QM Sell
input bool           InpTradeQMTR    = true;        // Trade QM TR (failed QM flip)
input int            InpMinConfidence= 60;          // Minimum confidence (site score)
input int            InpTpTarget     = 2;           // Take profit: 1, 2 or 3 (TP1/TP2/TP3)
//--- sizing and risk (defaults for a 50 USD demo)
input ENUM_LOT_MODE  InpLotMode      = LOT_FIXED;   // Lot mode
input double         InpFixedLot     = 0.01;        // Fixed lot
input double         InpRiskPercent  = 2.0;         // Risk % per trade (Risk mode)
input double         InpMaxRiskPercent = 15.0;      // MAX risk % of balance: skip the setup if SL risk is higher
input double         InpMaxSlDist    = 0.0;         // Max SL distance in USD price units (0 = off) - "small SL" filter
input double         InpMaxSpreadPts = 60;          // Max spread in points (gold 2-digit: 60 = 0.60 USD)
input double         InpMaxDriftUsd  = 5.0;         // Max distance of price from the planned entry (USD)
input double         InpDailyLossUsd = 0.0;         // Stop for the day after this loss in USD (0 = off)
input ENUM_ACC_TYPE  InpAccType      = ACC_AUTO;    // Account type (Standard / Cent)
input double         InpHardMaxLot   = 0.10;        // Safety cap: remote commands can never set a bigger lot
input bool           InpUseHours     = false;       // Use trading hours window (server time)
input int            InpStartHour    = 8;           // Window start hour (server time)
input int            InpEndHour      = 23;          // Window end hour (server time)
//--- website signal source (only for Website / Both)
input string         InpSignalUrl    = "https://raw.githubusercontent.com/sharvin0345/ai-trading-desk/signal/signal.json"; // Signal URL
input int            InpPollSeconds  = 30;          // Signal poll interval (s)
input ENUM_MAP_MODE  InpMapMode      = MAP_AUTO;    // PAXG -> broker price mapping
input double         InpFixedOffset  = 0.0;         // Fixed offset (broker minus PAXG)
input string         InpPaxgUrl      = "https://data-api.binance.vision/api/v3/ticker/price?symbol=PAXGUSDT"; // PAXG price URL
input double         InpMaxOffsetUsd = 40.0;        // Reject a mapping offset bigger than this
input int            InpMaxSignalAgeMin = 30;       // Market signals older than this are ignored
//--- website dashboard and remote control (ntfy)
input string         InpNtfyServer   = "https://ntfy.sh"; // ntfy server
input string         InpHbTopic      = "";          // Heartbeat topic (from the website Bot tab)
input string         InpCmdTopic     = "";          // Command topic (from the website Bot tab)
input string         InpPin          = "";          // Secret PIN (from the website Bot tab)
input int            InpIdleHbMin    = 15;          // Heartbeat every N minutes when nobody is watching
input int            InpFastHbSec    = 45;          // Heartbeat every N seconds while the website is open
input int            InpCmdPollSec   = 20;          // Command poll interval (s)
input int            InpMaxMsgPerDay = 200;         // ntfy.sh free limit is 250 messages/day per IP
input int            InpCmdMaxAgeSec = 180;         // Reject commands older than this (s)
input bool           InpUseSavedRemote = true;      // Keep settings changed from the website across restarts
//--- misc
input long           InpMagic        = 5150001;     // Magic number
input string         InpComment      = "QMDesk";    // Order comment tag
input bool           InpCancelOnInvalid = true;     // Cancel the pending order when the setup is withdrawn
input bool           InpAnyBrokerSymbol = false;    // Allow a chart symbol that does not look like gold
input bool           InpSendPush     = false;       // Also send MT5 push notifications
input bool           InpDraw         = true;        // Draw entry / SL / TP lines
input bool           InpVerbose      = false;       // Extra logging

//--- types
struct Swing { int i; double p; datetime t; int k; };            // k: +1 high, -1 low
struct QMPat { int dir; bool hasPrev; Swing prev; Swing ls; Swing mid; Swing head; int brk; int filled; int failAt; };
struct Plan  { bool ok; int dir; int type; string status; string orderType; double entry; double sl; double tp[3]; double rr; int conf; string anchor; string label; };
struct Cand  { string id; string label; string side; string qmType; string orderType; double entry; double sl; double tp1; double tp2; double tp3; double conf; double refPrice; long createdAt; long expiresAt; bool mapped; string src; };

//--- engine globals (closed candles, ascending)
const double NA = -1.0e300;
MqlRates g_r[];
int      g_n = 0;
double   g_o[], g_h[], g_l[], g_c[];
datetime g_t[];
double   g_atrA[], g_ema50[], g_ema200[], g_rsi[];
double   g_atr = 0.0, g_close = 0.0;
string   g_trend = "range";
int      g_dp = 2;
Swing    g_pvHi[], g_pvLo[];    // scratch for pivots()
QMPat    g_qms[];

//--- runtime state
CTrade   trade;
Cand     g_cand;               // website candidate
bool     g_candValid = false;
string   g_candStatus = "";
datetime g_lastBar = 0;
datetime g_lastPollW = 0;
datetime g_lastCmdPoll = 0;
datetime g_nextHb = 0;
datetime g_watchUntil = 0;
datetime g_lastHbSent = 0;
datetime g_backoffUntil = 0;
bool     g_symbolOk = false;
bool     g_webOk = true;
bool     g_ntfyErr = false;
long     g_lastCmdTs = 0;
long     g_lastCmdTime = 0;
string   g_nonces[32];
int      g_nonceN = 0;
string   g_ack = "";
string   g_journal[12];
int      g_jn = 0;
string   g_status = "Starting...";
string   g_lastReason = "";
string   g_lastReject = "";
string   g_blocks = "";
string   g_mapInfo = "";
string   g_qmJson = "null";
string   g_lastQmId = "";
string   g_lastQmDecision = "";
int      g_attempts = 0;
string   g_attemptsId = "";
bool     g_eventHb = false;
long     g_pendExp = 0;
string   g_pendTag = "";

//--- runtime (remote-controllable) settings
int      c_lotMode;
double   c_lot, c_risk, c_maxRisk, c_maxSpread, c_maxSl;
int      c_acc;
int      c_tp, c_minConf;
int      c_state;               // 0 run, 1 pause, 2 stop today
int      c_stopDay;

//+------------------------------------------------------------------+
//| small helpers                                                    |
//+------------------------------------------------------------------+
string JEsc(const string s)
  {
   string o = "";
   int n = StringLen(s);
   for(int i = 0; i < n; i++)
     {
      ushort ch = StringGetCharacter(s, i);
      if(ch == '"' || ch == '\\')
         o += "\\" + ShortToString(ch);
      else if(ch < 32)
         o += " ";
      else
         o += ShortToString(ch);
     }
   return o;
  }

string D2(const double v, const int d = 2)
  {
   return DoubleToString(v, d);
  }

string HashHex(const string s)
  {
   uint h = 2166136261;
   int n = StringLen(s);
   for(int i = 0; i < n; i++)
     {
      h ^= (uint)StringGetCharacter(s, i);
      h *= 16777619;
     }
   return StringFormat("%08X", h);
  }

string DoneName(const string id) { return "QMD_DONE_" + HashHex(id); }
string TagFor(const string id)   { return InpComment + "-" + HashHex(id); }

int ServerDay()
  {
   MqlDateTime dt;
   TimeToStruct(TimeTradeServer(), dt);
   return dt.year * 10000 + dt.mon * 100 + dt.day;
  }

long ServerUtcOffset()
  {
   double d = (double)(TimeTradeServer() - TimeGMT());
   return (long)(MathRound(d / 900.0) * 900.0);
  }

void Jr(const string msg)
  {
   MqlDateTime dt;
   TimeToStruct(TimeTradeServer(), dt);
   string line = StringFormat("%02d:%02d ", dt.hour, dt.min) + msg;
   if(g_jn < 12)
     {
      g_journal[g_jn] = line;
      g_jn++;
     }
   else
     {
      for(int i = 1; i < 12; i++)
         g_journal[i - 1] = g_journal[i];
      g_journal[11] = line;
     }
   Print("QMDesk: ", msg);
  }

void SkipReason(const string id, const string reason)
  {
   g_status = "Setup " + id + ": skipped - " + reason;
   g_lastQmDecision = "skipped: " + reason;
   if(reason != g_lastReason)
     {
      g_lastReason = reason;
      Jr("skip " + id + " - " + reason);
     }
  }

bool JGet(const string json, const string key, string &value)
  {
   string pat = "\"" + key + "\"";
   int p = StringFind(json, pat);
   if(p < 0)
      return false;
   p = StringFind(json, ":", p + StringLen(pat));
   if(p < 0)
      return false;
   p++;
   int len = StringLen(json);
   while(p < len)
     {
      ushort c = StringGetCharacter(json, p);
      if(c == ' ' || c == '\t' || c == '\r' || c == '\n')
         p++;
      else
         break;
     }
   if(p >= len)
      return false;
   if(StringGetCharacter(json, p) == '"')
     {
      string o = "";
      int q = p + 1;
      while(q < len)
        {
         ushort ch = StringGetCharacter(json, q);
         if(ch == '\\' && q + 1 < len)
           {
            ushort nx = StringGetCharacter(json, q + 1);
            if(nx == 'n')
               o += " ";
            else
               o += ShortToString(nx);
            q += 2;
            continue;
           }
         if(ch == '"')
            break;
         o += ShortToString(ch);
         q++;
        }
      value = o;
      return true;
     }
   int e2 = p;
   while(e2 < len)
     {
      ushort ch2 = StringGetCharacter(json, e2);
      if(ch2 == ',' || ch2 == '}' || ch2 == '\r' || ch2 == '\n' || ch2 == ' ')
         break;
      e2++;
     }
   value = StringSubstr(json, p, e2 - p);
   return true;
  }

double JNum(const string json, const string key, const double def = 0.0)
  {
   string v;
   if(!JGet(json, key, v))
      return def;
   return StringToDouble(v);
  }

string JStr(const string json, const string key)
  {
   string v = "";
   JGet(json, key, v);
   return v;
  }

double NormPrice(const double price)
  {
   double ts = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   if(ts <= 0.0)
      ts = _Point;
   return NormalizeDouble(MathRound(price / ts) * ts, _Digits);
  }

double Rnd(const double v, const int dp)
  {
   double m = MathPow(10.0, dp);
   return MathRound(v * m) / m;
  }

bool IsBull(const int i) { return g_c[i] > g_o[i]; }
bool IsBear(const int i) { return g_c[i] < g_o[i]; }

//+------------------------------------------------------------------+
//| crypto: SHA-256 and HMAC-SHA256 (hex)                             |
//+------------------------------------------------------------------+
void Sha256(const uchar &data[], uchar &out[])
  {
   uchar key[];
   ArrayResize(key, 0);
   CryptEncode(CRYPT_HASH_SHA256, data, key, out);
  }

string HexOf(const uchar &b[])
  {
   string s = "";
   int n = ArraySize(b);
   for(int i = 0; i < n; i++)
      s += StringFormat("%02x", b[i]);
   return s;
  }

string HmacSha256Hex(const string keyStr, const string msg)
  {
   uchar k[];
   int kl = StringLen(keyStr);
   StringToCharArray(keyStr, k, 0, kl, CP_UTF8);
   ArrayResize(k, kl);
   if(kl > 64)
     {
      uchar hk[];
      Sha256(k, hk);
      ArrayResize(k, ArraySize(hk));
      ArrayCopy(k, hk);
     }
   uchar ipad[64], opad[64];
   for(int i = 0; i < 64; i++)
     {
      uchar kb = (i < ArraySize(k)) ? k[i] : 0;
      ipad[i] = (uchar)(kb ^ 0x36);
      opad[i] = (uchar)(kb ^ 0x5c);
     }
   uchar m[];
   int ml = StringLen(msg);
   StringToCharArray(msg, m, 0, ml, CP_UTF8);
   ArrayResize(m, ml);
   uchar inner[];
   ArrayResize(inner, 64 + ml);
   ArrayCopy(inner, ipad, 0, 0, 64);
   if(ml > 0)
      ArrayCopy(inner, m, 64, 0, ml);
   uchar h1[];
   Sha256(inner, h1);
   uchar outer[];
   ArrayResize(outer, 64 + ArraySize(h1));
   ArrayCopy(outer, opad, 0, 0, 64);
   ArrayCopy(outer, h1, 64, 0, ArraySize(h1));
   uchar h2[];
   Sha256(outer, h2);
   return HexOf(h2);
  }

//+------------------------------------------------------------------+
//| QM engine (port of the website's js/engine.js, closed bars only)  |
//+------------------------------------------------------------------+
void EmaArr(const double &vals[], const int n, const int p, double &out[])
  {
   ArrayResize(out, n);
   double k = 2.0 / (p + 1), prev = 0.0, sum = 0.0;
   for(int i = 0; i < n; i++)
     {
      if(i < p)
        {
         sum += vals[i];
         out[i] = NA;
         if(i == p - 1)
           {
            prev = sum / p;
            out[i] = prev;
           }
         continue;
        }
      prev = vals[i] * k + prev * (1.0 - k);
      out[i] = prev;
     }
  }

void RsiArr(const double &cl[], const int n, const int p, double &out[])
  {
   ArrayResize(out, n);
   ArrayInitialize(out, NA);
   double g = 0.0, l = 0.0;
   for(int i = 1; i < n; i++)
     {
      double ch = cl[i] - cl[i - 1];
      double up = MathMax(ch, 0.0), dn = MathMax(-ch, 0.0);
      if(i <= p)
        {
         g += up;
         l += dn;
         if(i == p)
           {
            g /= p;
            l /= p;
            out[i] = (l == 0.0) ? 100.0 : 100.0 - 100.0 / (1.0 + g / l);
           }
         continue;
        }
      g = (g * (p - 1) + up) / p;
      l = (l * (p - 1) + dn) / p;
      out[i] = (l == 0.0) ? 100.0 : 100.0 - 100.0 / (1.0 + g / l);
     }
  }

void AtrArr(const int n, const int p, double &out[])
  {
   ArrayResize(out, n);
   ArrayInitialize(out, NA);
   double a = 0.0;
   for(int i = 0; i < n; i++)
     {
      double tr;
      if(i == 0)
         tr = g_h[i] - g_l[i];
      else
         tr = MathMax(g_h[i] - g_l[i], MathMax(MathAbs(g_h[i] - g_c[i - 1]), MathAbs(g_l[i] - g_c[i - 1])));
      if(i < p)
        {
         a += tr;
         if(i == p - 1)
           {
            a /= p;
            out[i] = a;
           }
         continue;
        }
      a = (a * (p - 1) + tr) / p;
      out[i] = a;
     }
  }

// same trend rule as buildContext(): EMA50 vs EMA200 and close
string TrendOfCloses(const double &cl[], const int n)
  {
   if(n < 60)
      return "range";
   double e50[], e200[];
   EmaArr(cl, n, 50, e50);
   EmaArr(cl, n, 200, e200);
   double a = e50[n - 1], b = e200[n - 1];
   if(b < -1.0e299)
      b = a;
   double close = cl[n - 1];
   if(a < -1.0e299)
      return "range";
   if(a > b && close > a)
      return "up";
   if(a < b && close < a)
      return "down";
   return "range";
  }

// pivots(c, left, right): highs/lows with the same tie rules as the site
void Pivots(const int left, const int right, Swing &hi[], Swing &lo[])
  {
   ArrayResize(hi, 0);
   ArrayResize(lo, 0);
   for(int i = left; i < g_n - right; i++)
     {
      bool isH = true, isL = true;
      for(int j = i - left; j <= i + right; j++)
        {
         if(j == i)
            continue;
         if(g_h[j] >= g_h[i] && (j > i || g_h[j] > g_h[i]))
            isH = false;
         if(g_l[j] <= g_l[i] && (j > i || g_l[j] < g_l[i]))
            isL = false;
         if(!isH && !isL)
            break;
        }
      if(isH)
        {
         int m = ArraySize(hi);
         ArrayResize(hi, m + 1);
         hi[m].i = i; hi[m].p = g_h[i]; hi[m].t = g_t[i]; hi[m].k = 1;
        }
      if(isL)
        {
         int m2 = ArraySize(lo);
         ArrayResize(lo, m2 + 1);
         lo[m2].i = i; lo[m2].p = g_l[i]; lo[m2].t = g_t[i]; lo[m2].k = -1;
        }
     }
  }

void SwingSeq(const int L, Swing &out[])
  {
   Swing hi[], lo[];
   Pivots(L, L, hi, lo);
   ArrayResize(out, 0);
   int a = 0, b = 0, na = ArraySize(hi), nb = ArraySize(lo);
   while(a < na || b < nb)
     {
      Swing s;
      if(b >= nb || (a < na && hi[a].i <= lo[b].i))
        {
         s = hi[a];
         a++;
        }
      else
        {
         s = lo[b];
         b++;
        }
      int m = ArraySize(out);
      if(m > 0 && out[m - 1].k == s.k)
        {
         if((s.k == 1 && s.p > out[m - 1].p) || (s.k == -1 && s.p < out[m - 1].p))
            out[m - 1] = s;
        }
      else
        {
         ArrayResize(out, m + 1);
         out[m] = s;
        }
     }
  }

void FindQMs()
  {
   ArrayResize(g_qms, 0);
   Swing s[];
   SwingSeq(3, s);
   int ns = ArraySize(s);
   for(int k = 0; k + 2 < ns; k++)
     {
      Swing a = s[k], b = s[k + 1], d = s[k + 2];
      bool bullQ = (a.k == -1 && b.k == 1 && d.k == -1 && d.p < a.p - g_atr * 0.2);
      bool bearQ = (a.k == 1 && b.k == -1 && d.k == 1 && d.p > a.p + g_atr * 0.2);
      if(!bullQ && !bearQ)
         continue;
      int brk = -1;
      for(int m = d.i + 1; m < g_n && m <= d.i + 60; m++)
        {
         if(bullQ && g_c[m] > b.p) { brk = m; break; }
         if(bearQ && g_c[m] < b.p) { brk = m; break; }
         if(bullQ && g_c[m] < d.p) break;
         if(bearQ && g_c[m] > d.p) break;
        }
      if(brk < 0)
         continue;
      int failAt = -1, filled = -1;
      for(int m2 = brk + 1; m2 < g_n; m2++)
        {
         if(bullQ)
           {
            if(g_c[m2] < d.p) { failAt = m2; break; }
            if(filled < 0 && g_l[m2] <= a.p) filled = m2;
           }
         else
           {
            if(g_c[m2] > d.p) { failAt = m2; break; }
            if(filled < 0 && g_h[m2] >= a.p) filled = m2;
           }
        }
      int q = ArraySize(g_qms);
      ArrayResize(g_qms, q + 1);
      g_qms[q].dir = bullQ ? 1 : -1;
      g_qms[q].hasPrev = (k > 0);
      if(k > 0)
         g_qms[q].prev = s[k - 1];
      g_qms[q].ls = a;
      g_qms[q].mid = b;
      g_qms[q].head = d;
      g_qms[q].brk = brk;
      g_qms[q].filled = filled;
      g_qms[q].failAt = failAt;
     }
  }

struct SrZone { double top; double bottom; };

// nearest 6 support/resistance zones (same clustering as srLevels)
int SrLevels(SrZone &zones[])
  {
   Swing hi[], lo[];
   Pivots(5, 5, hi, lo);
   int nh = ArraySize(hi), nl = ArraySize(lo), np = nh + nl;
   double pr[];
   ArrayResize(pr, np);
   for(int i = 0; i < nh; i++)
      pr[i] = hi[i].p;
   for(int j = 0; j < nl; j++)
      pr[nh + j] = lo[j].p;
   ArraySort(pr);
   double tol = g_atr * 0.6;
   SrZone all[];
   ArrayResize(all, 0);
   int gi = 0;
   while(gi < np)
     {
      double gmin = pr[gi], gmax = pr[gi];
      int cnt = 1, e = gi + 1;
      while(e < np && pr[e] - gmin <= tol)
        {
         gmax = pr[e];
         cnt++;
         e++;
        }
      if(cnt >= 2)
        {
         double top = gmax, bot = gmin, mid = (top + bot) / 2.0;
         if(top - bot < g_atr * 0.3)
           {
            top = mid + g_atr * 0.15;
            bot = mid - g_atr * 0.15;
           }
         int m = ArraySize(all);
         ArrayResize(all, m + 1);
         all[m].top = top;
         all[m].bottom = bot;
        }
      gi = e;
     }
   // sort by distance of the zone midpoint to the close (stable insertion sort)
   int na = ArraySize(all);
   for(int x = 1; x < na; x++)
     {
      SrZone cur = all[x];
      double dcur = MathAbs((cur.top + cur.bottom) / 2.0 - g_close);
      int y = x - 1;
      while(y >= 0 && MathAbs((all[y].top + all[y].bottom) / 2.0 - g_close) > dcur)
        {
         all[y + 1] = all[y];
         y--;
        }
      all[y + 1] = cur;
     }
   int keep = MathMin(6, na);
   ArrayResize(zones, keep);
   for(int z = 0; z < keep; z++)
      zones[z] = all[z];
   return keep;
  }

// targets for plans: swing highs/lows (4/4) plus the edges of the S/R zones
void QmTargets(const int dir, const double from, double &tg[])
  {
   ArrayResize(tg, 0);
   Swing hi[], lo[];
   Pivots(4, 4, hi, lo);
   if(dir == 1)
     {
      for(int i = 0; i < ArraySize(hi); i++)
         if(hi[i].p > from)
           {
            int m = ArraySize(tg);
            ArrayResize(tg, m + 1);
            tg[m] = hi[i].p;
           }
     }
   else
     {
      for(int j = 0; j < ArraySize(lo); j++)
         if(lo[j].p < from)
           {
            int m2 = ArraySize(tg);
            ArrayResize(tg, m2 + 1);
            tg[m2] = lo[j].p;
           }
     }
   SrZone z[];
   int nz = SrLevels(z);
   for(int k = 0; k < nz; k++)
     {
      if(dir == 1 && z[k].bottom > from)
        {
         int m3 = ArraySize(tg);
         ArrayResize(tg, m3 + 1);
         tg[m3] = z[k].bottom;
        }
      if(dir == -1 && z[k].top < from)
        {
         int m4 = ArraySize(tg);
         ArrayResize(tg, m4 + 1);
         tg[m4] = z[k].top;
        }
     }
  }

// makePlan(): stop sanity, TP1-3, R:R and the confidence score
bool MakePlan(const int dir, const double entry0, const double sl0, const string status, const int base, const double &targets[], Plan &p)
  {
   double s = (dir == 1) ? 1.0 : -1.0, entry = entry0, sl = sl0;
   double risk = MathAbs(entry - sl);
   if(!(risk > 0.0) || risk < g_atr * 0.15)
     {
      risk = MathMax(risk, g_atr * 0.5);
      sl = entry - s * risk;
     }
   if(risk > g_atr * 6.0)
      return false;
   // candidate targets at least 1.5R away, nearest first
   double cands[];
   ArrayResize(cands, 0);
   for(int i = 0; i < ArraySize(targets); i++)
      if((targets[i] - entry) * s >= risk * 1.5)
        {
         int m = ArraySize(cands);
         ArrayResize(cands, m + 1);
         cands[m] = targets[i];
        }
   int nc = ArraySize(cands);
   for(int a = 1; a < nc; a++)
     {
      double cur = cands[a];
      int b = a - 1;
      while(b >= 0 && (cands[b] - cur) * s > 0.0)
        {
         cands[b + 1] = cands[b];
         b--;
        }
      cands[b + 1] = cur;
     }
   double tp1 = entry + s * risk;
   double tp2 = (nc > 0) ? cands[0] : entry + s * risk * 2.0;
   if((tp2 - entry) * s > risk * 4.0)
      tp2 = entry + s * risk * 2.0;
   double tp3 = entry + s * MathMax(risk * 3.0, (tp2 - entry) * s + risk);
   for(int r = 0; r < nc; r++)
      if((cands[r] - tp2) * s >= risk * 0.8)
        {
         if((cands[r] - entry) * s <= risk * 6.0)
            tp3 = cands[r];
         break;
        }
   double rr = MathAbs(tp2 - entry) / risk;
   double conf = base;
   bool aligned = (g_trend == "up" && dir == 1) || (g_trend == "down" && dir == -1);
   bool counter = (g_trend == "up" && dir == -1) || (g_trend == "down" && dir == 1);
   if(aligned)
      conf += 10;
   else if(counter)
      conf -= 10;
   if(status == "active")
      conf += 6;
   if(rr >= 2.0)
      conf += 4;
   double rs = g_rsi[g_n - 1];
   if(rs > -1.0e299)
     {
      if(dir == 1 && rs > 75.0)
         conf -= 6;
      if(dir == -1 && rs < 25.0)
         conf -= 6;
     }
   conf = MathMax(5.0, MathMin(92.0, MathRound(conf)));
   p.ok = true;
   p.dir = dir;
   p.status = status;
   if(status == "active")
      p.orderType = "market";
   else if(dir == 1)
      p.orderType = (entry < g_close) ? "buy limit" : "buy stop";
   else
      p.orderType = (entry > g_close) ? "sell limit" : "sell stop";
   p.entry = Rnd(entry, g_dp);
   p.sl = Rnd(sl, g_dp);
   p.tp[0] = Rnd(tp1, g_dp);
   p.tp[1] = Rnd(tp2, g_dp);
   p.tp[2] = Rnd(tp3, g_dp);
   p.rr = MathRound(rr * 10.0) / 10.0;
   p.conf = (int)conf;
   return true;
  }

string AnchorOf(const datetime a, const datetime b)
  {
   long off = ServerUtcOffset();
   return IntegerToString(((long)a - off) / 60) + "-" + IntegerToString(((long)b - off) / 60);
  }

bool QmSetup(const QMPat &q, Plan &p)
  {
   int n = g_n, last = n - 1;
   bool bullQ = (q.dir == 1);
   double L = q.ls.p, A = g_atr;
   int age = n - 1 - q.brk;
   bool atLevel = bullQ ? (g_l[last] <= L + A * 0.2 && g_c[last] > L - A * 0.1)
                        : (g_h[last] >= L - A * 0.2 && g_c[last] < L + A * 0.1);
   bool act = atLevel && (bullQ ? IsBull(last) : IsBear(last));
   bool waiting = bullQ ? (g_close > L) : (g_close < L);
   if(!(act || waiting))
      return false;
   double tg[];
   QmTargets(q.dir, L, tg);
   int base = 50 + (q.filled < 0 ? 6 : 0) + (age <= 30 ? 4 : 0);
   double sl = bullQ ? q.head.p - A * 0.3 : q.head.p + A * 0.3;
   if(!MakePlan(q.dir, act ? g_close : L, sl, act ? "active" : "pending", base, tg, p))
      return false;
   p.type = bullQ ? 0 : 1;
   p.anchor = AnchorOf(q.head.t, g_t[q.brk]);
   p.label = bullQ ? "QM Buy" : "QM Sell";
   return true;
  }

bool QmTR(Plan &p)
  {
   int n = g_n, last = n - 1;
   int qi = -1;
   for(int i = 0; i < ArraySize(g_qms); i++)
      if(g_qms[i].failAt >= 0 && g_qms[i].failAt >= n - 40)
         qi = i;
   if(qi < 0)
      return false;
   QMPat q = g_qms[qi];
   double A = g_atr;
   bool failedBuy = (q.dir == 1);
   int dir = failedBuy ? -1 : 1;
   double H = q.head.p, L = q.ls.p;
   double sl = failedBuy ? MathMax(L, H) + A * 0.3 : MathMin(L, H) - A * 0.3;
   bool stopped = false;
   int retest = -1;
   for(int m = q.failAt + 1; m < n; m++)
     {
      if(failedBuy)
        {
         if(g_h[m] > sl) { stopped = true; break; }
         if(g_h[m] >= H - A * 0.2) retest = m;
        }
      else
        {
         if(g_l[m] < sl) { stopped = true; break; }
         if(g_l[m] <= H + A * 0.2) retest = m;
        }
     }
   if(stopped)
      return false;
   bool act = (retest >= n - 4 || q.failAt >= n - 2) && (failedBuy ? (IsBear(last) && g_close < H) : (IsBull(last) && g_close > H));
   bool waiting = failedBuy ? (g_close < H) : (g_close > H);
   if(!(act || waiting))
      return false;
   double tg[];
   QmTargets(dir, H, tg);
   int base = 52 + ((n - 1 - q.failAt) <= 10 ? 4 : 0);
   if(!MakePlan(dir, act ? g_close : H, sl, act ? "active" : "pending", base, tg, p))
      return false;
   p.type = 2;
   p.anchor = AnchorOf(q.head.t, g_t[q.failAt]);
   p.label = failedBuy ? "QM TR (failed Buy -> Sell)" : "QM TR (failed Sell -> Buy)";
   return true;
  }

// latest valid QM of one direction within the last 120 bars (stratQMBuy / stratQMSell)
bool QmLatest(const int dir, Plan &p, int &brkOut)
  {
   int qi = -1;
   for(int i = 0; i < ArraySize(g_qms); i++)
      if(g_qms[i].dir == dir && g_qms[i].brk >= g_n - 120 && g_qms[i].failAt < 0)
         qi = i;
   if(qi < 0)
      return false;
   brkOut = g_qms[qi].brk;
   return QmSetup(g_qms[qi], p);
  }

// stratQM(): a live QM TR flip wins; otherwise the most recent valid QM Buy/Sell; ties by confidence
bool QmSelect(Plan &out)
  {
   FindQMs();
   Plan tr, pb, ps;
   tr.ok = false; pb.ok = false; ps.ok = false;
   int bb = -1, bs = -1;
   bool hasTR = QmTR(tr);
   bool hasB = QmLatest(1, pb, bb);
   bool hasS = QmLatest(-1, ps, bs);
   if(hasTR)
     {
      out = tr;
      return true;
     }
   if(hasB && hasS)
     {
      if(bb != bs)
         out = (bb > bs) ? pb : ps;
      else
         out = (pb.conf >= ps.conf) ? pb : ps;
      return true;
     }
   if(hasB)
     {
      out = pb;
      return true;
     }
   if(hasS)
     {
      out = ps;
      return true;
     }
   return false;
  }

bool LoadCandles()
  {
   int need = MathMax(300, MathMin(3000, InpBars));
   ArraySetAsSeries(g_r, false);
   int got = CopyRates(_Symbol, InpTF, 1, need, g_r);
   if(got < 250)
      return false;
   g_n = got;
   ArrayResize(g_o, got); ArrayResize(g_h, got); ArrayResize(g_l, got); ArrayResize(g_c, got); ArrayResize(g_t, got);
   for(int i = 0; i < got; i++)
     {
      g_o[i] = g_r[i].open; g_h[i] = g_r[i].high; g_l[i] = g_r[i].low; g_c[i] = g_r[i].close; g_t[i] = g_r[i].time;
     }
   g_dp = _Digits;
   AtrArr(g_n, 14, g_atrA);
   EmaArr(g_c, g_n, 50, g_ema50);
   EmaArr(g_c, g_n, 200, g_ema200);
   RsiArr(g_c, g_n, 14, g_rsi);
   g_close = g_c[g_n - 1];
   g_atr = g_atrA[g_n - 1];
   if(g_atr < -1.0e299 || g_atr <= 0.0)
      g_atr = g_h[g_n - 1] - g_l[g_n - 1];
   double a = g_ema50[g_n - 1], b = g_ema200[g_n - 1];
   if(b < -1.0e299)
      b = a;
   g_trend = "range";
   if(a > -1.0e299)
     {
      if(a > b && g_close > a)
         g_trend = "up";
      else if(a < b && g_close < a)
         g_trend = "down";
     }
   return true;
  }

string HtfTrend()
  {
   MqlRates hr[];
   ArraySetAsSeries(hr, false);
   int got = CopyRates(_Symbol, InpTrendTF, 1, 500, hr);
   if(got < 210)
      return "n/a";
   double cl[];
   ArrayResize(cl, got);
   for(int i = 0; i < got; i++)
      cl[i] = hr[i].close;
   return TrendOfCloses(cl, got);
  }

//+------------------------------------------------------------------+
//| remote-controllable settings (inputs + saved overrides)           |
//+------------------------------------------------------------------+
void CfgFromInputs()
  {
   c_lotMode = (int)InpLotMode;
   c_lot = InpFixedLot;
   c_risk = InpRiskPercent;
   c_maxRisk = InpMaxRiskPercent;
   c_maxSpread = InpMaxSpreadPts;
   c_maxSl = InpMaxSlDist;
   c_acc = (int)InpAccType;
   c_tp = InpTpTarget;
   c_minConf = InpMinConfidence;
   c_state = 0;
   c_stopDay = 0;
  }

void CfgSave()
  {
   GlobalVariableSet("QMD_C_SET", 1);
   GlobalVariableSet("QMD_C_LOTMODE", c_lotMode);
   GlobalVariableSet("QMD_C_LOT", c_lot);
   GlobalVariableSet("QMD_C_RISK", c_risk);
   GlobalVariableSet("QMD_C_MAXRISK", c_maxRisk);
   GlobalVariableSet("QMD_C_MAXSPR", c_maxSpread);
   GlobalVariableSet("QMD_C_MAXSL", c_maxSl);
   GlobalVariableSet("QMD_C_ACC", c_acc);
   GlobalVariableSet("QMD_C_TP", c_tp);
   GlobalVariableSet("QMD_C_MINCONF", c_minConf);
   GlobalVariableSet("QMD_C_STATE", c_state);
   GlobalVariableSet("QMD_C_STOPDAY", c_stopDay);
  }

void CfgLoad()
  {
   CfgFromInputs();
   if(InpUseSavedRemote && GlobalVariableCheck("QMD_C_SET"))
     {
      c_lotMode = (int)GlobalVariableGet("QMD_C_LOTMODE");
      c_lot = GlobalVariableGet("QMD_C_LOT");
      c_risk = GlobalVariableGet("QMD_C_RISK");
      c_maxRisk = GlobalVariableGet("QMD_C_MAXRISK");
      c_maxSpread = GlobalVariableGet("QMD_C_MAXSPR");
      c_maxSl = GlobalVariableGet("QMD_C_MAXSL");
      c_acc = (int)GlobalVariableGet("QMD_C_ACC");
      c_tp = (int)GlobalVariableGet("QMD_C_TP");
      c_minConf = (int)GlobalVariableGet("QMD_C_MINCONF");
      c_state = (int)GlobalVariableGet("QMD_C_STATE");
      c_stopDay = (int)GlobalVariableGet("QMD_C_STOPDAY");
      Jr("restored settings saved from the website");
     }
   if(c_lot > InpHardMaxLot)
      c_lot = InpHardMaxLot;
  }

bool IsCent()
  {
   if(c_acc == 2)
      return true;
   if(c_acc == 1)
      return false;
   string cur = AccountInfoString(ACCOUNT_CURRENCY);
   StringToUpper(cur);
   string nm = AccountInfoString(ACCOUNT_NAME) + " " + AccountInfoString(ACCOUNT_SERVER) + " " + AccountInfoString(ACCOUNT_COMPANY);
   StringToUpper(nm);
   return (cur == "USC" || cur == "EUC" || cur == "GBC" || StringFind(nm, "CENT") >= 0);
  }

double UsdFactor() { return IsCent() ? 0.01 : 1.0; }

string StateName()
  {
   if(c_state == 1)
      return "PAUSED";
   if(c_state == 2)
      return "STOPPED_TODAY";
   return "RUNNING";
  }

//+------------------------------------------------------------------+
//| account / position state                                         |
//+------------------------------------------------------------------+
bool HasPosition()
  {
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong t = PositionGetTicket(i);
      if(t == 0)
         continue;
      if(PositionGetString(POSITION_SYMBOL) == _Symbol && PositionGetInteger(POSITION_MAGIC) == InpMagic)
         return true;
     }
   return false;
  }

ulong FindPending(string &tag)
  {
   for(int i = OrdersTotal() - 1; i >= 0; i--)
     {
      ulong t = OrderGetTicket(i);
      if(t == 0)
         continue;
      if(OrderGetString(ORDER_SYMBOL) == _Symbol && OrderGetInteger(ORDER_MAGIC) == InpMagic)
        {
         tag = OrderGetString(ORDER_COMMENT);
         return t;
        }
     }
   return 0;
  }

double TodayPnlAcc()
  {
   datetime from = StringToTime(TimeToString(TimeTradeServer(), TIME_DATE));
   if(!HistorySelect(from, TimeTradeServer() + 120))
      return 0.0;
   double sum = 0.0;
   int n = HistoryDealsTotal();
   for(int i = 0; i < n; i++)
     {
      ulong d = HistoryDealGetTicket(i);
      if(d == 0)
         continue;
      if(HistoryDealGetInteger(d, DEAL_MAGIC) != InpMagic)
         continue;
      long e = HistoryDealGetInteger(d, DEAL_ENTRY);
      if(e != DEAL_ENTRY_OUT && e != DEAL_ENTRY_INOUT)
         continue;
      sum += HistoryDealGetDouble(d, DEAL_PROFIT) + HistoryDealGetDouble(d, DEAL_SWAP) + HistoryDealGetDouble(d, DEAL_COMMISSION);
     }
   return sum;
  }

bool InHours()
  {
   if(!InpUseHours)
      return true;
   MqlDateTime dt;
   TimeToStruct(TimeTradeServer(), dt);
   if(InpStartHour <= InpEndHour)
      return (dt.hour >= InpStartHour && dt.hour < InpEndHour);
   return (dt.hour >= InpStartHour || dt.hour < InpEndHour);
  }

bool LooksLikeGold()
  {
   string s = _Symbol;
   StringToUpper(s);
   return (StringFind(s, "XAU") >= 0 || StringFind(s, "GOLD") >= 0);
  }

bool TradingAllowed(string &why)
  {
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED))
     { why = "Algo Trading button is OFF in the terminal"; return false; }
   if(!MQLInfoInteger(MQL_TRADE_ALLOWED))
     { why = "Algo trading is not allowed for this EA (tick Allow Algo Trading in its properties)"; return false; }
   if(!AccountInfoInteger(ACCOUNT_TRADE_ALLOWED))
     { why = "Trading is disabled on this account (investor password?)"; return false; }
   if(!AccountInfoInteger(ACCOUNT_TRADE_EXPERT))
     { why = "The broker does not allow EAs on this account"; return false; }
   return true;
  }

//+------------------------------------------------------------------+
//| sizing                                                           |
//+------------------------------------------------------------------+
double LossAtLots(const bool isBuy, const double lots, const double entry, const double sl)
  {
   double p = 0.0;
   ENUM_ORDER_TYPE t = isBuy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   if(!OrderCalcProfit(t, _Symbol, lots, entry, sl, p))
      return -1.0;
   return MathAbs(p);
  }

double NormLots(const double lots)
  {
   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   double vmin = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double vmax = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   if(step <= 0.0)
      step = 0.01;
   double v = MathFloor(lots / step + 1e-9) * step;
   if(v < vmin)
      v = vmin;
   if(v > vmax)
      v = vmax;
   return NormalizeDouble(v, (step < 0.01) ? 3 : 2);
  }

//+------------------------------------------------------------------+
//| chart drawing and notifications                                  |
//+------------------------------------------------------------------+
void DrawLevel(const string name, const double price, const color clr, const string text)
  {
   string n = "QMD_" + name;
   if(ObjectFind(0, n) < 0)
      ObjectCreate(0, n, OBJ_HLINE, 0, 0, price);
   ObjectSetDouble(0, n, OBJPROP_PRICE, price);
   ObjectSetInteger(0, n, OBJPROP_COLOR, clr);
   ObjectSetInteger(0, n, OBJPROP_STYLE, STYLE_DASH);
   ObjectSetInteger(0, n, OBJPROP_BACK, true);
   ObjectSetString(0, n, OBJPROP_TEXT, text);
   ObjectSetString(0, n, OBJPROP_TOOLTIP, text);
  }

void ClearDrawing() { ObjectsDeleteAll(0, "QMD_"); }

void DrawPlan(const string label, const double entry, const double sl, const double tp)
  {
   if(!InpDraw)
      return;
   DrawLevel("ENTRY", entry, clrDodgerBlue, label + " entry " + DoubleToString(entry, _Digits));
   DrawLevel("SL", sl, clrTomato, "SL " + DoubleToString(sl, _Digits));
   DrawLevel("TP", tp, clrMediumSeaGreen, "TP " + DoubleToString(tp, _Digits));
   ChartRedraw(0);
  }

void Notify(const string msg)
  {
   Jr(msg);
   g_eventHb = true;
   if(InpSendPush)
      SendNotification("QMDesk: " + msg);
  }

bool CancelPending(const string why)
  {
   string tag = "";
   ulong t = FindPending(tag);
   if(t == 0)
      return false;
   if(trade.OrderDelete(t))
     {
      Notify("Pending order #" + IntegerToString((long)t) + " cancelled: " + why);
      g_pendExp = 0;
      return true;
     }
   Jr("could not cancel #" + IntegerToString((long)t) + " " + trade.ResultRetcodeDescription());
   return false;
  }

//+------------------------------------------------------------------+
//| web                                                              |
//+------------------------------------------------------------------+
int HttpCall(const string method, const string url, const string headers, const string body, string &resp)
  {
   char post[];
   char result[];
   string rh;
   int bl = StringLen(body);
   if(bl > 0)
     {
      StringToCharArray(body, post, 0, bl, CP_UTF8);
      ArrayResize(post, bl);
     }
   ResetLastError();
   int code = WebRequest(method, url, headers, 6000, post, result, rh);
   if(code == -1)
     {
      int err = GetLastError();
      resp = "err" + IntegerToString(err);
      return -err;
     }
   resp = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return code;
  }

bool HttpGet(const string baseUrl, string &body, int &httpCode)
  {
   string url = baseUrl + ((StringFind(baseUrl, "?") >= 0) ? "&" : "?") + "t=" + IntegerToString((long)TimeGMT());
   string resp;
   int code = HttpCall("GET", url, "Cache-Control: no-cache\r\n", "", resp);
   httpCode = code;
   if(code < 0)
     {
      if(code == -4060)
         Jr("WebRequest blocked: add the host of " + baseUrl + " under Tools > Options > Expert Advisors > Allow WebRequest");
      else
         Jr("WebRequest error " + IntegerToString(-code) + " for " + baseUrl);
      return false;
     }
   if(code != 200)
      return false;
   body = resp;
   return true;
  }

//+------------------------------------------------------------------+
//| PAXG -> broker mapping (website signal source only)               |
//+------------------------------------------------------------------+
bool GetOffset(const Cand &c, double &offset)
  {
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   if(bid <= 0.0 || ask <= 0.0)
      return false;
   double mid = (bid + ask) / 2.0;
   string how = "";
   offset = 0.0;
   bool ok = false;
   if(InpMapMode == MAP_FIXED)
     {
      offset = InpFixedOffset;
      how = "fixed";
      ok = true;
     }
   if(!ok && InpMapMode == MAP_AUTO)
     {
      string body;
      int code;
      if(HttpGet(InpPaxgUrl, body, code))
        {
         double paxg = JNum(body, "price");
         if(paxg > 100.0)
           {
            offset = mid - paxg;
            how = "auto (PAXG " + D2(paxg) + ")";
            ok = true;
           }
        }
     }
   if(!ok)
     {
      if(c.refPrice <= 0.0)
         return false;
      offset = mid - c.refPrice;
      how = "relative (ref " + D2(c.refPrice) + ")";
      ok = true;
     }
   if(MathAbs(offset) > InpMaxOffsetUsd)
     {
      g_mapInfo = "offset " + D2(offset) + " too big (" + how + ")";
      return false;
     }
   g_mapInfo = how + ", offset " + D2(offset);
   return true;
  }

//+------------------------------------------------------------------+
//| order placement                                                  |
//+------------------------------------------------------------------+
void TryTrade(Cand &c)
  {
   bool isBuy = (c.side == "BUY");
   if(c.id == "" || (c.side != "BUY" && c.side != "SELL"))
     {
      SkipReason(c.id, "bad setup data");
      return;
     }
   if(GlobalVariableCheck(DoneName(c.id)))
     {
      g_status = "Setup " + c.id + " already traded - waiting for the next one";
      return;
     }
   if(c_state == 2 && c_stopDay != ServerDay())
     {
      c_state = 0;
      CfgSave();
      Jr("new server day: bot is running again");
     }
   if(c_state == 1)
     {
      SkipReason(c.id, "bot is paused (from the website)");
      return;
     }
   if(c_state == 2)
     {
      SkipReason(c.id, "stopped for today (from the website)");
      return;
     }
   if(!g_symbolOk)
     {
      SkipReason(c.id, "chart symbol " + _Symbol + " is not gold (attach to XAUUSD)");
      return;
     }
   string why = "";
   if(!TradingAllowed(why))
     {
      SkipReason(c.id, why);
      return;
     }
   if((c.qmType == "Buy" && !InpTradeQMBuy) || (c.qmType == "Sell" && !InpTradeQMSell) || (c.qmType == "TR" && !InpTradeQMTR))
     {
      SkipReason(c.id, "QM " + c.qmType + " is disabled in the inputs");
      return;
     }
   if(c.conf < c_minConf)
     {
      SkipReason(c.id, "confidence " + D2(c.conf, 0) + " < " + IntegerToString(c_minConf));
      return;
     }
   if(!InHours())
     {
      SkipReason(c.id, "outside the trading hours window");
      return;
     }
   if(InpDailyLossUsd > 0.0 && TodayPnlAcc() * UsdFactor() <= -InpDailyLossUsd)
     {
      SkipReason(c.id, "daily loss limit reached");
      return;
     }
   if(g_attemptsId != c.id)
     {
      g_attemptsId = c.id;
      g_attempts = 0;
     }
   if(g_attempts >= 3)
     {
      SkipReason(c.id, "3 failed order attempts");
      return;
     }
   if(HasPosition())
     {
      SkipReason(c.id, "a position is already open (one trade at a time)");
      return;
     }
   string ptag = "";
   ulong pt = FindPending(ptag);
   string myTag = TagFor(c.id);
   if(pt != 0)
     {
      if(StringFind(ptag, myTag) >= 0)
        {
         g_status = "Setup " + c.id + ": pending order #" + IntegerToString((long)pt) + " is waiting";
         return;
        }
      if(!CancelPending("replaced by newer setup " + c.id))
        {
         SkipReason(c.id, "old pending order could not be cancelled");
         return;
        }
     }
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   if(bid <= 0.0 || ask <= 0.0)
     {
      SkipReason(c.id, "no quotes");
      return;
     }
   double spread = (ask - bid) / _Point;
   if(spread > c_maxSpread)
     {
      SkipReason(c.id, "spread " + D2(spread, 0) + " > " + D2(c_maxSpread, 0) + " points");
      return;
     }
   bool isMarket = (c.orderType == "market");
   if(isMarket && c.createdAt > 0 && (long)TimeGMT() - c.createdAt > (long)InpMaxSignalAgeMin * 60)
     {
      SkipReason(c.id, "market setup older than " + IntegerToString(InpMaxSignalAgeMin) + " min");
      return;
     }
   double off = 0.0;
   if(!c.mapped)
     {
      if(!GetOffset(c, off))
        {
         SkipReason(c.id, "cannot map the PAXG price to the broker price (" + g_mapInfo + ")");
         return;
        }
     }
   else
      g_mapInfo = "native broker prices";
   double entry = NormPrice(c.entry + off);
   double sl    = NormPrice(c.sl + off);
   double tpRaw = (c_tp == 1) ? c.tp1 : ((c_tp == 3) ? c.tp3 : c.tp2);
   double tp    = NormPrice(tpRaw + off);
   if(isBuy && !(sl < entry && tp > entry))
     {
      SkipReason(c.id, "levels invalid for a buy");
      return;
     }
   if(!isBuy && !(sl > entry && tp < entry))
     {
      SkipReason(c.id, "levels invalid for a sell");
      return;
     }
   double stopsLvl = (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL) * _Point;
   ENUM_ORDER_TYPE otype = ORDER_TYPE_BUY;
   double price = entry;
   bool pending = true;
   if(isMarket)
     {
      pending = false;
      otype = isBuy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
      price = isBuy ? ask : bid;
      if(MathAbs(price - entry) > InpMaxDriftUsd)
        {
         SkipReason(c.id, "price " + DoubleToString(price, _Digits) + " is " + D2(MathAbs(price - entry)) + " from the entry " + DoubleToString(entry, _Digits) + " (max drift " + D2(InpMaxDriftUsd) + ")");
         return;
        }
     }
   else
     {
      bool isLimit = (StringFind(c.orderType, "limit") >= 0);
      if(isBuy && isLimit)
        {
         if(entry < ask - stopsLvl) otype = ORDER_TYPE_BUY_LIMIT; else { otype = ORDER_TYPE_BUY; pending = false; }
        }
      else if(!isBuy && isLimit)
        {
         if(entry > bid + stopsLvl) otype = ORDER_TYPE_SELL_LIMIT; else { otype = ORDER_TYPE_SELL; pending = false; }
        }
      else if(isBuy)
        {
         if(entry > ask + stopsLvl) otype = ORDER_TYPE_BUY_STOP; else { otype = ORDER_TYPE_BUY; pending = false; }
        }
      else
        {
         if(entry < bid - stopsLvl) otype = ORDER_TYPE_SELL_STOP; else { otype = ORDER_TYPE_SELL; pending = false; }
        }
      if(!pending)
        {
         price = isBuy ? ask : bid;
         if(MathAbs(price - entry) > InpMaxDriftUsd)
           {
            SkipReason(c.id, "price " + DoubleToString(price, _Digits) + " is " + D2(MathAbs(price - entry)) + " from the planned entry " + DoubleToString(entry, _Digits) + " (max drift " + D2(InpMaxDriftUsd) + ")");
            return;
           }
        }
     }
   if(isBuy && !(sl < price && tp > price))
     {
      SkipReason(c.id, "SL/TP no longer valid around " + DoubleToString(price, _Digits));
      return;
     }
   if(!isBuy && !(sl > price && tp < price))
     {
      SkipReason(c.id, "SL/TP no longer valid around " + DoubleToString(price, _Digits));
      return;
     }
   if(MathAbs(price - sl) < stopsLvl || MathAbs(tp - price) < stopsLvl)
     {
      SkipReason(c.id, "SL/TP closer than the broker's minimum stop distance");
      return;
     }
   if(c_maxSl > 0.0 && MathAbs(price - sl) > c_maxSl)
     {
      SkipReason(c.id, "SL distance " + D2(MathAbs(price - sl)) + " > max " + D2(c_maxSl) + " (small-SL filter)");
      return;
     }
   double lots = c_lot;
   double bal = AccountInfoDouble(ACCOUNT_BALANCE);
   double vmin = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   if(c_lotMode == 1)
     {
      double l1 = LossAtLots(isBuy, 1.0, price, sl);
      if(l1 <= 0.0)
        {
         SkipReason(c.id, "cannot calculate risk (OrderCalcProfit failed)");
         return;
        }
      lots = bal * c_risk / 100.0 / l1;
     }
   lots = NormLots(MathMin(lots, InpHardMaxLot));
   double loss = LossAtLots(isBuy, lots, price, sl);
   if(loss <= 0.0)
     {
      SkipReason(c.id, "cannot calculate risk (OrderCalcProfit failed)");
      return;
     }
   double riskPct = (bal > 0.0) ? loss / bal * 100.0 : 100.0;
   if(riskPct > c_maxRisk)
     {
      SkipReason(c.id, "SL risk " + D2(loss * UsdFactor()) + " USD = " + D2(riskPct, 1) + "% of balance at " + D2(lots) + " lot, above the " + D2(c_maxRisk, 1) + "% cap (min lot " + D2(vmin) + ")");
      return;
     }
   double margin = 0.0;
   if(OrderCalcMargin(isBuy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, _Symbol, lots, price, margin))
     {
      if(margin > AccountInfoDouble(ACCOUNT_MARGIN_FREE) * 0.9)
        {
         SkipReason(c.id, "not enough free margin (" + D2(margin * UsdFactor()) + " USD needed)");
         return;
        }
     }
   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(50);
   trade.SetTypeFillingBySymbol(_Symbol);
   bool ok = false;
   g_attempts++;
   if(pending)
     {
      datetime exp = 0;
      ENUM_ORDER_TYPE_TIME tt = ORDER_TIME_GTC;
      long expMode = SymbolInfoInteger(_Symbol, SYMBOL_EXPIRATION_MODE);
      if(c.expiresAt > 0 && (expMode & SYMBOL_EXPIRATION_SPECIFIED) != 0)
        {
         long left = c.expiresAt - (long)TimeGMT();
         if(left > 60)
           {
            exp = (datetime)((long)TimeTradeServer() + left);
            tt = ORDER_TIME_SPECIFIED;
           }
        }
      ok = trade.OrderOpen(_Symbol, otype, lots, 0.0, price, sl, tp, tt, exp, myTag);
     }
   else
     {
      if(isBuy)
         ok = trade.Buy(lots, _Symbol, 0.0, sl, tp, myTag);
      else
         ok = trade.Sell(lots, _Symbol, 0.0, sl, tp, myTag);
     }
   uint rc = trade.ResultRetcode();
   if(ok && (rc == TRADE_RETCODE_DONE || rc == TRADE_RETCODE_PLACED))
     {
      GlobalVariableSet(DoneName(c.id), (double)TimeGMT());
      g_lastReason = "";
      if(pending)
        {
         g_pendExp = c.expiresAt;
         GlobalVariableSet("QMD_PENDEXP", (double)g_pendExp);
        }
      string kind = pending ? EnumToString(otype) : (isBuy ? "BUY market" : "SELL market");
      g_status = "Setup " + c.id + ": order placed (" + kind + ")";
      g_lastQmDecision = "traded: " + kind;
      Notify(c.label + " " + c.side + " " + D2(lots) + " lot " + _Symbol + " " + kind + " @ " + DoubleToString(price, _Digits) + " SL " + DoubleToString(sl, _Digits) + " TP " + DoubleToString(tp, _Digits) + " (risk " + D2(loss * UsdFactor()) + " USD = " + D2(riskPct, 1) + "%, " + g_mapInfo + ")");
      DrawPlan(c.label, price, sl, tp);
     }
   else
     {
      Jr("order failed retcode=" + IntegerToString((int)rc) + " " + trade.ResultRetcodeDescription() + " attempt " + IntegerToString(g_attempts));
      g_status = "Setup " + c.id + ": order failed - " + trade.ResultRetcodeDescription();
      g_lastQmDecision = "order failed: " + trade.ResultRetcodeDescription();
     }
  }

//+------------------------------------------------------------------+
//| sources                                                          |
//+------------------------------------------------------------------+
Cand     g_natCand;
bool     g_natValid = false;
bool     g_siteValid = false;
datetime g_lastRetry = 0;
string   g_qid = "", g_qlabel = "", g_qside = "", g_qot = "", g_qst = "";
double   g_qentry = 0, g_qsl = 0, g_qtp = 0;
int      g_qconf = 0;
long     g_qat = 0;

void CancelStalePending()
  {
   if(!InpCancelOnInvalid)
      return;
   string tag = "";
   ulong t = FindPending(tag);
   if(t == 0 || StringFind(tag, InpComment) != 0)
      return;
   bool keep = false;
   if(g_natValid && StringFind(tag, TagFor(g_natCand.id)) >= 0)
      keep = true;
   if(g_siteValid && StringFind(tag, TagFor(g_cand.id)) >= 0)
      keep = true;
   if(!keep)
      CancelPending("setup no longer valid");
  }

int TfSeconds() { return PeriodSeconds(InpTF); }

void OnNewBar()
  {
   if(!LoadCandles())
     {
      g_status = "Waiting for " + EnumToString(InpTF) + " candle history...";
      return;
     }
   g_lastBar = iTime(_Symbol, InpTF, 0);
   Plan p;
   p.ok = false;
   bool has = QmSelect(p);
   if(!has)
     {
      g_natValid = false;
      g_qid = "";
      g_status = "No QM setup on " + _Symbol + " " + EnumToString(InpTF) + " (waiting)";
      g_lastQmDecision = "no setup";
      g_lastReason = "";
      CancelStalePending();
      return;
     }
   string htf = InpTrendFilter ? HtfTrend() : "off";
   string tid = (p.type == 0) ? "b" : ((p.type == 1) ? "s" : "t");
   string id = "qm-" + tid + "-" + ((p.dir == 1) ? "l" : "s") + "-" + p.anchor;
   g_qid = id; g_qlabel = p.label; g_qside = (p.dir == 1) ? "BUY" : "SELL"; g_qot = p.orderType; g_qst = p.status;
   g_qentry = p.entry; g_qsl = p.sl; g_qtp = p.tp[(c_tp >= 1 && c_tp <= 3) ? c_tp - 1 : 1]; g_qconf = p.conf; g_qat = (long)TimeGMT();
   g_natValid = false;
   string reason = "";
   if(InpTrendFilter && ((htf == "up" && p.dir == -1) || (htf == "down" && p.dir == 1)))
      reason = "against the " + EnumToString(InpTrendTF) + " trend (" + htf + ")";
   if(reason == "" && p.conf < c_minConf)
      reason = "confidence " + IntegerToString(p.conf) + " < " + IntegerToString(c_minConf);
   if(reason != "")
     {
      g_lastQmDecision = "filtered: " + reason;
      g_status = "QM setup " + id + " filtered: " + reason;
      CancelStalePending();
      return;
     }
   Cand c;
   c.id = id;
   c.label = p.label;
   c.side = g_qside;
   c.qmType = (p.type == 0) ? "Buy" : ((p.type == 1) ? "Sell" : "TR");
   c.orderType = p.orderType;
   c.entry = p.entry; c.sl = p.sl; c.tp1 = p.tp[0]; c.tp2 = p.tp[1]; c.tp3 = p.tp[2];
   c.conf = p.conf; c.refPrice = g_close;
   c.createdAt = (long)TimeGMT();
   c.expiresAt = c.createdAt + (long)TfSeconds() * ((p.status == "active") ? 2 : InpExpiryBars);
   c.mapped = true;
   c.src = "native";
   g_natCand = c;
   g_natValid = true;
   g_lastQmDecision = "valid, evaluating";
   if(InpVerbose)
      Jr("QM " + id + " " + p.orderType + " @" + D2(p.entry) + " conf " + IntegerToString(p.conf));
   TryTrade(g_natCand);
   CancelStalePending();
  }

void PollSite()
  {
   string body;
   int code = 0;
   g_lastPollW = TimeLocal();
   if(!HttpGet(InpSignalUrl, body, code))
     {
      g_candStatus = "signal feed unreachable (HTTP/WebRequest " + IntegerToString(code) + ")";
      return;
     }
   string status = JStr(body, "status");
   if(status != "live")
     {
      g_siteValid = false;
      g_candStatus = "website: no live signal";
      CancelStalePending();
      return;
     }
   Cand c;
   c.id = JStr(body, "id");
   c.label = JStr(body, "label");
   c.side = JStr(body, "side");
   c.qmType = JStr(body, "qmType");
   c.orderType = JStr(body, "orderType");
   c.entry = JNum(body, "entry");
   c.sl = JNum(body, "sl");
   c.tp1 = JNum(body, "tp1");
   c.tp2 = JNum(body, "tp2");
   c.tp3 = JNum(body, "tp3");
   c.conf = JNum(body, "confidence");
   c.refPrice = JNum(body, "refPrice");
   c.createdAt = (long)JNum(body, "createdAt");
   c.expiresAt = (long)JNum(body, "expiresAt");
   c.mapped = false;
   c.src = "site";
   g_cand = c;
   if(c.expiresAt > 0 && (long)TimeGMT() > c.expiresAt)
     {
      g_siteValid = false;
      g_candStatus = "website signal " + c.id + " expired";
      CancelStalePending();
      return;
     }
   g_siteValid = true;
   g_candStatus = "website signal " + c.id;
   TryTrade(g_cand);
   CancelStalePending();
  }

void RetryCands()
  {
   long now = (long)TimeGMT();
   if(g_natValid && g_natCand.expiresAt > now)
      TryTrade(g_natCand);
   else
      if(g_natValid)
         g_natValid = false;
   if(g_siteValid && g_cand.expiresAt > now)
      TryTrade(g_cand);
   else
      if(g_siteValid)
         g_siteValid = false;
  }

void ManagePending()
  {
   if(g_pendExp > 0 && (long)TimeGMT() > g_pendExp)
     {
      string tag = "";
      ulong t = FindPending(tag);
      if(t != 0 && StringFind(tag, InpComment) == 0)
         CancelPending("setup expired");
      g_pendExp = 0;
     }
  }

//+------------------------------------------------------------------+
//| ntfy transport                                                   |
//+------------------------------------------------------------------+
bool TopicOk(const string t)
  {
   int n = StringLen(t);
   if(n < 8 || n > 100)
      return false;
   for(int i = 0; i < n; i++)
     {
      ushort c = StringGetCharacter(t, i);
      bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_';
      if(!ok)
         return false;
     }
   return true;
  }

int MsgCountToday()
  {
   long day = (long)TimeGMT() / 86400;
   if((long)GlobalVariableGet("QMD_MSGDAY") != day)
     {
      GlobalVariableSet("QMD_MSGDAY", (double)day);
      GlobalVariableSet("QMD_MSGCNT", 0);
     }
   return (int)GlobalVariableGet("QMD_MSGCNT");
  }

bool NtfyPost(const string topic, const string body)
  {
   if(TimeLocal() < g_backoffUntil)
      return false;
   int cnt = MsgCountToday();
   if(cnt >= InpMaxMsgPerDay)
      return false;
   string resp;
   int code = HttpCall("POST", InpNtfyServer + "/" + topic, "Content-Type: text/plain; charset=utf-8\r\nCache-Control: no-cache\r\n", body, resp);
   if(code == 200)
     {
      g_ntfyErr = false;
      GlobalVariableSet("QMD_MSGCNT", cnt + 1);
      return true;
     }
   if(code == 429)
     {
      g_backoffUntil = TimeLocal() + 900;
      Jr("ntfy rate limit (429): pausing heartbeats for 15 min");
      return false;
     }
   g_ntfyErr = true;
   if(code == -4060)
      Jr("WebRequest blocked: add " + InpNtfyServer + " under Tools > Options > Expert Advisors > Allow WebRequest");
   else
      Jr("ntfy post failed: " + IntegerToString(code));
   return false;
  }

//+------------------------------------------------------------------+
//| health + heartbeat                                               |
//+------------------------------------------------------------------+
string BuildBlocks()
  {
   string b = "";
   string why = "";
   if(!TradingAllowed(why))
      b += "\"" + JEsc(why) + "\",";
   if(!g_symbolOk)
      b += "\"Chart symbol " + JEsc(_Symbol) + " is not gold - attach the EA to XAUUSD\",";
   if(c_state == 1)
      b += "\"Paused from the website\",";
   if(c_state == 2)
      b += "\"Stopped for today\",";
   if(!InHours())
      b += "\"Outside the trading hours window\",";
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double spr = (bid > 0.0) ? (ask - bid) / _Point : 0.0;
   if(spr > c_maxSpread)
      b += "\"Spread " + D2(spr, 0) + " pts is above the max " + D2(c_maxSpread, 0) + "\",";
   if(InpDailyLossUsd > 0.0 && TodayPnlAcc() * UsdFactor() <= -InpDailyLossUsd)
      b += "\"Daily loss limit reached\",";
   if(StringFind(g_lastReason, "risk") >= 0 || StringFind(g_lastReason, "cap") >= 0)
      b += "\"Last setup skipped: " + JEsc(g_lastReason) + "\",";
   if(!TerminalInfoInteger(TERMINAL_CONNECTED))
      b += "\"Terminal is not connected to the broker\",";
   if(g_ntfyErr)
      b += "\"ntfy.sh is not reachable - allow https://ntfy.sh in WebRequest\",";
   if(StringLen(b) > 0)
      b = StringSubstr(b, 0, StringLen(b) - 1);
   return b;
  }

string BuildHb(const string reason, const int nJournal)
  {
   string ls = IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN));
   string masked = "***" + StringSubstr(ls, MathMax(0, StringLen(ls) - 3));
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double spr = (bid > 0.0) ? (ask - bid) / _Point : 0.0;
   bool fast = (TimeLocal() < g_watchUntil);
   int nextSec = fast ? InpFastHbSec : InpIdleHbMin * 60;
   string s = "{\"app\":\"qmdesk\",\"v\":1,\"ver\":\"1.00\",\"t\":" + IntegerToString((long)TimeGMT());
   s += ",\"why\":\"" + JEsc(reason) + "\",\"next\":" + IntegerToString(nextSec);
   s += ",\"acct\":\"" + masked + "\",\"srv\":\"" + JEsc(AccountInfoString(ACCOUNT_SERVER)) + "\"";
   s += ",\"cur\":\"" + JEsc(AccountInfoString(ACCOUNT_CURRENCY)) + "\",\"cent\":" + (IsCent() ? "true" : "false");
   s += ",\"demo\":" + ((AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO) ? "true" : "false");
   s += ",\"bal\":" + D2(AccountInfoDouble(ACCOUNT_BALANCE)) + ",\"eq\":" + D2(AccountInfoDouble(ACCOUNT_EQUITY));
   s += ",\"dpnl\":" + D2(TodayPnlAcc());
   s += ",\"sym\":\"" + JEsc(_Symbol) + "\",\"tf\":\"" + JEsc(StringSubstr(EnumToString(InpTF), 7)) + "\"";
   s += ",\"src\":\"" + ((InpSource == SRC_NATIVE) ? "native" : ((InpSource == SRC_WEBSITE) ? "website" : "both")) + "\"";
   s += ",\"state\":\"" + StateName() + "\"";
   s += ",\"mode\":\"" + ((c_lotMode == 1) ? "risk" : "fixed") + "\",\"lot\":" + D2(c_lot) + ",\"risk\":" + D2(c_risk);
   s += ",\"maxrisk\":" + D2(c_maxRisk) + ",\"maxspr\":" + D2(c_maxSpread, 0) + ",\"maxsl\":" + D2(c_maxSl);
   s += ",\"acc\":\"" + ((c_acc == 1) ? "standard" : ((c_acc == 2) ? "cent" : "auto")) + "\",\"tp\":" + IntegerToString(c_tp);
   s += ",\"minconf\":" + IntegerToString(c_minConf) + ",\"hardlot\":" + D2(InpHardMaxLot);
   s += ",\"spr\":" + D2(spr, 0) + ",\"bid\":" + DoubleToString(bid, _Digits);
   s += ",\"algo\":" + ((TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) && MQLInfoInteger(MQL_TRADE_ALLOWED)) ? "1" : "0");
   s += ",\"conn\":" + (TerminalInfoInteger(TERMINAL_CONNECTED) ? "1" : "0");
   s += ",\"status\":\"" + JEsc(g_status) + "\"";
   s += ",\"pos\":[";
   int k = 0;
   for(int i = 0; i < PositionsTotal() && k < 4; i++)
     {
      ulong t = PositionGetTicket(i);
      if(t == 0 || PositionGetInteger(POSITION_MAGIC) != InpMagic)
         continue;
      if(k > 0)
         s += ",";
      bool buy = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY);
      s += "{\"id\":" + IntegerToString((long)t) + ",\"s\":\"" + (buy ? "BUY" : "SELL") + "\",\"v\":" + D2(PositionGetDouble(POSITION_VOLUME));
      s += ",\"o\":" + DoubleToString(PositionGetDouble(POSITION_PRICE_OPEN), _Digits) + ",\"sl\":" + DoubleToString(PositionGetDouble(POSITION_SL), _Digits);
      s += ",\"tp\":" + DoubleToString(PositionGetDouble(POSITION_TP), _Digits) + ",\"p\":" + D2(PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP)) + "}";
      k++;
     }
   s += "],\"ord\":[";
   k = 0;
   for(int i = 0; i < OrdersTotal() && k < 4; i++)
     {
      ulong t = OrderGetTicket(i);
      if(t == 0 || OrderGetInteger(ORDER_MAGIC) != InpMagic)
         continue;
      if(k > 0)
         s += ",";
      string ty = EnumToString((ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE));
      StringReplace(ty, "ORDER_TYPE_", "");
      StringReplace(ty, "_", " ");
      s += "{\"id\":" + IntegerToString((long)t) + ",\"s\":\"" + ty + "\",\"v\":" + D2(OrderGetDouble(ORDER_VOLUME_CURRENT));
      s += ",\"o\":" + DoubleToString(OrderGetDouble(ORDER_PRICE_OPEN), _Digits) + ",\"sl\":" + DoubleToString(OrderGetDouble(ORDER_SL), _Digits);
      s += ",\"tp\":" + DoubleToString(OrderGetDouble(ORDER_TP), _Digits) + "}";
      k++;
     }
   s += "],\"qm\":";
   if(g_qid == "")
      s += "null";
   else
     {
      s += "{\"id\":\"" + JEsc(g_qid) + "\",\"label\":\"" + JEsc(g_qlabel) + "\",\"side\":\"" + g_qside + "\",\"ot\":\"" + JEsc(g_qot) + "\",\"st\":\"" + JEsc(g_qst) + "\"";
      s += ",\"entry\":" + DoubleToString(g_qentry, _Digits) + ",\"sl\":" + DoubleToString(g_qsl, _Digits) + ",\"tp\":" + DoubleToString(g_qtp, _Digits);
      s += ",\"conf\":" + IntegerToString(g_qconf) + ",\"at\":" + IntegerToString(g_qat) + ",\"dec\":\"" + JEsc(g_lastQmDecision) + "\"}";
     }
   s += ",\"site\":\"" + JEsc(g_candStatus) + "\"";
   s += ",\"blocks\":[" + BuildBlocks() + "]";
   s += ",\"ack\":\"" + JEsc(g_ack) + "\",\"jr\":[";
   int from = MathMax(0, g_jn - nJournal);
   for(int i = from; i < g_jn; i++)
     {
      if(i > from)
         s += ",";
      s += "\"" + JEsc(g_journal[i]) + "\"";
     }
   s += "]}";
   return s;
  }

void SendHb(const string reason)
  {
   if(!TopicOk(InpHbTopic))
      return;
   int cnt = MsgCountToday();
   bool fast = (TimeLocal() < g_watchUntil);
   // keep a reserve of messages for real events
   if(reason == "timer" && cnt >= InpMaxMsgPerDay - 40)
     {
      g_nextHb = TimeLocal() + 900;
      return;
     }
   string body = "";
   for(int nj = 8; nj >= 0; nj -= 2)
     {
      body = BuildHb(reason, nj);
      if(StringLen(body) < 3800)
         break;
     }
   bool ok = NtfyPost(InpHbTopic, body);
   g_lastHbSent = TimeLocal();
   int iv = fast ? InpFastHbSec : InpIdleHbMin * 60;
   if(cnt >= InpMaxMsgPerDay - 40 && !fast)
      iv = MathMax(iv, 1800);
   g_nextHb = TimeLocal() + (ok ? iv : MathMax(iv, 60));
   if(ok)
      g_eventHb = false;
  }

//+------------------------------------------------------------------+
//| signed commands                                                  |
//+------------------------------------------------------------------+
string ArgGet(const string args, const string key)
  {
   string parts[];
   int n = StringSplit(args, ';', parts);
   for(int i = 0; i < n; i++)
     {
      int e = StringFind(parts[i], "=");
      if(e <= 0)
         continue;
      if(StringSubstr(parts[i], 0, e) == key)
         return StringSubstr(parts[i], e + 1);
     }
   return "";
  }

double Clamp(const double v, const double lo, const double hi) { return MathMax(lo, MathMin(hi, v)); }

string ApplySet(const string a)
  {
   string out = "";
   string v;
   v = ArgGet(a, "mode");
   if(v == "fixed" || v == "risk")
     { c_lotMode = (v == "risk") ? 1 : 0; out += " mode=" + v; }
   v = ArgGet(a, "lot");
   if(v != "")
     {
      double vmin = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
      c_lot = Clamp(StringToDouble(v), vmin, InpHardMaxLot);
      out += " lot=" + D2(c_lot);
     }
   v = ArgGet(a, "risk");
   if(v != "") { c_risk = Clamp(StringToDouble(v), 0.1, 10.0); out += " risk=" + D2(c_risk); }
   v = ArgGet(a, "maxrisk");
   if(v != "") { c_maxRisk = Clamp(StringToDouble(v), 0.5, 50.0); out += " maxrisk=" + D2(c_maxRisk); }
   v = ArgGet(a, "maxspread");
   if(v != "") { c_maxSpread = Clamp(StringToDouble(v), 5.0, 500.0); out += " maxspread=" + D2(c_maxSpread, 0); }
   v = ArgGet(a, "maxsl");
   if(v != "") { c_maxSl = Clamp(StringToDouble(v), 0.0, 200.0); out += " maxsl=" + D2(c_maxSl); }
   v = ArgGet(a, "acc");
   if(v == "auto" || v == "standard" || v == "cent")
     { c_acc = (v == "standard") ? 1 : ((v == "cent") ? 2 : 0); out += " acc=" + v; }
   v = ArgGet(a, "tp");
   if(v != "") { c_tp = (int)Clamp(StringToDouble(v), 1, 3); out += " tp=" + IntegerToString(c_tp); }
   v = ArgGet(a, "minconf");
   if(v != "") { c_minConf = (int)Clamp(StringToDouble(v), 40, 95); out += " minconf=" + IntegerToString(c_minConf); }
   if(c_lot > InpHardMaxLot)
      c_lot = InpHardMaxLot;
   return out;
  }

bool NonceSeen(const string n)
  {
   for(int i = 0; i < 32; i++)
      if(g_nonces[i] == n)
         return true;
   return false;
  }

void Reject(const string why)
  {
   if(why != g_lastReject)
     {
      g_lastReject = why;
      Jr("command rejected: " + why);
     }
  }

void HandleCmd(const string msg)
  {
   if(StringLen(InpPin) < 4)
     {
      Reject("no PIN set in the EA inputs");
      return;
     }
   string c = JStr(msg, "c");
   string a = JStr(msg, "a");
   long t = (long)JNum(msg, "t");
   string n = JStr(msg, "n");
   string sig = JStr(msg, "s");
   if(c == "" || n == "" || sig == "" || t <= 0)
     {
      Reject("malformed");
      return;
     }
   string expect = HmacSha256Hex(InpPin, c + "|" + a + "|" + IntegerToString(t) + "|" + n);
   StringToLower(sig);
   if(sig != expect)
     {
      Reject("bad signature (PIN mismatch?)");
      return;
     }
   long now = (long)TimeGMT();
   if(now - t > InpCmdMaxAgeSec || t - now > 60)
     {
      Reject("stale or from the future (" + IntegerToString(now - t) + " s) - check the PC clock");
      return;
     }
   if(t <= g_lastCmdTs || NonceSeen(n))
      return;
   g_lastCmdTs = t;
   GlobalVariableSet("QMD_LASTCMDTS", (double)t);
   g_nonces[g_nonceN % 32] = n;
   g_nonceN++;
   g_ack = n;
   g_lastReject = "";
   if(c == "start")
     {
      c_state = 0;
      Jr("website: START");
     }
   else
      if(c == "pause")
        {
         c_state = 1;
         CancelPending("paused from the website");
         Jr("website: PAUSE");
        }
      else
         if(c == "stoptoday")
           {
            c_state = 2;
            c_stopDay = ServerDay();
            CancelPending("stopped for today from the website");
            Jr("website: STOP TODAY");
           }
         else
            if(c == "set")
              {
               string r = ApplySet(a);
               Jr("website: settings" + r);
              }
            else
               if(c == "watch")
                  g_watchUntil = TimeLocal() + 600;
               else
                  if(c == "ping")
                     Jr("website: ping");
                  else
                     Jr("website: unknown command " + c);
   CfgSave();
   g_eventHb = true;
   g_nextHb = 0;
  }

void PollCmd()
  {
   g_lastCmdPoll = TimeLocal();
   if(!TopicOk(InpCmdTopic) || StringLen(InpPin) < 4)
      return;
   long since = (g_lastCmdTime > 0) ? g_lastCmdTime : ((long)TimeGMT() - InpCmdMaxAgeSec);
   string resp;
   int code = HttpCall("GET", InpNtfyServer + "/" + InpCmdTopic + "/json?poll=1&since=" + IntegerToString(since), "Cache-Control: no-cache\r\n", "", resp);
   if(code != 200)
     {
      if(code == -4060)
         g_ntfyErr = true;
      return;
     }
   g_ntfyErr = false;
   string lines[];
   int n = StringSplit(resp, '\n', lines);
   for(int i = 0; i < n; i++)
     {
      if(StringLen(lines[i]) < 10)
         continue;
      if(JStr(lines[i], "event") != "message")
         continue;
      long tm = (long)JNum(lines[i], "time");
      if(tm > g_lastCmdTime)
         g_lastCmdTime = tm;
      HandleCmd(JStr(lines[i], "message"));
     }
  }

//+------------------------------------------------------------------+
//| on-chart status                                                  |
//+------------------------------------------------------------------+
void ShowComment()
  {
   string s = "QM Desk Bot v1.00   [" + StateName() + "]\n";
   s += "Source: " + ((InpSource == SRC_NATIVE) ? "Native QM on this chart" : ((InpSource == SRC_WEBSITE) ? "Website signal" : "Native + website")) + "   TF " + StringSubstr(EnumToString(InpTF), 7) + "\n";
   s += "Lot: " + ((c_lotMode == 1) ? ("risk " + D2(c_risk) + "%") : (D2(c_lot) + " fixed")) + "   max risk " + D2(c_maxRisk, 1) + "%   max spread " + D2(c_maxSpread, 0) + "\n";
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   s += "Spread now: " + D2((ask - bid) / _Point, 0) + " pts   Account: " + (IsCent() ? "cent" : "standard") + "\n";
   s += "Status: " + g_status + "\n";
   if(g_candStatus != "")
      s += "Feed: " + g_candStatus + "\n";
   s += "Heartbeat: " + (TopicOk(InpHbTopic) ? ("on, " + IntegerToString(MsgCountToday()) + " msgs today") : "OFF (no topic)") + "   Commands: " + ((TopicOk(InpCmdTopic) && StringLen(InpPin) >= 4) ? "on" : "OFF") + "\n";
   s += "--- journal ---\n";
   for(int i = MathMax(0, g_jn - 5); i < g_jn; i++)
      s += g_journal[i] + "\n";
   Comment(s);
  }

//+------------------------------------------------------------------+
//| events                                                           |
//+------------------------------------------------------------------+
int OnInit()
  {
   g_symbolOk = (InpAnyBrokerSymbol || LooksLikeGold());
   g_dp = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   if(InpBars < 300 || InpBars > 3000)
     {
      Print("QMDesk: InpBars must be 300-3000");
      return INIT_PARAMETERS_INCORRECT;
     }
   if(InpTpTarget < 1 || InpTpTarget > 3)
     {
      Print("QMDesk: InpTpTarget must be 1, 2 or 3");
      return INIT_PARAMETERS_INCORRECT;
     }
   CfgLoad();
   if(GlobalVariableCheck("QMD_LASTCMDTS"))
      g_lastCmdTs = (long)GlobalVariableGet("QMD_LASTCMDTS");
   if(GlobalVariableCheck("QMD_PENDEXP"))
      g_pendExp = (long)GlobalVariableGet("QMD_PENDEXP");
   for(int i = 0; i < 32; i++)
      g_nonces[i] = "";
   trade.SetExpertMagicNumber(InpMagic);
   Jr("started " + _Symbol + " " + StringSubstr(EnumToString(InpTF), 7) + ", source " + IntegerToString((int)InpSource) + ", lot " + D2(c_lot) + ", state " + StateName());
   if(!g_symbolOk)
      Jr("WARNING: " + _Symbol + " does not look like gold");
   if(StringLen(InpHbTopic) > 0 && !TopicOk(InpHbTopic))
      Jr("WARNING: heartbeat topic invalid (8-100 chars: letters, digits, - _)");
   if(StringLen(InpCmdTopic) > 0 && !TopicOk(InpCmdTopic))
      Jr("WARNING: command topic invalid");
   if(StringLen(InpCmdTopic) > 0 && StringLen(InpPin) < 4)
      Jr("WARNING: set a PIN (4+ chars) to accept website commands");
   g_lastBar = 0;
   EventSetTimer(1);
   g_nextHb = TimeLocal() + 3;
   g_eventHb = true;
   ShowComment();
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   CfgSave();
   if(TopicOk(InpHbTopic) && reason != REASON_CHARTCHANGE)
     {
      Jr("EA stopped (reason " + IntegerToString(reason) + ")");
      g_status = "EA stopped";
      SendHb("stop");
     }
   Comment("");
   if(reason == REASON_REMOVE || reason == REASON_PROGRAM)
      ClearDrawing();
  }

void OnTick() { }

void OnTimer()
  {
   datetime now = TimeLocal();
   if(c_state == 2 && c_stopDay != ServerDay())
     {
      c_state = 0;
      CfgSave();
      Jr("new server day: bot is running again");
      g_eventHb = true;
     }
   ManagePending();
   if(InpSource != SRC_WEBSITE)
     {
      datetime bt = iTime(_Symbol, InpTF, 0);
      if(bt > 0 && bt != g_lastBar)
         OnNewBar();
     }
   if(now - g_lastRetry >= 10)
     {
      g_lastRetry = now;
      RetryCands();
     }
   if(InpSource != SRC_NATIVE && (g_lastPollW == 0 || now - g_lastPollW >= MathMax(10, InpPollSeconds)))
      PollSite();
   if(g_lastCmdPoll == 0 || now - g_lastCmdPoll >= MathMax(5, InpCmdPollSec))
      PollCmd();
   if(g_eventHb && now - g_lastHbSent >= 8)
      SendHb("event");
   else
      if(now >= g_nextHb)
         SendHb("timer");
   static datetime lastShow = 0;
   if(now - lastShow >= 2)
     {
      lastShow = now;
      ShowComment();
     }
  }

void OnTradeTransaction(const MqlTradeTransaction &trans, const MqlTradeRequest &request, const MqlTradeResult &result)
  {
   if(trans.type != TRADE_TRANSACTION_DEAL_ADD)
      return;
   if(!HistoryDealSelect(trans.deal))
      return;
   if(HistoryDealGetInteger(trans.deal, DEAL_MAGIC) != InpMagic)
      return;
   long e = HistoryDealGetInteger(trans.deal, DEAL_ENTRY);
   double p = HistoryDealGetDouble(trans.deal, DEAL_PROFIT) + HistoryDealGetDouble(trans.deal, DEAL_SWAP) + HistoryDealGetDouble(trans.deal, DEAL_COMMISSION);
   if(e == DEAL_ENTRY_IN)
      Notify("Position opened #" + IntegerToString((long)trans.deal) + " @ " + DoubleToString(HistoryDealGetDouble(trans.deal, DEAL_PRICE), _Digits));
   else
      if(e == DEAL_ENTRY_OUT || e == DEAL_ENTRY_INOUT)
        {
         Notify("Position closed, result " + D2(p) + " " + AccountInfoString(ACCOUNT_CURRENCY));
         ClearDrawing();
        }
  }
