const puppeteer = require('puppeteer-core'); const crypto = require('crypto');
const url = process.argv[2] || 'http://localhost:8765/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const ck = (n, ok, x) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? ' ' + x : '')); };
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  for (const vp of [[390,844],[1440,900]]) {
    const p = await b.newPage(); await p.setViewport({ width: vp[0], height: vp[1] });
    const posts = []; let hbBody = null;
    await p.setRequestInterception(true);
    p.on('request', rq => {
      const u = rq.url();
      if (u.startsWith('https://ntfy.sh/')) {
        const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
        if (rq.method() === 'OPTIONS') return rq.respond({ status: 204, headers: h });
        if (rq.method() === 'POST') { posts.push({ u, body: rq.postData() }); return rq.respond({ status: 200, headers: h, body: '{}' }); }
        const ev = hbBody ? JSON.stringify({ id: 'x', time: Math.floor(Date.now()/1000), event: 'message', topic: 't', message: hbBody }) + String.fromCharCode(10) : '';
        return rq.respond({ status: 200, headers: h, contentType: 'application/x-ndjson', body: ev });
      }
      if (u.startsWith('http://localhost') || u.startsWith(url) || u.includes('githubusercontent') ) return rq.continue();
      if (u.includes('jsdelivr') || u.startsWith('http')) return rq.continue();
      rq.continue();
    });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.evaluateOnNewDocument(() => { if (!sessionStorage.z) { sessionStorage.z = 1; localStorage.removeItem('atd_bot_v1'); } });
    await p.goto(url, { waitUntil: 'domcontentloaded' }); await sleep(1500);
    await p.click('.tabs button[data-tab=auto]'); await sleep(400);
    ck(vp+' setup card', await p.evaluate(() => !!document.getElementById('botGen')));
    await p.click('#botGen'); await sleep(500);
    const cfg = await p.evaluate(() => BOT.cfg);
    ck(vp+' keys generated', cfg && cfg.hb.length > 20 && cfg.cmd.length > 20 && cfg.pin.length >= 8, JSON.stringify(cfg).slice(0, 60));
    ck(vp+' EA inputs listed', await p.evaluate(() => document.getElementById('botSetup').innerText.includes('InpPin')));
    ck(vp+' offline w/o heartbeat', await p.evaluate(() => /OFFLINE/.test(document.getElementById('botBox').innerText)));
    hbBody = JSON.stringify({ app:'qmdesk', v:1, t: Math.floor(Date.now()/1000), next:45, acct:'***123', srv:'Demo', cur:'USD', cent:false, demo:true, bal:50, eq:49.5, dpnl:-0.5, sym:'XAUUSD', tf:'M15', src:'native', state:'RUNNING', mode:'fixed', lot:0.01, risk:2, maxrisk:15, maxspr:60, maxsl:0, acc:'auto', tp:2, minconf:60, spr:25, bid:2650.1, algo:1, conn:1, status:'No QM setup', pos:[{id:1,s:'BUY',v:0.01,o:2650,sl:2640,tp:2670,p:1.2}], ord:[], qm:{id:'a',label:'QM Buy',side:'BUY',ot:'limit',st:'pending',entry:2650,sl:2640,tp:2670,conf:70,at:Math.floor(Date.now()/1000)-60,dec:'valid'}, site:'', blocks:['Spread 90 pts is above the max 60'], ack:'', jr:['10:00 started'] });
    await p.evaluate(() => BOT.poll()); await sleep(600);
    const txt = await p.evaluate(() => document.getElementById('botBox').innerText);
    ck(vp+' online dashboard', /ONLINE/.test(txt) && /\$50\.00/.test(txt) && /Spread 90 pts/.test(txt) && /QM Buy/.test(txt), '');
    await p.click('[data-bc=pause]'); await sleep(600);
    const post = posts.filter(x => x.u.includes(cfg.cmd)).pop();
    ck(vp+' command posted', !!post);
    if (post) {
      const m = JSON.parse(post.body); const want = crypto.createHmac('sha256', cfg.pin).update([m.c, m.a, m.t, m.n].join('|')).digest('hex');
      ck(vp+' HMAC matches node', m.s === want && m.c === 'pause', m.c);
    }
    await p.evaluate(() => { document.getElementById('bsLot').value = '0.02'; document.getElementById('botSet').requestSubmit(); }); await sleep(600);
    const sp = posts.filter(x => x.u.includes(cfg.cmd)).pop(); const sm = JSON.parse(sp.body);
    ck(vp+' set args', sm.c === 'set' && /lot=0.02/.test(sm.a) && /mode=fixed/.test(sm.a), sm.a);
    await p.screenshot({ path: '/workspace/ai-trading-desk-shots/bot-' + vp[0] + '.png', fullPage: false });
    ck(vp+' no page errors', errs.length === 0, errs.join('|'));
    await p.close();
  }
  await b.close(); console.log(fails ? 'FAILS ' + fails : 'ALL OK'); process.exit(fails ? 1 : 0);
})();
