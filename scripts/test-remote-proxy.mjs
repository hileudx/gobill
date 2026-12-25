// Uji proxy remote modem (lib/server/remote.ts asli, db/routeros di-stub)
// melawan mock ONT lokal di 127.0.0.1:80 (probe startRemote sukses ->
// tanpa NAT). Membuktikan halaman gaya ZTE/Huawei/FiberHome termuat:
// frameset + aset absolut/tanpa kutip ter-rewrite ke prefix token,
// redirect/meta-refresh/URL IP LAN ONT ter-rewrite, shim JS menulis
// ulang fetch/XHR absolut saat runtime, content-type aneh ditebak dari
// ekstensi, cookie GoBill tidak diteruskan ke modem, tanpa token 403,
// dan CSP sandbox tetap tanpa allow-same-origin.
// Jalankan: node scripts/test-remote-proxy.mjs (butuh izin bind port 80)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let src = fs.readFileSync(path.join(repo, 'lib/server/remote.ts'), 'utf8');
src = src
  .replace("import { queryAll, queryOne } from './db';",
    "const queryAll = async () => []; const queryOne = async () => ({ id: 1, ip_address: '127.0.0.1', remote_port: 18080 });")
  .replace("import { routerOS, rosTrap } from './routeros';",
    "const routerOS = () => { throw new Error('routeros tidak boleh dipanggil di test ini'); }; const rosTrap = () => '';")
  .replace("import type { SessionUser } from './auth';", 'type SessionUser = any;');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gobill-remote-test-'));
const modPath = path.join(tmp, 'remote.ts');
fs.writeFileSync(modPath, src);
const remote = await import(pathToFileURL(modPath).href);

let lastCookie = 'BELUM-ADA';
const modem = http.createServer((req, res) => {
  lastCookie = req.headers.cookie || '';
  const url = req.url.split('?')[0];
  if (url === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=gb2312' });
    res.end(`<html><head><title>ONT</title><base href="/">
      <link rel=stylesheet href=/style.css>
      <script src='/app.js'></script>
      <script>fetch('/cgi-bin/status.asp'); location.href = '/login.asp';</script>
      <meta http-equiv="refresh" content="999;url=/home.asp"></head>
      <frameset><frame src="/top.asp"><frame src=main.asp></frameset>
      <body><img src=/images/logo.gif><img src="http://192.168.1.1/images/banner.png">
      <form action="/cgi-bin/login.asp" method="post"></form>
      <a href="https://vendor.example/support">bantuan</a></body></html>`);
  } else if (url === '/redir') {
    res.writeHead(302, { location: 'http://192.168.1.1/main.asp?x=1' }); res.end();
  } else if (url === '/style.css') {
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    res.end('body{background:url(/images/bg.png)}');
  } else if (url === '/app.js') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end("var u='/cgi-bin/data.asp'; $.ajax({url:\"/cgi-bin/list.asp\"});");
  } else if (url === '/images/logo.gif') {
    res.writeHead(200, {}); // tanpa content-type sama sekali
    res.end(Buffer.from('GIF89a', 'latin1'));
  } else if (url === '/echo') {
    res.writeHead(200, { 'content-type': 'text/plain', 'set-cookie': 'modem-session=abc; Path=/' });
    res.end('cookie-diterima:' + lastCookie);
  } else if (url === '/login.ghtml') {
    // Alur login ZTE: POST -> Set-Cookie sesi + redirect start.ghtml
    res.writeHead(302, { location: '/start.ghtml',
      'set-cookie': ['sessionid=ZTESESI123; Path=/; HttpOnly', 'lang=id; Path=/'] });
    res.end();
  } else if (url === '/start.ghtml') {
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    res.end(`<html><head><script>
      var c=document.cookie; if(c.indexOf('sessionid=')<0)document.write('BLANK');
      localStorage.setItem('menu','status');</script></head>
      <frameset><frame src="menu.ghtml"><frame src="/status.ghtml"></frameset></html>`);
  } else if (url === '/status.ghtml') {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><body>status cookie:' + lastCookie + '</body></html>');
  } else { res.writeHead(404); res.end('nf'); }
});
await new Promise((resolve, reject) => { modem.once('error', reject); modem.listen(80, '127.0.0.1', resolve); });

try {
  const user = { username: 'operator', role: 'admin' };
  const started = await remote.startRemote(1, 'pelanggan1', '127.0.0.1', user);
  assert.equal(started.success, true);
  const prefix = started.url.replace(/\/$/, '');
  assert.match(prefix, /^\/api\/remote_proxy\/1\/[A-Za-z0-9_-]+$/);
  const get = (p, headers = {}) => remote.proxyRemote(1, user,
    new Request('http://gobill.test' + p, { headers }), p.split('?')[0]);

  // --- halaman utama: frameset/aset/form/meta/base ter-rewrite ---
  const home = await get(prefix + '/', { cookie: 'gobill-session=RAHASIA' });
  assert.equal(home.status, 200);
  const html = await home.text();
  for (const frag of [`src="${prefix}/top.asp"`, `src=${prefix}/images/logo.gif`,
    `href=${prefix}/style.css`, `src='${prefix}/app.js'`,
    `action="${prefix}/cgi-bin/login.asp"`, `url=${prefix}/home.asp`,
    `<base href="${prefix}/">`, `${prefix}/images/banner.png`,
    `fetch('${prefix}/cgi-bin/status.asp')`, `location.href = '${prefix}/login.asp'`])
    assert.ok(html.includes(frag), 'rewrite hilang: ' + frag);
  assert.ok(html.includes('https://vendor.example/support'), 'URL publik tidak boleh diubah');
  assert.ok(!html.includes('192.168.1.1'), 'IP LAN ONT tidak boleh tersisa');
  assert.match(home.headers.get('content-security-policy'), /sandbox/);
  assert.ok(!home.headers.get('content-security-policy').includes('allow-same-origin'),
    'CSP tidak boleh allow-same-origin');
  assert.equal(lastCookie, '', 'cookie GoBill tidak boleh diteruskan ke modem');
  console.log('OK: frameset/aset/form/meta/base/IP-LAN ter-rewrite, CSP sandbox utuh, cookie GoBill tidak bocor.');

  // --- shim JS benar-benar menulis ulang fetch/XHR absolut ---
  const shim = html.match(/<script>(\(function\(\)\{var P=[\s\S]*?)<\/script>/)?.[1];
  assert.ok(shim, 'shim tidak tersuntik');
  const fetched = [];
  const sandbox = {
    window: {}, navigator: {}, Element: function () {}, XMLHttpRequest: function () {},
    Request: class { constructor(url) { this.url = url; } },
    document: {}, history: { pushState() {}, replaceState() {} },
    Blob: class { constructor(parts) { this.parts = parts; } },
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.navigator = sandbox.navigator;
  sandbox.window.addEventListener = () => {};
  sandbox.window.frames = [];
  // Origin opaque: akses storage asli melempar SecurityError.
  Object.defineProperty(sandbox.window, 'localStorage', { configurable: true,
    get() { throw new Error('SecurityError'); } });
  Object.defineProperty(sandbox.window, 'sessionStorage', { configurable: true,
    get() { throw new Error('SecurityError'); } });
  sandbox.window.fetch = (u) => { fetched.push(u); return Promise.resolve(); };
  sandbox.window.open = (u) => { fetched.push(u); };
  sandbox.window.location = { assign: (u) => fetched.push(u), replace: () => {} };
  sandbox.XMLHttpRequest.prototype.open = function (m, u) { fetched.push(u); };
  sandbox.Element.prototype.setAttribute = function (n, v) { fetched.push(v); };
  vm.createContext(sandbox);
  vm.runInContext(shim, sandbox);
  sandbox.window.fetch('/cgi-bin/status.asp');
  sandbox.window.fetch('http://192.168.1.1/cgi-bin/x.asp');
  sandbox.window.fetch('https://vendor.example/api');
  new sandbox.XMLHttpRequest().open('GET', '/cgi-bin/list.asp');
  sandbox.window.open('/popup.asp');
  sandbox.window.location.assign('/main.asp');
  assert.deepEqual(fetched, [
    prefix + '/cgi-bin/status.asp', prefix + '/cgi-bin/x.asp',
    'https://vendor.example/api', prefix + '/cgi-bin/list.asp',
    prefix + '/popup.asp', prefix + '/main.asp',
  ]);
  console.log('OK: shim fetch/XHR/window.open/location menulis ulang path absolut + IP LAN, URL publik utuh.');

  // --- redirect Location ke IP LAN ter-rewrite ---
  const redir = await get(prefix + '/redir');
  assert.equal(redir.status, 302);
  assert.equal(redir.headers.get('location'), prefix + '/main.asp?x=1');
  console.log('OK: redirect Location IP LAN ter-rewrite ke prefix token.');

  // --- content-type aneh ditebak dari ekstensi, isi ikut ter-rewrite ---
  const css = await get(prefix + '/style.css');
  assert.match(css.headers.get('content-type'), /text\/css/);
  assert.ok((await css.text()).includes(`url(${prefix}/images/bg.png)`));
  const js = await get(prefix + '/app.js');
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.ok((await js.text()).includes(`url:"${prefix}/cgi-bin/list.asp"`));
  const gif = await get(prefix + '/images/logo.gif');
  assert.match(gif.headers.get('content-type'), /image\/gif/);
  console.log('OK: content-type octet-stream/text/plain/kosong ditebak dari ekstensi.');

  // --- cookie modem disimpan server-side, tidak diteruskan ke browser ---
  const echo1 = await get(prefix + '/echo', { cookie: 'gobill-session=RAHASIA' });
  assert.equal(await echo1.text(), 'cookie-diterima:');
  assert.equal(echo1.headers.get('set-cookie'), null);
  await get(prefix + '/echo');
  assert.equal(lastCookie, 'modem-session=abc', 'cookie jar modem harus dikirim balik ke modem');
  console.log('OK: Set-Cookie modem tidak ke browser, cookie jar server-side bekerja.');

  // --- tanpa token / token salah: 403 ---
  for (const p of ['/api/remote_proxy/1/', '/api/remote_proxy/1/token-salah/', '/api/remote_proxy/1/login.asp']) {
    const denied = await remote.proxyRemote(1, null,
      new Request('http://gobill.test' + p), p);
    assert.equal(denied.status, 403, p + ' harus 403 tanpa token');
  }
  console.log('OK: tanpa token/token salah ditolak 403.');

  // --- alur login ZTE: cookie sesi terbawa, shim ter-seed, tidak blank ---
  const post = (p, body, headers = {}) => remote.proxyRemote(1, user,
    new Request('http://gobill.test' + p, { method: 'POST', headers, body }), p.split('?')[0]);
  const login = await post(prefix + '/login.ghtml', 'user=admin&pass=x',
    { cookie: 'gobill-session=RAHASIA', 'content-type': 'application/x-www-form-urlencoded' });
  assert.equal(login.status, 302);
  assert.equal(login.headers.get('location'), prefix + '/start.ghtml');
  assert.equal(login.headers.get('set-cookie'), null, 'Set-Cookie ONT tidak ke browser');
  assert.equal(lastCookie.includes('RAHASIA'), false, 'cookie GoBill tidak bocor saat login');
  const start = await get(prefix + '/start.ghtml');
  assert.equal(start.status, 200);
  assert.match(start.headers.get('content-type'), /text\/html/, '.ghtml harus ditebak text/html');
  const startHtml = await start.text();
  assert.ok(startHtml.includes('sessionid') && startHtml.includes('ZTESESI123'),
    'shim harus di-seed cookie sesi ONT agar script ZTE tidak blank');
  assert.ok(startHtml.includes(`src="${prefix}/status.ghtml"`), 'frame status ter-rewrite');
  const status = await get(prefix + '/status.ghtml');
  assert.ok((await status.text()).includes('sessionid=ZTESESI123'),
    'cookie sesi ONT harus terbawa ke request frame berikutnya');
  console.log('OK: login ZTE -> start.ghtml frameset, cookie sesi di-seed ke shim + terbawa ke frame.');

  // --- shim di VM: document.cookie + storage in-memory tidak melempar ---
  const shim2 = startHtml.match(/<script>(\(function\(\)\{var P=[\s\S]*?)<\/script>/)?.[1];
  assert.ok(shim2, 'shim start.ghtml tidak tersuntik');
  const synced = [];
  const sb2 = {
    window: {}, navigator: { sendBeacon: (u, d) => { synced.push([u, d.parts[0]]); return true; } },
    Element: function () {}, XMLHttpRequest: function () {},
    Request: class { constructor(url) { this.url = url; } },
    document: {}, history: { pushState() {}, replaceState() {} },
    Blob: class { constructor(parts) { this.parts = parts; } },
  };
  sb2.window.document = sb2.document; sb2.window.navigator = sb2.navigator;
  sb2.window.addEventListener = () => {}; sb2.window.frames = [];
  sb2.window.fetch = () => Promise.resolve(); sb2.window.open = () => {};
  sb2.window.location = { assign() {}, replace() {} };
  sb2.XMLHttpRequest.prototype.open = function () {};
  sb2.Element.prototype.setAttribute = function () {};
  Object.defineProperty(sb2.window, 'localStorage', { configurable: true,
    get() { throw new Error('SecurityError'); } });
  Object.defineProperty(sb2.window, 'sessionStorage', { configurable: true,
    get() { throw new Error('SecurityError'); } });
  Object.defineProperty(sb2.document, 'cookie', { configurable: true,
    get() { throw new Error('SecurityError'); }, set() { throw new Error('SecurityError'); } });
  vm.createContext(sb2);
  vm.runInContext(shim2, sb2);
  assert.ok(sb2.document.cookie.includes('sessionid=ZTESESI123'),
    'document.cookie shim harus berisi sesi ONT: ' + sb2.document.cookie);
  sb2.document.cookie = 'theme=gelap; Path=/';
  assert.ok(sb2.document.cookie.includes('theme=gelap'));
  sb2.window.localStorage.setItem('menu', 'status');
  assert.equal(sb2.window.localStorage.getItem('menu'), 'status');
  assert.equal(sb2.window.localStorage.length, 1);
  sb2.window.sessionStorage.setItem('tab', 'wan');
  assert.equal(sb2.window.sessionStorage.getItem('tab'), 'wan');
  assert.ok(synced.some(([u]) => u === prefix + '/__gobill_cookie__'), 'cookie JS harus sync ke server');
  assert.ok(synced.some(([u]) => u === prefix + '/__gobill_storage__'), 'storage JS harus sync ke server');
  console.log('OK: shim document.cookie/localStorage/sessionStorage in-memory, tidak SecurityError, sync ke server.');

  // --- endpoint sync: cookie/storage JS tersimpan per sesi, ter-seed lagi ---
  for (const [u, body] of synced) {
    const r = await post(u, body, { 'content-type': 'text/plain', origin: 'null' });
    assert.equal(r.status, 204);
  }
  const status2 = await get(prefix + '/status.ghtml');
  const status2Text = await status2.text();
  assert.ok(status2Text.includes('theme=gelap'), 'cookie tulisan JS harus diteruskan ke modem');
  assert.ok(status2Text.includes('sessionid=ZTESESI123'));
  const start2 = await (await get(prefix + '/start.ghtml')).text();
  assert.ok(start2.includes('theme') && start2.includes('gelap'), 'cookie JS ter-seed di halaman berikut');
  assert.ok(start2.includes('menu') && start2.includes('status'), 'storage JS ter-seed di halaman berikut');
  const deniedSync = await remote.proxyRemote(1, null,
    new Request('http://gobill.test/api/remote_proxy/1/__gobill_cookie__',
      { method: 'POST', body: '{"name":"x","value":"y"}' }),
    '/api/remote_proxy/1/__gobill_cookie__');
  assert.equal(deniedSync.status, 403, 'endpoint sync tanpa token harus 403');
  console.log('OK: sync cookie/storage per sesi bekerja, tanpa token tetap 403.');
} finally {
  modem.close();
}
console.log('SEMUA TEST REMOTE PROXY LULUS.');
