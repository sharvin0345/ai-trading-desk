/* Chart view on TradingView Lightweight Charts v4 with a rectangle-zone series primitive */
(function (root) {
  'use strict';
  var LWC = root.LightweightCharts, MYT = 8 * 3600;
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtMYT(t, withDate) {
    var d = new Date((t + MYT) * 1000);
    var hm = pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
    return withDate ? d.getUTCDate() + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()] + ' ' + hm : hm;
  }
  function rgba(hex, a) {
    var h = hex.replace('#', ''); if (h.length === 3) h = h.split('').map(function (x) { return x + x; }).join('');
    return 'rgba(' + parseInt(h.slice(0, 2), 16) + ',' + parseInt(h.slice(2, 4), 16) + ',' + parseInt(h.slice(4, 6), 16) + ',' + a + ')';
  }

  function ZonesPrimitive(view) {
    var self = this;
    this.view = view; this.zones = []; this.requestUpdate = null;
    this._pane = { zOrder: function () { return 'bottom'; }, renderer: function () { return { draw: function (target) { self.draw(target); } }; } };
  }
  ZonesPrimitive.prototype.attached = function (p) { this.requestUpdate = p.requestUpdate; };
  ZonesPrimitive.prototype.detached = function () { this.requestUpdate = null; };
  ZonesPrimitive.prototype.updateAllViews = function () { };
  ZonesPrimitive.prototype.paneViews = function () { return [this._pane]; };
  ZonesPrimitive.prototype.set = function (z) { this.zones = z || []; if (this.requestUpdate) this.requestUpdate(); };
  ZonesPrimitive.prototype.draw = function (target) {
    var v = this.view, zones = this.zones;
    if (!zones.length || !v.candles.length) return;
    target.useMediaCoordinateSpace(function (scope) {
      var ctx = scope.context, W = scope.mediaSize.width, used = [];
      zones.forEach(function (z) {
        var y1 = v.series.priceToCoordinate(z.top), y2 = v.series.priceToCoordinate(z.bottom);
        if (y1 == null || y2 == null) return;
        var x1 = v.timeX(z.t1); if (x1 == null) x1 = 0;
        var x2 = z.t2 == null ? W : v.timeX(z.t2); if (x2 == null) x2 = W;
        if (x2 < 0 || x1 > W) return;
        x1 = Math.max(0, x1); x2 = Math.min(W, x2);
        var col = z.color || root.Engine.zoneColor(z.type), top = Math.min(y1, y2), h = Math.max(2, Math.abs(y2 - y1));
        ctx.fillStyle = rgba(col, /faded/.test(z.type) ? 0.07 : 0.13); ctx.fillRect(x1, top, x2 - x1, h);
        ctx.strokeStyle = rgba(col, /faded/.test(z.type) ? 0.35 : 0.55); ctx.lineWidth = 1; ctx.strokeRect(x1 + 0.5, top + 0.5, x2 - x1 - 1, h - 1);
        if (z.label && h >= 11) {
          var lx = Math.max(x1 + 4, 4), ly = top + 2, tw;
          ctx.font = '500 10px "JetBrains Mono", ui-monospace, Menlo, monospace'; tw = ctx.measureText(z.label).width;
          var clash = used.some(function (u) { return lx < u.x + u.w + 6 && lx + tw + 6 > u.x && ly < u.y + 12 && ly + 12 > u.y; });
          if (!clash) { used.push({ x: lx, y: ly, w: tw }); ctx.fillStyle = 'rgba(11,14,17,0.65)'; ctx.fillRect(lx - 2, ly - 1, tw + 4, 12); ctx.fillStyle = rgba(col, 1); ctx.textBaseline = 'top'; ctx.fillText(z.label, lx, ly); }
        }
      });
    });
  };

  function ChartView(el) {
    var self = this;
    this.el = el; this.candles = []; this.tfSec = 900; this.priceLines = []; this.lineSeries = [];
    this.chart = LWC.createChart(el, {
      autoSize: true,
      layout: { background: { type: 'solid', color: '#0b0e11' }, textColor: '#787b86', fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11 },
      grid: { vertLines: { color: 'rgba(255,255,255,0.035)' }, horzLines: { color: 'rgba(255,255,255,0.035)' } },
      rightPriceScale: { borderColor: 'rgba(255,255,255,0.08)', scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderColor: 'rgba(255,255,255,0.08)', timeVisible: true, secondsVisible: false, rightOffset: 8,
        tickMarkFormatter: function (t, type) { var d = new Date((t + MYT) * 1000); if (type < 2) return type === 0 ? String(d.getUTCFullYear()) : ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]; if (type === 2) return String(d.getUTCDate()); return fmtMYT(t); } },
      localization: { timeFormatter: function (t) { return fmtMYT(t, true) + ' MYT'; } },
      crosshair: { mode: 0, vertLine: { color: '#434651', labelBackgroundColor: '#2a2e39' }, horzLine: { color: '#434651', labelBackgroundColor: '#2a2e39' } }
    });
    this.series = this.chart.addCandlestickSeries({ upColor: '#26a69a', downColor: '#ef5350', borderVisible: false, wickUpColor: '#26a69a', wickDownColor: '#ef5350' });
    this.zonesPrim = new ZonesPrimitive(this);
    this.series.attachPrimitive(this.zonesPrim);
  }
  ChartView.prototype.timeX = function (t) {
    var c = this.candles, n = c.length, ts = this.chart.timeScale();
    if (!n || t == null) return null;
    var lastT = c[n - 1].time, idx;
    if (t > lastT) idx = n - 1 + (t - lastT) / this.tfSec;
    else if (t <= c[0].time) idx = 0;
    else { var lo = 0, hi = n - 1; while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (c[mid].time <= t) lo = mid; else hi = mid - 1; } idx = lo; }
    return ts.logicalToCoordinate(idx);
  };
  ChartView.prototype.setCandles = function (candles, tfSec, dp) {
    this.candles = candles.slice(); this.tfSec = tfSec;
    this.series.applyOptions({ priceFormat: { type: 'price', precision: dp, minMove: 1 / Math.pow(10, dp) } });
    this.series.setData(this.candles);
    this.chart.timeScale().applyOptions({ timeVisible: tfSec < 86400 });
    var n = this.candles.length;
    this.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - (window.innerWidth < 700 ? 90 : 180)), to: n + 8 });
  };
  ChartView.prototype.updateBar = function (bar) {
    var c = this.candles, n = c.length;
    if (!n || bar.time < c[n - 1].time) return false;
    var isNew = bar.time > c[n - 1].time;
    if (isNew) c.push(bar); else c[n - 1] = bar;
    this.series.update(bar);
    return isNew;
  };
  ChartView.prototype.clear = function () {
    var s = this.series, self = this;
    this.priceLines.forEach(function (l) { s.removePriceLine(l); }); this.priceLines = [];
    this.lineSeries.forEach(function (ls) { self.chart.removeSeries(ls); }); this.lineSeries = [];
    s.setMarkers([]); this.zonesPrim.set([]);
  };
  ChartView.prototype.pl = function (price, color, style, title, width) {
    if (!isFinite(price)) return;
    this.priceLines.push(this.series.createPriceLine({ price: +price, color: color, lineWidth: width || 2, lineStyle: style, axisLabelVisible: true, title: title }));
  };
  ChartView.prototype.draw = function (a) {
    this.clear();
    if (!a) return;
    var self = this;
    this.zonesPrim.set(a.zones || []);
    (a.lines || []).forEach(function (l) {
      var ls = self.chart.addLineSeries({ color: l.color, lineWidth: l.pine ? 2 : 1, lineStyle: l.style === 'dashed' ? 2 : 0, pointMarkersVisible: !!l.pine && !l.extend, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title: '' });
      ls.setData(l.data); self.lineSeries.push(ls);
    });
    (a.levels || []).forEach(function (lv) { self.pl(lv.price, '#64748b', 1, lv.label, 1); });
    var p = a.plan;
    if (p) {
      self.pl(p.entry, '#2962ff', 0, 'ENTRY', 2);
      self.pl(p.sl, '#ef5350', 2, 'SL', 2);
      (p.tp || []).forEach(function (t, i) { self.pl(t, '#26a69a', 1, 'TP' + (i + 1), 2); });
    }
    var times = {}; this.candles.forEach(function (k) { times[k.time] = 1; });
    var mk = (a.markers || []).filter(function (m) { return times[m.time]; }).sort(function (x, y) { return x.time - y.time; });
    this.series.setMarkers(mk);
  };
  root.ChartView = ChartView; root.fmtMYT = fmtMYT;
})(window);
