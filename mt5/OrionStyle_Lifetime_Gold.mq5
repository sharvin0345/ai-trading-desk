//+------------------------------------------------------------------+
//|                                     OrionStyle_Lifetime_Gold.mq5 |
//|  Personal gold basket EA for Sharvin Kumar.                      |
//|  Built from the PUBLIC description of the "Lifetime" feature set |
//|  of a commercial gold scalper page (orionscalper.com). It is an  |
//|  independent re-implementation, NOT the Orion product, and is    |
//|  not affiliated with it. No licence key, no server calls.        |
//+------------------------------------------------------------------+
#property copyright   "Sharvin Kumar - personal use"
#property version     "1.00"
#property description "Gold (XAUUSD/GOLD) basket scalper, hedging accounts. SL+TP on every trade; one SL closes the whole basket."
#property description "Risk modes Safe/Balanced/Aggressive/Fast/Beast/Custom, daily loss, max drawdown, profit stop, UTC sessions, news pause, panel."
#property description "1 pip = PipSize price units (default 0.10 = 10 points on a 2-digit quote). Trading is risky."

//--- enums
enum OS_TRADEMODE { OS_AUTO=0,      // Auto (buy above today's D1 open, sell below)
                    OS_BUYONLY=1,   // Buy only
                    OS_SELLONLY=2   // Sell only
                  };
enum OS_RISK      { OS_SAFE=0,      // Safe
                    OS_BALANCED=1,  // Balanced (default)
                    OS_AGGRESSIVE=2,// Aggressive
                    OS_FAST=3,      // Fast Scalping
                    OS_BEAST=4,     // Beast (inputs only)
                    OS_CUSTOM=5     // Custom (inputs only)
                  };
enum OS_PROFITMODE{ OS_PM_MONEY=0,  // Money
                    OS_PM_PERCENT=1 // Percent of balance
                  };
enum OS_DDTYPE    { OS_DD_PERCENT=0,// Percent
                    OS_DD_MONEY=1   // Money
                  };
enum OS_DDMODE    { OS_DDM_CLOSESTOP=0, // Close every EA trade and stop
                    OS_DDM_STOPNEW=1 // Stop new trades only (keep managing)
                  };

//--- 01 Trading
input group "01 Trading"
input OS_TRADEMODE TradingMode           = OS_AUTO;     // Trade direction
input OS_RISK      RiskMode              = OS_BALANCED; // Risk mode
//--- 02 Lot size
input group "02 Lot size"
input double SafeModeLot                 = 0.01;  // Lot in Safe mode (when RiskModeControlsLot on)
input double BalancedModeLot             = 0.01;  // Lot in Balanced mode (when RiskModeControlsLot on)
input double FixedLot                    = 0.01;  // Lot for every mode when RiskModeControlsLot off; Custom/Fast always
input bool   RiskModeControlsLot         = false; // On: each mode uses its own lot
input double AggressiveModeLot           = 0.02;  // Lot in Aggressive mode (when RiskModeControlsLot on)
input double BeastModeLot                = 0.03;  // Lot in Beast mode (when RiskModeControlsLot on)
//--- 03 Protection
input group "03 Protection"
input OS_PROFITMODE DailyProfitMode      = OS_PM_MONEY; // Daily profit stop: money or percent
input double DailyProfitTargetMoney      = 700.0; // Daily profit stop, account money (0 = off)
input double DailyProfitTargetPercent    = 5.0;   // Daily profit stop, % of day-start balance (0 = off)
input bool   RiskModeControlsDailyTarget = false; // On: risk mode sets the profit stop (not Custom/Fast)
input double DailyLossLimitMoney         = 300.0; // Daily loss limit (Custom/Fast). Other modes: can only lower theirs
input OS_DDTYPE DrawdownLimitType        = OS_DD_PERCENT; // Max drawdown as percent or money
input double MaxDrawdownPercent          = 30.0;  // Max drawdown % (1-50). Preset modes: can only lower theirs
input double MaxDrawdownMoney            = 1000.0;// Max drawdown in money (when type = Money)
input OS_DDMODE DrawdownMode             = OS_DDM_CLOSESTOP; // What happens at max drawdown
//--- 04 Lifetime choices
input group "04 Lifetime choices"
input int    TradeGapPips                = 0;     // Gap between trades, pips (0 = Auto/mode, 1-500)
input int    LifetimeMaxTrades           = 0;     // Max open trades (0 = mode, 1-100)
input bool   LossWait                    = true;  // Wait 30 min after a stop loss
input double MaxSpreadPips               = 5.0;   // Widest spread to open a trade, pips (1.0-5.0)
//--- 05 News and sessions
input group "05 News and sessions (hours in UTC)"
input bool   UseNewsFilter               = false; // Pause new baskets near high-impact USD news (MT5 calendar)
input int    NewsStopBeforeMinutes       = 30;    // Pause starts N minutes before
input int    NewsStopAfterMinutes        = 30;    // Pause ends N minutes after
input bool   UseAsianSession             = true;  // New baskets 00:00-07:00 UTC
input bool   UseLondonSession            = true;  // New baskets 07:00-12:00 UTC
input bool   UseNYSession                = true;  // NY session (needs ExtendedHours for 12-22 UTC)
input bool   ExtendedHours               = false; // Also open new baskets 12:00-22:00 UTC (higher risk)
input int    FridayLastEntryHour         = 19;    // Friday: no new basket from this UTC hour (-1 = off)
//--- 06 Custom mode
input group "06 Custom mode"
input double TakeProfitPips              = 50;    // TP pips (0 = none)
input double StopLossPips                = 100;   // SL pips (least 30)
input double BaseTradeDistancePips       = 50;    // Gap to next trade, pips
input int    MaxTrades                   = 2;     // Max open trades
input int    MaxBuyTrades                = 2;     // Max buy trades
input int    MaxSellTrades               = 2;     // Max sell trades
input double BasketProfitTargetMoney     = 25.0;  // Close basket at this profit (0 = off)
input double BasketBreakEvenProfitMoney  = 1.00;  // Early close at this small profit (0 = off)
input int    BasketBreakEvenMinTrades    = 3;     // Early close needs at least N trades
input double BasketTrailingStartMoney    = 15.0;  // Basket trail starts at this profit (0 = off)
input double BasketTrailingStepMoney     = 5.0;   // Trail closes basket if profit falls by this much
//--- 07 Fast Scalping
input group "07 Fast Scalping"
input string FastScalpingNote                       = "Fast Scalping is for experienced traders. Use small risk."; // Note
input double FastScalpingTakeProfitPips             = 20;   // TP pips (0 = none)
input double FastScalpingStopLossPips               = 70;   // SL pips (least 30)
input double FastScalpingOpenDistancePips           = 25;   // Gap between trades, pips
input int    FastScalpingMaxTrades                  = 3;    // Max open trades
input double FastScalpingBasketProfitTargetMoney    = 10.0; // Close basket at this profit
input double FastScalpingBasketBreakEvenProfitMoney = 0.50; // Early close at this small profit
input int    FastScalpingBasketBreakEvenMinTrades   = 2;    // Early close needs at least N trades
input double FastScalpingBasketTrailingStartMoney   = 5.0;  // Trail starts at this profit
input double FastScalpingBasketTrailingStepMoney    = 2.0;  // Trail closes if profit falls by this
//--- 08 Panel
input group "08 Panel"
input bool   ShowDashboard               = true;  // Show the panel on the chart
//--- 09 Support
input group "09 Support"
input bool   ResetProtectionStop         = false; // Clear saved stops once (then set back to false)
//--- 10 Added for Sharvin (not on the Orion page)
input group "10 Broker, time and small-account guard (added)"
input double PipSize                     = 0.10;  // Price units per pip (0.10 = gold convention: $0.10 move)
input int    ServerUtcOffsetHours        = 99;    // Server UTC offset, hours (99 = auto live; tester uses next input)
input int    TesterUtcOffsetHours        = 2;     // Server UTC offset used in Strategy Tester (most brokers +2/+3)
input bool   UseBalanceCaps              = true;  // Also cap daily loss at a % of day-start balance (small accounts)
input double DailyLossCapPercent         = 15.0;  // Daily loss cap, % of day-start balance
input long   MagicNumber                 = 62026; // Magic number (EA manages only its own trades)
input int    MaxSlippagePoints           = 50;    // Max slippage, points

#define EA_VER  "1.00"
#define PFX     "OSLGP_"
#define CMT     "OSLG"

struct ModeParams
  {
   string name;
   int    maxTrades, maxBuy, maxSell, beMin;
   double dailyLoss, ddPct, lot, tp, sl, gap, basketTarget, beMoney, trailStart, trailStep, profitPct;
   bool   preset;
  };

//--- state
bool     g_symOk=false, g_hedge=false, g_tester=false;
double   g_pip=0.10, g_maxSpread=5.0, g_ddPctIn=30.0;
string   g_gv="";
double   g_peak=0;            // balance high-water mark for drawdown
bool     g_ddStop=false, g_lossStop=false, g_profitStop=false, g_paused=false;
datetime g_lastSL=0, g_day=0, g_nextTry=0;
double   g_dayBal=0;
bool     g_slHit=false, g_histDirty=true;
string   g_closePending="";
// positions
int      g_n=0, g_buys=0, g_sells=0, g_dir=0;
double   g_profit=0, g_lots=0, g_lastPrice=0;
// basket trail
bool     g_trailOn=false; double g_trailPeak=0;
// history
double   g_closedToday=0, g_closedWeek=0, g_closedMonth=0;
string   g_hist[5]; int g_histN=0;
// checks
string   g_chkName[14]; bool g_chkOk[14]; string g_chkInfo[14]; int g_chkN=0;
string   g_status="Starting";
string   g_newsEvent=""; datetime g_newsCheck=0; bool g_newsBlock=false;
int      g_tab=0; uint g_lastPanel=0;
int      g_utcOff=0; datetime g_utcCheck=0;

//+------------------------------------------------------------------+
//| helpers                                                          |
//+------------------------------------------------------------------+
double GVGet(string k,double def){ string n=g_gv+k; return GlobalVariableCheck(n)?GlobalVariableGet(n):def; }
void   GVSet(string k,double v){ GlobalVariableSet(g_gv+k,v); }

int UtcOffset()
  {
   if(ServerUtcOffsetHours!=99) return ServerUtcOffsetHours;
   if(g_tester) return TesterUtcOffsetHours;
   if(TimeLocal()-g_utcCheck>600 || g_utcCheck==0)
     {
      g_utcCheck=TimeLocal();
      g_utcOff=(int)MathRound((double)(TimeTradeServer()-TimeGMT())/3600.0);
     }
   return g_utcOff;
  }
datetime UtcNow(){ return TimeCurrent()-UtcOffset()*3600; }

double Clamp(double v,double lo,double hi){ return MathMax(lo,MathMin(hi,v)); }

double NormLot(double lot)
  {
   double mn=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_MIN), mx=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_MAX), st=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_STEP);
   if(st<=0) st=0.01;
   lot=MathFloor(lot/st+1e-9)*st;
   if(lot<mn) lot=mn;
   if(lot>mx) lot=mx;
   return NormalizeDouble(lot,2);
  }

ModeParams Mode()
  {
   ModeParams m;
   // Trade shape for the four published preset modes + Beast is NOT published.
   // Assumption: they use the documented Custom defaults (TP 50, SL 100, gap 50 pips, basket 25, BE 1.00 after 3, trail 15/5).
   m.tp=50; m.sl=100; m.gap=50; m.basketTarget=25; m.beMoney=1.0; m.beMin=3; m.trailStart=15; m.trailStep=5;
   m.maxBuy=100; m.maxSell=100; m.preset=true; m.lot=FixedLot; m.profitPct=5;
   switch(RiskMode)
     {
      case OS_SAFE:       m.name="Safe";       m.maxTrades=2; m.dailyLoss=150; m.ddPct=15; m.profitPct=3;  if(RiskModeControlsLot) m.lot=SafeModeLot; break;
      case OS_BALANCED:   m.name="Balanced";   m.maxTrades=2; m.dailyLoss=300; m.ddPct=30; m.profitPct=5;  if(RiskModeControlsLot) m.lot=BalancedModeLot; break;
      case OS_AGGRESSIVE: m.name="Aggressive"; m.maxTrades=3; m.dailyLoss=500; m.ddPct=40; m.profitPct=8;  if(RiskModeControlsLot) m.lot=AggressiveModeLot; break;
      case OS_BEAST:      m.name="Beast";      m.maxTrades=3; m.dailyLoss=500; m.ddPct=40; m.profitPct=10; if(RiskModeControlsLot) m.lot=BeastModeLot; break; // not published: Aggressive-like
      case OS_FAST:
         m.name="Fast Scalping"; m.preset=false; m.lot=FixedLot;
         m.tp=FastScalpingTakeProfitPips; m.sl=FastScalpingStopLossPips; m.gap=FastScalpingOpenDistancePips;
         m.maxTrades=FastScalpingMaxTrades; m.basketTarget=FastScalpingBasketProfitTargetMoney;
         m.beMoney=FastScalpingBasketBreakEvenProfitMoney; m.beMin=FastScalpingBasketBreakEvenMinTrades;
         m.trailStart=FastScalpingBasketTrailingStartMoney; m.trailStep=FastScalpingBasketTrailingStepMoney;
         m.dailyLoss=DailyLossLimitMoney; m.ddPct=g_ddPctIn; break;
      default: // Custom
         m.name="Custom"; m.preset=false; m.lot=FixedLot;
         m.tp=TakeProfitPips; m.sl=StopLossPips; m.gap=BaseTradeDistancePips; m.maxTrades=MaxTrades;
         m.maxBuy=MaxBuyTrades; m.maxSell=MaxSellTrades; m.basketTarget=BasketProfitTargetMoney;
         m.beMoney=BasketBreakEvenProfitMoney; m.beMin=BasketBreakEvenMinTrades;
         m.trailStart=BasketTrailingStartMoney; m.trailStep=BasketTrailingStepMoney;
         m.dailyLoss=DailyLossLimitMoney; m.ddPct=g_ddPctIn; break;
     }
   if(m.preset)
     {
      m.dailyLoss=MathMin(m.dailyLoss,DailyLossLimitMoney); // can lower, not raise
      m.ddPct=MathMin(m.ddPct,g_ddPctIn);
     }
   if(m.sl<30) m.sl=30;
   if(m.maxTrades<1) m.maxTrades=1;
   return m;
  }

int    EffMaxTrades(const ModeParams &m){ return LifetimeMaxTrades>0 ? (int)Clamp(LifetimeMaxTrades,1,100) : m.maxTrades; }
double EffGap(const ModeParams &m){ return TradeGapPips>0 ? Clamp(TradeGapPips,1,500) : m.gap; }
double EffDailyLoss(const ModeParams &m)
  {
   double v=m.dailyLoss;
   if(UseBalanceCaps && DailyLossCapPercent>0 && g_dayBal>0) v=MathMin(v,g_dayBal*DailyLossCapPercent/100.0);
   return v;
  }
double EffProfitStop(const ModeParams &m)
  {
   if(RiskModeControlsDailyTarget && m.preset) return g_dayBal*m.profitPct/100.0; // per-mode % is an assumption
   if(DailyProfitMode==OS_PM_PERCENT) return DailyProfitTargetPercent>0 ? g_dayBal*DailyProfitTargetPercent/100.0 : 0;
   return DailyProfitTargetMoney;
  }
double SpreadPips(){ return (SymbolInfoDouble(_Symbol,SYMBOL_ASK)-SymbolInfoDouble(_Symbol,SYMBOL_BID))/g_pip; }

ENUM_ORDER_TYPE_FILLING Filling()
  {
   long f=SymbolInfoInteger(_Symbol,SYMBOL_FILLING_MODE);
   if((f&SYMBOL_FILLING_FOK)==SYMBOL_FILLING_FOK) return ORDER_FILLING_FOK;
   if((f&SYMBOL_FILLING_IOC)==SYMBOL_FILLING_IOC) return ORDER_FILLING_IOC;
   return ORDER_FILLING_RETURN;
  }

//+------------------------------------------------------------------+
//| positions                                                        |
//+------------------------------------------------------------------+
void Scan()
  {
   g_n=0; g_buys=0; g_sells=0; g_profit=0; g_lots=0; g_lastPrice=0; g_dir=0;
   long lastT=0;
   for(int i=PositionsTotal()-1;i>=0;i--)
     {
      ulong t=PositionGetTicket(i);
      if(t==0) continue;
      if(PositionGetString(POSITION_SYMBOL)!=_Symbol || PositionGetInteger(POSITION_MAGIC)!=MagicNumber) continue;
      g_n++;
      long type=PositionGetInteger(POSITION_TYPE);
      if(type==POSITION_TYPE_BUY) g_buys++; else g_sells++;
      g_profit+=PositionGetDouble(POSITION_PROFIT)+PositionGetDouble(POSITION_SWAP);
      g_lots+=PositionGetDouble(POSITION_VOLUME);
      long tm=PositionGetInteger(POSITION_TIME_MSC);
      if(tm>=lastT){ lastT=tm; g_lastPrice=PositionGetDouble(POSITION_PRICE_OPEN); g_dir=(type==POSITION_TYPE_BUY?1:-1); }
     }
  }

bool ClosePos(ulong ticket,string why)
  {
   if(!PositionSelectByTicket(ticket)) return true;
   MqlTradeRequest rq; MqlTradeResult rs; ZeroMemory(rq); ZeroMemory(rs);
   long type=PositionGetInteger(POSITION_TYPE);
   rq.action=TRADE_ACTION_DEAL; rq.position=ticket; rq.symbol=_Symbol;
   rq.volume=PositionGetDouble(POSITION_VOLUME);
   rq.type=(type==POSITION_TYPE_BUY?ORDER_TYPE_SELL:ORDER_TYPE_BUY);
   rq.price=(type==POSITION_TYPE_BUY?SymbolInfoDouble(_Symbol,SYMBOL_BID):SymbolInfoDouble(_Symbol,SYMBOL_ASK));
   rq.deviation=MaxSlippagePoints; rq.magic=MagicNumber; rq.type_filling=Filling();
   rq.comment=CMT+" "+why;
   if(!OrderSend(rq,rs) || (rs.retcode!=TRADE_RETCODE_DONE && rs.retcode!=TRADE_RETCODE_PLACED))
     { PrintFormat("OSLG: close #%I64u failed, retcode %u %s",ticket,rs.retcode,rs.comment); return false; }
   return true;
  }

// returns true when nothing of ours is left
bool CloseAll(string why)
  {
   bool ok=true;
   for(int i=PositionsTotal()-1;i>=0;i--)
     {
      ulong t=PositionGetTicket(i);
      if(t==0) continue;
      if(PositionGetString(POSITION_SYMBOL)!=_Symbol || PositionGetInteger(POSITION_MAGIC)!=MagicNumber) continue;
      if(!ClosePos(t,why)) ok=false;
     }
   g_trailOn=false; g_trailPeak=0; g_histDirty=true;
   Scan();
   if(g_n>0) g_closePending=why; else g_closePending="";
   PrintFormat("OSLG: close basket (%s)%s",why,ok?"":" - some closes failed, retrying");
   return g_n==0;
  }

bool OpenTrade(int dir,const ModeParams &m,string tag)
  {
   double lot=NormLot(m.lot);
   double price=(dir>0?SymbolInfoDouble(_Symbol,SYMBOL_ASK):SymbolInfoDouble(_Symbol,SYMBOL_BID));
   double margin=0;
   if(OrderCalcMargin(dir>0?ORDER_TYPE_BUY:ORDER_TYPE_SELL,_Symbol,lot,price,margin) && margin>AccountInfoDouble(ACCOUNT_MARGIN_FREE))
     { g_status="Not enough free margin for "+DoubleToString(lot,2)+" lot"; g_nextTry=TimeCurrent()+60; return false; }
   int dg=(int)SymbolInfoInteger(_Symbol,SYMBOL_DIGITS);
   double pt=SymbolInfoDouble(_Symbol,SYMBOL_POINT);
   double minDist=(SymbolInfoInteger(_Symbol,SYMBOL_TRADE_STOPS_LEVEL)+5)*pt;
   double sld=MathMax(m.sl*g_pip,minDist), tpd=(m.tp>0?MathMax(m.tp*g_pip,minDist):0);
   MqlTradeRequest rq; MqlTradeResult rs; ZeroMemory(rq); ZeroMemory(rs);
   rq.action=TRADE_ACTION_DEAL; rq.symbol=_Symbol; rq.volume=lot; rq.magic=MagicNumber;
   rq.type=(dir>0?ORDER_TYPE_BUY:ORDER_TYPE_SELL); rq.price=price;
   rq.sl=NormalizeDouble(dir>0?price-sld:price+sld,dg);
   rq.tp=(tpd>0?NormalizeDouble(dir>0?price+tpd:price-tpd,dg):0);
   rq.deviation=MaxSlippagePoints; rq.type_filling=Filling(); rq.comment=CMT+" "+tag;
   if(!OrderSend(rq,rs) || (rs.retcode!=TRADE_RETCODE_DONE && rs.retcode!=TRADE_RETCODE_PLACED))
     {
      PrintFormat("OSLG: open %s %.2f failed, retcode %u %s",dir>0?"BUY":"SELL",lot,rs.retcode,rs.comment);
      g_nextTry=TimeCurrent()+15; return false;
     }
   PrintFormat("OSLG: opened %s %.2f @ %s SL %s TP %s (%s, %s)",dir>0?"BUY":"SELL",lot,DoubleToString(price,dg),
               DoubleToString(rq.sl,dg),DoubleToString(rq.tp,dg),m.name,tag);
   g_histDirty=true;
   return true;
  }

//+------------------------------------------------------------------+
//| history / day                                                    |
//+------------------------------------------------------------------+
string ReasonText(ulong d)
  {
   long r=HistoryDealGetInteger(d,DEAL_REASON);
   if(r==DEAL_REASON_TP) return "Take profit";
   if(r==DEAL_REASON_SL) return "Stop loss";
   if(r==DEAL_REASON_SO) return "Stop out";
   string c=HistoryDealGetString(d,DEAL_COMMENT);
   if(StringFind(c,"target")>=0) return "Basket target";
   if(StringFind(c,"BE")>=0)     return "Basket break-even";
   if(StringFind(c,"trail")>=0)  return "Basket trail";
   if(StringFind(c,"afterSL")>=0)return "Basket close | after SL";
   if(StringFind(c,"maxDD")>=0)  return "Max drawdown";
   if(StringFind(c,"manual")>=0) return "Close all button";
   return "Closed by you/other";
  }

void RefreshHistory()
  {
   g_histDirty=false;
   datetime now=TimeCurrent();
   MqlDateTime s; TimeToStruct(now,s);
   datetime dayStart=now-(s.hour*3600+s.min*60+s.sec);
   datetime weekStart=dayStart-s.day_of_week*86400;
   s.day=1; s.hour=0; s.min=0; s.sec=0; datetime monthStart=StructToTime(s);
   datetime from=MathMin(MathMin(weekStart,monthStart),now-30*86400);
   g_closedToday=0; g_closedWeek=0; g_closedMonth=0; g_histN=0;
   if(!HistorySelect(from,now+86400)) return;
   int total=HistoryDealsTotal();
   for(int i=total-1;i>=0;i--)
     {
      ulong d=HistoryDealGetTicket(i);
      if(d==0) continue;
      if(HistoryDealGetInteger(d,DEAL_MAGIC)!=MagicNumber || HistoryDealGetString(d,DEAL_SYMBOL)!=_Symbol) continue;
      datetime t=(datetime)HistoryDealGetInteger(d,DEAL_TIME);
      double pl=HistoryDealGetDouble(d,DEAL_PROFIT)+HistoryDealGetDouble(d,DEAL_SWAP)+HistoryDealGetDouble(d,DEAL_COMMISSION);
      if(t>=dayStart) g_closedToday+=pl;
      if(t>=weekStart) g_closedWeek+=pl;
      if(t>=monthStart) g_closedMonth+=pl;
      long e=HistoryDealGetInteger(d,DEAL_ENTRY);
      if((e==DEAL_ENTRY_OUT || e==DEAL_ENTRY_OUT_BY) && g_histN<5)
        {
         long ty=HistoryDealGetInteger(d,DEAL_TYPE);
         g_hist[g_histN++]=StringFormat("%s %s %.2f  %s  %+.2f",TimeToString(t,TIME_DATE|TIME_MINUTES),
                                        ty==DEAL_TYPE_SELL?"Buy ":"Sell",HistoryDealGetDouble(d,DEAL_VOLUME),ReasonText(d),pl);
        }
     }
  }

void DayRollover()
  {
   MqlDateTime s; TimeToStruct(TimeCurrent(),s);
   s.hour=0; s.min=0; s.sec=0; datetime d=StructToTime(s);
   if(d!=g_day)
     {
      g_day=d; g_dayBal=AccountInfoDouble(ACCOUNT_BALANCE);
      g_lossStop=false; g_profitStop=false; g_histDirty=true;
      GVSet("DAY",(double)g_day); GVSet("DAYBAL",g_dayBal); GVSet("DLOSS",0); GVSet("DPROF",0);
     }
  }

//+------------------------------------------------------------------+
//| protection                                                       |
//+------------------------------------------------------------------+
double DrawdownMoney(){ return MathMax(0.0,g_peak-AccountInfoDouble(ACCOUNT_EQUITY)); }
double DrawdownPct(){ return g_peak>0 ? DrawdownMoney()/g_peak*100.0 : 0; }

void CheckProtection(const ModeParams &m)
  {
   double bal=AccountInfoDouble(ACCOUNT_BALANCE);
   if(g_n==0 && bal>g_peak){ g_peak=bal; GVSet("PEAK",g_peak); }
   // max drawdown
   bool hit=false;
   bool useMoney=(DrawdownLimitType==OS_DD_MONEY);
   if(useMoney && MaxDrawdownMoney>0 && DrawdownMoney()>=MaxDrawdownMoney) hit=true;
   if(!useMoney && m.ddPct>0 && DrawdownPct()>=m.ddPct) hit=true;
   if(hit && !g_ddStop)
     {
      g_ddStop=true; GVSet("DDSTOP",1);
      PrintFormat("OSLG: MAX DRAWDOWN hit (%.2f / %.1f%%). %s",DrawdownMoney(),DrawdownPct(),
                  DrawdownMode==OS_DDM_CLOSESTOP?"Closing every EA trade and stopping until ResetProtectionStop.":"New trades stopped until reset.");
      if(DrawdownMode==OS_DDM_CLOSESTOP) CloseAll("maxDD");
     }
   // daily loss / profit stop (closed today + floating)
   double dayPL=g_closedToday+g_profit;
   double lim=EffDailyLoss(m);
   if(!g_lossStop && lim>0 && dayPL<=-lim){ g_lossStop=true; GVSet("DLOSS",1); PrintFormat("OSLG: daily loss limit %.2f reached (%.2f). No new trades today.",lim,dayPL); }
   double ps=EffProfitStop(m);
   if(!g_profitStop && ps>0 && dayPL>=ps){ g_profitStop=true; GVSet("DPROF",1); PrintFormat("OSLG: daily profit stop %.2f reached (%.2f). No new trades today; open trades stay managed.",ps,dayPL); }
  }

void ManageBasket(const ModeParams &m)
  {
   if(g_n==0){ g_trailOn=false; g_trailPeak=0; return; }
   double p=g_profit;
   if(m.basketTarget>0 && p>=m.basketTarget){ CloseAll("target"); return; }
   if(m.beMoney>0 && m.beMin>0 && g_n>=m.beMin && p>=m.beMoney){ CloseAll("BE"); return; }
   if(m.trailStart>0 && m.trailStep>0)
     {
      if(p>=m.trailStart){ g_trailOn=true; g_trailPeak=MathMax(g_trailPeak,p); }
      if(g_trailOn && p<=g_trailPeak-m.trailStep){ CloseAll("trail"); return; }
     }
  }

//+------------------------------------------------------------------+
//| entry checks                                                     |
//+------------------------------------------------------------------+
void AddChk(string name,bool ok,string info){ if(g_chkN<14){ g_chkName[g_chkN]=name; g_chkOk[g_chkN]=ok; g_chkInfo[g_chkN]=info; g_chkN++; } }

string SessionName(int h)
  {
   if(h<7) return "Asian";
   if(h<12) return "London";
   if(h<22) return ExtendedHours?"NY/Extended":"Manage only";
   return "Closed (manage only)";
  }
bool SessionOpen(int h)
  {
   if(UseAsianSession && h>=0 && h<7) return true;
   if(UseLondonSession && h>=7 && h<12) return true;
   if(UseNYSession && ExtendedHours && h>=12 && h<22) return true;
   return false;
  }

bool NewsBlocked()
  {
   if(!UseNewsFilter || g_tester) return false;
   if(TimeLocal()-g_newsCheck<60) return g_newsBlock;
   g_newsCheck=TimeLocal(); g_newsBlock=false; g_newsEvent="";
   MqlCalendarValue v[];
   datetime now=TimeTradeServer();
   int n=CalendarValueHistory(v,now-NewsStopAfterMinutes*60,now+NewsStopBeforeMinutes*60,"US","USD");
   for(int i=0;i<n;i++)
     {
      MqlCalendarEvent e;
      if(CalendarEventById(v[i].event_id,e) && e.importance==CALENDAR_IMPORTANCE_HIGH)
        { g_newsBlock=true; g_newsEvent=e.name+" "+TimeToString(v[i].time,TIME_MINUTES); break; }
     }
   return g_newsBlock;
  }

bool OtherChartBlocked()
  {
   if(g_tester) return false;
   string idn="OSLG_LOCK_"+IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN))+"_"+_Symbol, tsn=idn+"_T";
   double id=GlobalVariableCheck(idn)?GlobalVariableGet(idn):0;
   double ts=GlobalVariableCheck(tsn)?GlobalVariableGet(tsn):0;
   if(id!=0 && (long)id!=ChartID() && (double)TimeLocal()-ts<120) return true;
   GlobalVariableSet(idn,(double)ChartID()); GlobalVariableSet(tsn,(double)TimeLocal());
   return false;
  }

// builds the check list; returns first blocking reason ("" = clear)
string BuildChecks(const ModeParams &m,bool newBasket)
  {
   g_chkN=0;
   datetime u=UtcNow(); MqlDateTime s; TimeToStruct(u,s);
   int maxT=EffMaxTrades(m);
   double sp=SpreadPips();
   bool algo=(bool)TerminalInfoInteger(TERMINAL_TRADE_ALLOWED);
   bool may=(bool)MQLInfoInteger(MQL_TRADE_ALLOWED) && (bool)AccountInfoInteger(ACCOUNT_TRADE_EXPERT) && (bool)AccountInfoInteger(ACCOUNT_TRADE_ALLOWED);
   bool fri=(FridayLastEntryHour>=0 && s.day_of_week==5 && s.hour>=FridayLastEntryHour);
   long waitLeft=(LossWait && g_lastSL>0) ? (long)(g_lastSL+1800-TimeCurrent()) : 0;
   bool prot=!(g_ddStop||g_lossStop||g_profitStop);
   string protInfo=g_ddStop?"max drawdown (reset needed)":g_lossStop?"daily loss limit":g_profitStop?"daily profit stop":"none";
   AddChk("Gold symbol + hedging",g_symOk&&g_hedge,(g_symOk?_Symbol:"not XAUUSD/GOLD")+(g_hedge?" · hedging":" · NOT hedging"));
   AddChk("Algo Trading on",algo,algo?"on":"off");
   AddChk("EA may trade",may,may?"yes":"no");
   AddChk("Panel pause",!g_paused,g_paused?"paused":"no");
   AddChk("Protection stops",prot,protInfo);
   AddChk("Session open",!newBasket||SessionOpen(s.hour),StringFormat("%s %02d:%02d UTC",SessionName(s.hour),s.hour,s.min));
   AddChk("Friday cut-off",!newBasket||!fri,FridayLastEntryHour<0?"off":StringFormat("Fri %02d:00 UTC",FridayLastEntryHour));
   AddChk("SL cooldown",waitLeft<=0,waitLeft>0?StringFormat("%d min left",(int)(waitLeft/60)+1):"none");
   AddChk("Spread",sp<=g_maxSpread,StringFormat("%.1f / %.1f pips",sp,g_maxSpread));
   bool nb=newBasket && NewsBlocked();
   AddChk("News filter",!nb,!UseNewsFilter?"off":(g_tester?"on (no calendar in tester)":(g_newsBlock?g_newsEvent:"clear")));
   AddChk("Trade slots",g_n<maxT,StringFormat("%d of %d",g_n,maxT));
   bool oc=newBasket && OtherChartBlocked();
   AddChk("Other chart",!oc,oc?"another chart runs this EA":"none");
   AddChk("Trading mode",true,TradingMode==OS_AUTO?"Auto":TradingMode==OS_BUYONLY?"Buy only":"Sell only");
   for(int i=0;i<g_chkN;i++) if(!g_chkOk[i]) return g_chkName[i]+": "+g_chkInfo[i];
   return "";
  }

int PickDir()
  {
   if(TradingMode==OS_BUYONLY) return 1;
   if(TradingMode==OS_SELLONLY) return -1;
   double o=iOpen(_Symbol,PERIOD_D1,0), b=SymbolInfoDouble(_Symbol,SYMBOL_BID);
   if(o<=0) return 0;
   if(b>o) return 1;
   if(b<o) return -1;
   return 0;
  }

void TryEntry(const ModeParams &m)
  {
   bool newBasket=(g_n==0);
   string why=BuildChecks(m,newBasket);
   if(g_n>0 && g_n>=EffMaxTrades(m)){ g_status=StringFormat("Basket is full: %d of %d trades",g_n,EffMaxTrades(m)); return; }
   if(why!=""){ g_status="Waiting - "+why; return; }
   if(TimeCurrent()<g_nextTry){ g_status="Waiting - retry after a failed order"; return; }
   if(newBasket)
     {
      int d=PickDir();
      if(d==0){ g_status="Waiting - price at today's open"; return; }
      OpenTrade(d,m,"b1 "+m.name);
      return;
     }
   int d=g_dir;
   if(d>0 && g_buys>=m.maxBuy){ g_status="Max buy trades reached"; return; }
   if(d<0 && g_sells>=m.maxSell){ g_status="Max sell trades reached"; return; }
   double gap=EffGap(m)*g_pip;
   double ask=SymbolInfoDouble(_Symbol,SYMBOL_ASK), bid=SymbolInfoDouble(_Symbol,SYMBOL_BID);
   if(d>0 && ask<=g_lastPrice-gap){ OpenTrade(1,m,"add"+IntegerToString(g_n+1)); return; }
   if(d<0 && bid>=g_lastPrice+gap){ OpenTrade(-1,m,"add"+IntegerToString(g_n+1)); return; }
   g_status=StringFormat("Trading - %s basket %d of %d, next at %.1f pips",d>0?"buy":"sell",g_n,EffMaxTrades(m),EffGap(m));
  }

//+------------------------------------------------------------------+
//| panel                                                            |
//+------------------------------------------------------------------+
#define PX 8
#define PY 22
#define PW 380
#define NLINES 19
#define LH 16

void ObjRect(string n,int x,int y,int w,int h,color bg)
  {
   if(ObjectFind(0,n)<0) ObjectCreate(0,n,OBJ_RECTANGLE_LABEL,0,0,0);
   ObjectSetInteger(0,n,OBJPROP_CORNER,CORNER_LEFT_UPPER);
   ObjectSetInteger(0,n,OBJPROP_XDISTANCE,x); ObjectSetInteger(0,n,OBJPROP_YDISTANCE,y);
   ObjectSetInteger(0,n,OBJPROP_XSIZE,w); ObjectSetInteger(0,n,OBJPROP_YSIZE,h);
   ObjectSetInteger(0,n,OBJPROP_BGCOLOR,bg); ObjectSetInteger(0,n,OBJPROP_BORDER_TYPE,BORDER_FLAT);
   ObjectSetInteger(0,n,OBJPROP_COLOR,C'60,70,90'); ObjectSetInteger(0,n,OBJPROP_BACK,false);
   ObjectSetInteger(0,n,OBJPROP_SELECTABLE,false); ObjectSetInteger(0,n,OBJPROP_HIDDEN,true);
  }
void ObjLabel(string n,int x,int y,string txt,color c,int sz=8,string font="Consolas")
  {
   if(ObjectFind(0,n)<0) ObjectCreate(0,n,OBJ_LABEL,0,0,0);
   ObjectSetInteger(0,n,OBJPROP_CORNER,CORNER_LEFT_UPPER);
   ObjectSetInteger(0,n,OBJPROP_XDISTANCE,x); ObjectSetInteger(0,n,OBJPROP_YDISTANCE,y);
   ObjectSetString(0,n,OBJPROP_TEXT,txt==""?" ":txt); ObjectSetString(0,n,OBJPROP_FONT,font);
   ObjectSetInteger(0,n,OBJPROP_FONTSIZE,sz); ObjectSetInteger(0,n,OBJPROP_COLOR,c);
   ObjectSetInteger(0,n,OBJPROP_SELECTABLE,false); ObjectSetInteger(0,n,OBJPROP_HIDDEN,true);
  }
void ObjButton(string n,int x,int y,int w,int h,string txt,color bg,color fg)
  {
   if(ObjectFind(0,n)<0) ObjectCreate(0,n,OBJ_BUTTON,0,0,0);
   ObjectSetInteger(0,n,OBJPROP_CORNER,CORNER_LEFT_UPPER);
   ObjectSetInteger(0,n,OBJPROP_XDISTANCE,x); ObjectSetInteger(0,n,OBJPROP_YDISTANCE,y);
   ObjectSetInteger(0,n,OBJPROP_XSIZE,w); ObjectSetInteger(0,n,OBJPROP_YSIZE,h);
   ObjectSetString(0,n,OBJPROP_TEXT,txt); ObjectSetString(0,n,OBJPROP_FONT,"Arial");
   ObjectSetInteger(0,n,OBJPROP_FONTSIZE,8); ObjectSetInteger(0,n,OBJPROP_BGCOLOR,bg);
   ObjectSetInteger(0,n,OBJPROP_COLOR,fg); ObjectSetInteger(0,n,OBJPROP_BORDER_COLOR,C'60,70,90');
   ObjectSetInteger(0,n,OBJPROP_STATE,false); ObjectSetInteger(0,n,OBJPROP_ZORDER,10);
   ObjectSetInteger(0,n,OBJPROP_SELECTABLE,false); ObjectSetInteger(0,n,OBJPROP_HIDDEN,true);
  }

string L[NLINES]; color LC[NLINES]; int LN=0;
void Line(string s,color c=clrWhiteSmoke){ if(LN<NLINES){ L[LN]=s; LC[LN]=c; LN++; } }
string M2(double v){ return DoubleToString(v,2); }

void UpdatePanel()
  {
   if(!ShowDashboard || (bool)MQLInfoInteger(MQL_OPTIMIZATION)) return;
   if(g_tester && !(bool)MQLInfoInteger(MQL_VISUAL_MODE)) return;
   ModeParams m=Mode();
   if(g_chkN==0) BuildChecks(m,g_n==0);
   int H=56+NLINES*LH+34;
   ObjRect(PFX+"bg",PX,PY,PW,H,C'18,22,32');
   ObjLabel(PFX+"title",PX+8,PY+6,"OrionStyle Lifetime Gold "+EA_VER+"  ·  Risk "+m.name,C'240,200,90',9,"Arial Bold");
   string tabs[4]={"Live","Safety","History","Details"};
   for(int i=0;i<4;i++) ObjButton(PFX+"tab"+IntegerToString(i),PX+8+i*91,PY+28,88,20,tabs[i],i==g_tab?C'50,90,160':C'35,42,58',clrWhite);
   LN=0;
   double bal=AccountInfoDouble(ACCOUNT_BALANCE), eq=AccountInfoDouble(ACCOUNT_EQUITY);
   double lim=EffDailyLoss(m), ps=EffProfitStop(m), dayPL=g_closedToday+g_profit;
   datetime u=UtcNow(); MqlDateTime s; TimeToStruct(u,s);
   string gapTxt=(TradeGapPips>0?"own ":"Auto ")+StringFormat("%.0f pips ($%.2f)",EffGap(m),EffGap(m)*g_pip);
   bool smallAcc=(bal<500 && NormLot(m.lot)<=0.01+1e-9);
   if(g_tab==0)
     {
      Line(g_status,StringFind(g_status,"Trading")==0?clrLime:(StringFind(g_status,"Basket is full")==0?clrLime:clrGold));
      if(g_n>0) Line(StringFormat("Open basket: %s · %d of %d · %.2f lots",g_dir>0?"Buy":"Sell",g_n,EffMaxTrades(m),g_lots),clrWhite);
      else      Line("Open basket: none",clrSilver);
      Line(StringFormat("Basket P/L: %s   (target %s, trail %s/%s)",M2(g_profit),M2(m.basketTarget),M2(m.trailStart),M2(m.trailStep)),g_profit>=0?clrLime:clrTomato);
      Line(StringFormat("SL %.0f / TP %.0f pips on each trade · gap %s",m.sl,m.tp,gapTxt));
      Line(StringFormat("Today: %s   (closed %s · open %s)",M2(dayPL),M2(g_closedToday),M2(g_profit)),dayPL>=0?clrLime:clrTomato);
      Line(StringFormat("Balance %s   Equity %s",M2(bal),M2(eq)));
      Line("");
      Line(StringFormat("Daily loss  %s of %s  (%.0f%% used)",M2(MathMax(0,-dayPL)),M2(lim),lim>0?MathMax(0,-dayPL)/lim*100:0),g_lossStop?clrTomato:clrWhiteSmoke);
      if(DrawdownLimitType==OS_DD_MONEY) Line(StringFormat("Drawdown    %s / %s money",M2(DrawdownMoney()),M2(MaxDrawdownMoney)),g_ddStop?clrTomato:clrWhiteSmoke);
      else Line(StringFormat("Drawdown    %.1f / %.1f%%",DrawdownPct(),m.ddPct),g_ddStop?clrTomato:clrWhiteSmoke);
      Line(StringFormat("Profit stop %s of %s  (a stop rule, not a goal)",M2(MathMax(0,dayPL)),ps>0?M2(ps):"off"),g_profitStop?clrGold:clrWhiteSmoke);
      Line("");
      Line(StringFormat("Session: %s · %02d:%02d UTC (server UTC%+d)",SessionName(s.hour),s.hour,s.min,UtcOffset()));
      Line(StringFormat("New baskets: %s%s%s",UseAsianSession?"Asian 00-07 ":"",UseLondonSession?"London 07-12 ":"",(UseNYSession&&ExtendedHours)?"Ext 12-22":""));
      Line(StringFormat("Spread %.1f / %.1f pips · News %s",SpreadPips(),g_maxSpread,UseNewsFilter?"on":"off"));
      double o=iOpen(_Symbol,PERIOD_D1,0);
      Line(StringFormat("Direction: %s · D1 open %s",TradingMode==OS_AUTO?(PickDir()>0?"Auto -> BUY":PickDir()<0?"Auto -> SELL":"Auto -> wait"):(TradingMode==OS_BUYONLY?"Buy only":"Sell only"),DoubleToString(o,_Digits)));
      if(g_paused) Line("NEW TRADES PAUSED (panel button)",clrOrange);
      if(smallAcc) Line("Small account warning: balance under 500 at 0.01 lot",clrOrange);
     }
   else if(g_tab==1)
     {
      Line("Protection stops",clrGold);
      Line(StringFormat(" Daily loss limit %s  %s",M2(lim),g_lossStop?"HIT - no new trades today":"OK"),g_lossStop?clrTomato:clrLime);
      Line(StringFormat(" Profit stop %s  %s",ps>0?M2(ps):"off",g_profitStop?"HIT - no new trades today":"OK"),g_profitStop?clrGold:clrLime);
      Line(StringFormat(" Max drawdown %s  %s",DrawdownLimitType==OS_DD_MONEY?M2(MaxDrawdownMoney):DoubleToString(m.ddPct,1)+"%",g_ddStop?"HIT - set ResetProtectionStop":"OK"),g_ddStop?clrTomato:clrLime);
      int ok=0; for(int i=0;i<g_chkN;i++) if(g_chkOk[i]) ok++;
      Line(StringFormat("Entry checks  %d of %d clear",ok,g_chkN),clrGold);
      for(int i=0;i<g_chkN && LN<NLINES-1;i++) Line(StringFormat(" [%s] %-20s %s",g_chkOk[i]?"OK":"--",g_chkName[i],g_chkInfo[i]),g_chkOk[i]?clrWhiteSmoke:clrTomato);
      Line(smallAcc?"Small account warning: balance under 500 at 0.01 lot (no trade change)":"Small account warning: none",smallAcc?clrOrange:clrSilver);
     }
   else if(g_tab==2)
     {
      Line("Last 5 EA trades (30 days)",clrGold);
      if(g_histN==0) Line(" none yet",clrSilver);
      for(int i=0;i<g_histN;i++) Line(" "+g_hist[i]);
      Line("");
      Line("Results (server days)",clrGold);
      Line(StringFormat(" Today closed  %s",M2(g_closedToday)),g_closedToday>=0?clrLime:clrTomato);
      Line(StringFormat(" This week     %s",M2(g_closedWeek)),g_closedWeek>=0?clrLime:clrTomato);
      Line(StringFormat(" This month    %s",M2(g_closedMonth)),g_closedMonth>=0?clrLime:clrTomato);
      Line(" Past results say nothing about the future.",clrSilver);
     }
   else
     {
      Line("Trade settings",clrGold);
      Line(StringFormat(" Mode %s · lot %.2f · max trades %d",m.name,NormLot(m.lot),EffMaxTrades(m)));
      Line(StringFormat(" Gap %s",gapTxt));
      Line(StringFormat(" SL %.0f pips ($%.2f) · TP %.0f pips ($%.2f)",m.sl,m.sl*g_pip,m.tp,m.tp*g_pip));
      Line(StringFormat(" Basket target %s · BE %s after %d · trail %s/%s",M2(m.basketTarget),M2(m.beMoney),m.beMin,M2(m.trailStart),M2(m.trailStep)));
      Line(StringFormat(" After SL: whole basket closes · %s",LossWait?"30 min wait":"no wait"));
      Line(StringFormat(" Friday: %s",FridayLastEntryHour<0?"no cut-off":StringFormat("no new basket from %02d:00 UTC",FridayLastEntryHour)));
      Line(StringFormat(" Daily-loss cap: %s",UseBalanceCaps?StringFormat("%.0f%% of day-start balance (%s)",DailyLossCapPercent,M2(g_dayBal*DailyLossCapPercent/100)):"off"));
      Line("Account",clrGold);
      Line(StringFormat(" %s · %s · %s",AccountInfoString(ACCOUNT_COMPANY),IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)),AccountInfoString(ACCOUNT_CURRENCY)));
      Line(StringFormat(" Symbol %s · digits %d · 1 pip = %s",_Symbol,_Digits,DoubleToString(g_pip,3)));
      Line(StringFormat(" Margin mode: %s · magic %I64d",g_hedge?"hedging":"NOT hedging (no trades)",MagicNumber));
      Line(" Licence: none needed (personal build, no server calls)",clrSilver);
      Line(" Not affiliated with Orion. Trading is risky.",clrSilver);
     }
   for(int i=0;i<NLINES;i++) ObjLabel(PFX+"l"+IntegerToString(i),PX+10,PY+56+i*LH,i<LN?L[i]:" ",i<LN?LC[i]:clrWhite);
   int by=PY+56+NLINES*LH+6;
   ObjButton(PFX+"pause",PX+8,by,180,22,g_paused?"Resume new trades":"Pause new trades",g_paused?C'150,100,20':C'40,80,60',clrWhite);
   ObjButton(PFX+"close",PX+PW-188,by,180,22,"Close all",C'140,40,40',clrWhite);
   ChartRedraw(0);
  }

//+------------------------------------------------------------------+
//| events                                                           |
//+------------------------------------------------------------------+
int OnInit()
  {
   g_tester=(bool)MQLInfoInteger(MQL_TESTER);
   string up=_Symbol; StringToUpper(up);
   g_symOk=(StringFind(up,"XAUUSD")>=0 || StringFind(up,"GOLD")>=0);
   g_hedge=(AccountInfoInteger(ACCOUNT_MARGIN_MODE)==ACCOUNT_MARGIN_MODE_RETAIL_HEDGING);
   g_pip=(PipSize>0?PipSize:0.10);
   g_maxSpread=Clamp(MaxSpreadPips,1.0,5.0);
   g_ddPctIn=Clamp(MaxDrawdownPercent,1.0,50.0);
   g_gv="OSLG_"+IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN))+"_"+IntegerToString(MagicNumber)+"_";
   if(!g_symOk) Print("OSLG: this chart is not gold (symbol must contain XAUUSD or GOLD). The EA will not trade.");
   if(!g_hedge) Print("OSLG: account is not hedging. The EA starts but opens no trade.");
   if(RiskMode==OS_FAST) Print("OSLG: ",FastScalpingNote);
   g_peak  =GVGet("PEAK",AccountInfoDouble(ACCOUNT_BALANCE));
   g_ddStop=GVGet("DDSTOP",0)>0;
   g_lastSL=(datetime)GVGet("LASTSL",0);
   g_paused=GVGet("PAUSE",0)>0;
   g_day   =(datetime)GVGet("DAY",0);
   g_dayBal=GVGet("DAYBAL",AccountInfoDouble(ACCOUNT_BALANCE));
   g_lossStop=GVGet("DLOSS",0)>0;
   g_profitStop=GVGet("DPROF",0)>0;
   if(ResetProtectionStop)
     {
      g_ddStop=false; g_lossStop=false; g_profitStop=false; g_lastSL=0;
      g_peak=AccountInfoDouble(ACCOUNT_BALANCE);
      GVSet("DDSTOP",0); GVSet("DLOSS",0); GVSet("DPROF",0); GVSet("LASTSL",0); GVSet("PEAK",g_peak);
      Print("OSLG: protection stops cleared. Set ResetProtectionStop back to false.");
     }
   DayRollover();
   RefreshHistory();
   Scan();
   EventSetTimer(1);
   ModeParams m=Mode();
   PrintFormat("OSLG %s started on %s: mode %s, lot %.2f, max trades %d, gap %.0f pips, SL %.0f / TP %.0f pips, pip=%.3f, server UTC%+d",
               EA_VER,_Symbol,m.name,NormLot(m.lot),EffMaxTrades(m),EffGap(m),m.sl,m.tp,g_pip,UtcOffset());
   UpdatePanel();
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   ObjectsDeleteAll(0,PFX);
   string idn="OSLG_LOCK_"+IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN))+"_"+_Symbol;
   if(!g_tester && GlobalVariableCheck(idn) && (long)GlobalVariableGet(idn)==ChartID()){ GlobalVariableDel(idn); GlobalVariableDel(idn+"_T"); }
  }

void OnTick()
  {
   DayRollover();
   if(g_histDirty) RefreshHistory();
   Scan();
   if(g_slHit)
     {
      g_slHit=false;
      if(g_n>0){ Print("OSLG: a trade hit its stop loss - closing the whole basket."); CloseAll("afterSL"); }
      g_status="Stop loss hit - basket closed";
     }
   else if(g_closePending!="" && g_n>0) CloseAll(g_closePending);
   ModeParams m=Mode();
   CheckProtection(m);
   Scan();
   int before=g_n;
   ManageBasket(m);
   if(g_n==before || g_n>0)   // do not open a new basket on the same tick a basket was closed
     {
      Scan();
      if(g_ddStop && DrawdownMode==OS_DDM_CLOSESTOP && g_n>0) CloseAll("maxDD");
      else TryEntry(m);
     }
   if(GetTickCount()-g_lastPanel>500){ g_lastPanel=GetTickCount(); UpdatePanel(); }
  }

void OnTimer()
  {
   if(!g_tester) UpdatePanel();
  }

void OnTradeTransaction(const MqlTradeTransaction &trans,const MqlTradeRequest &request,const MqlTradeResult &result)
  {
   if(trans.type!=TRADE_TRANSACTION_DEAL_ADD) return;
   if(!HistoryDealSelect(trans.deal)) return;
   if(HistoryDealGetInteger(trans.deal,DEAL_MAGIC)!=MagicNumber || HistoryDealGetString(trans.deal,DEAL_SYMBOL)!=_Symbol) return;
   g_histDirty=true;
   long e=HistoryDealGetInteger(trans.deal,DEAL_ENTRY);
   if((e==DEAL_ENTRY_OUT || e==DEAL_ENTRY_OUT_BY) && HistoryDealGetInteger(trans.deal,DEAL_REASON)==DEAL_REASON_SL)
     {
      g_slHit=true; g_lastSL=TimeCurrent(); GVSet("LASTSL",(double)g_lastSL);
     }
  }

void OnChartEvent(const int id,const long &lparam,const double &dparam,const string &sparam)
  {
   if(id!=CHARTEVENT_OBJECT_CLICK || StringFind(sparam,PFX)!=0) return;
   if(StringFind(sparam,PFX+"tab")==0){ g_tab=(int)StringToInteger(StringSubstr(sparam,StringLen(PFX)+3)); }
   else if(sparam==PFX+"pause"){ g_paused=!g_paused; GVSet("PAUSE",g_paused?1:0); Print(g_paused?"OSLG: new trades paused.":"OSLG: new trades resumed."); }
   else if(sparam==PFX+"close"){ Print("OSLG: Close all pressed."); CloseAll("manual"); }
   ObjectSetInteger(0,sparam,OBJPROP_STATE,false);
   UpdatePanel();
  }
//+------------------------------------------------------------------+
