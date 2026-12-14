/* AI Trading Desk service worker: app shell cache-first, data network-first */
var VERSION = 'atd-v7';
var SHELL = ['./', 'index.html', 'manifest.json', 'css/style.css?v=7', 'js/config.js?v=7', 'js/engine.js?v=7', 'js/knowledge.js?v=7', 'js/faq.js?v=7', 'js/pine.js?v=7', 'js/data.js?v=7', 'js/chart.js?v=7', 'js/app.js?v=7','js/bot.js?v=7',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
var CDN = 'https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.3/dist/lightweight-charts.standalone.production.js';
var DATA = /binance|twelvedata|okx\.com|kucoin/;
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL).then(function () { return c.add(new Request(CDN, { mode: 'cors' })).catch(function () { }); }); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k !== VERSION && k !== 'atd-data'; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
function networkFirst(req, cacheName) {
  return fetch(req).then(function (res) {
    if (res && res.ok) { var copy = res.clone(); caches.open(cacheName).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () { return caches.match(req).then(function (m) { return m || Response.error(); }); });
}
self.addEventListener('fetch', function (e) {
  var req = e.request; if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.protocol.indexOf('http') !== 0) return;
  if (DATA.test(url.hostname)) { e.respondWith(networkFirst(req, 'atd-data')); return; }
  if (req.mode === 'navigate') { e.respondWith(fetch(req).catch(function () { return caches.match('index.html'); })); return; }
  if (url.origin === location.origin || /jsdelivr|fonts\.(googleapis|gstatic)/.test(url.hostname)) {
    e.respondWith(caches.match(req).then(function (m) {
      return m || fetch(req).then(function (res) { if (res && (res.ok || res.type === 'opaque')) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); } return res; });
    }));
  }
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var target = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { if ('focus' in list[i]) return list[i].focus(); }
    return self.clients.openWindow(target);
  }));
});
