// Uji remote modem DIRECT (lib/server/remote.ts asli, db/routeros
// di-stub): startRemote selalu memasang NAT BILLING-REMOTE tanpa
// src-address dan mengembalikan URL http://<ip MikroTik>:<port>/,
// lock bentrok ditolak, release & kedaluwarsa mematikan NAT, port
// berbahaya ditolak, hostname router dipakai apa adanya.
// Jalankan: node scripts/test-remote-direct.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let src = fs.readFileSync(path.join(repo, 'lib/server/remote.ts'), 'utf8');

// Stub: router 1 = IP publik, 2 = hostname, 3 = port berbahaya (22).
// RouterOS stub mencatat semua panggilan dan memelihara daftar rule NAT.
const stub = `
const __routers = {
  1: { id: 1, ip_address: '103.10.20.30', remote_port: 18080 },
  2: { id: 2, ip_address: 'mikrotik.example.net', remote_port: 19090 },
  3: { id: 3, ip_address: '103.10.20.31', remote_port: 22 },
};
const queryAll = async () => Object.values(__routers);
const queryOne = async (sql, params) => __routers[params[0]] || null;
const __nat = { rules: [{ '.id': '*OLD', comment: 'BILLING-REMOTE', disabled: 'no', 'src-address': '10.0.0.5' }], calls: [] };
globalThis.__nat = __nat;
const rosTrap = (rows) => (rows || []).find(r => r && r.__trap)?.__trap || '';
const routerOS = (router) => ({
  connect: async () => true,
  disconnect: () => {},
  comm: async (cmd, params, keys) => {
    __nat.calls.push({ cmd, params, keys });
    if (cmd === '/ip/firewall/nat/print') return __nat.rules.map(r => ({ ...r }));
    if (cmd === '/ip/firewall/nat/add') {
      __nat.rules.push({ '.id': '*NEW' + __nat.rules.length, comment: params.comment, disabled: 'no', ...params });
      return [{}];
    }
    return [{}];
  },
  talk: async (words) => {
    __nat.calls.push({ talk: words });
    const id = (words.find(w => w.startsWith('=.id=')) || '').slice(5);
    if (words[0] === '/ip/firewall/nat/remove')
      __nat.rules = __nat.rules.filter(r => r['.id'] !== id);
    if (words[0] === '/ip/firewall/nat/set') {
      const rule = __nat.rules.find(r => r['.id'] === id);
      if (rule && words.includes('=disabled=yes')) rule.disabled = 'yes';
    }
    return [{}];
  },
});
`;
src = src
  .replace("import { queryAll, queryOne } from './db';", stub)
  .replace("import { routerOS, rosTrap } from './routeros';", '')
  .replace("import type { SessionUser } from './auth';", 'type SessionUser = any;');
assert.ok(!src.includes("from './db'") && !src.includes("from './routeros'"), 'stub terpasang');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gobill-remote-direct-test-'));
const modPath = path.join(tmp, 'remote.ts');
fs.writeFileSync(modPath, src);
const remote = await import(pathToFileURL(modPath).href);
const nat = globalThis.__nat;
const user = { username: 'operator', role: 'admin' };
const other = { username: 'operator2', role: 'admin' };

// --- start: URL direct + NAT tanpa src-address, rule lama dibersihkan ---
const started = await remote.startRemote(1, 'pelanggan1', '10.5.0.128', user);
assert.equal(started.success, true);
assert.equal(started.url, 'http://103.10.20.30:18080/');
assert.equal(started.nat, true);
assert.match(started.message, /terbuka ke modem pelanggan/);
const add = nat.calls.find(c => c.cmd === '/ip/firewall/nat/add');
assert.ok(add, 'NAT add dipanggil');
assert.equal(add.params['dst-port'], '18080');
assert.equal(add.params['to-addresses'], '10.5.0.128');
assert.equal(add.params['to-ports'], '80');
assert.equal(add.params.comment, 'BILLING-REMOTE');
assert.ok(!('src-address' in add.params), 'tanpa src-address');
assert.ok(!nat.rules.some(r => r['.id'] === '*OLD'), 'rule lama (era proxy, ada src-address) dihapus');

// --- lock bentrok: user lain & pelanggan lain ditolak ---
const conflictUser = await remote.startRemote(1, 'pelanggan1', '10.5.0.128', other);
assert.equal(conflictUser.success, false);
assert.equal(conflictUser.locked, true);
const conflictCust = await remote.startRemote(1, 'pelanggan2', '10.5.0.129', user);
assert.equal(conflictCust.success, false);

// --- pemilik membuka lagi: URL sama, sesi diperpanjang ---
const reopened = await remote.startRemote(1, 'pelanggan1', '10.5.0.128', user);
assert.equal(reopened.success, true);
assert.equal(reopened.url, 'http://103.10.20.30:18080/');

// --- release oleh bukan pemilik ditolak; oleh pemilik mematikan NAT ---
const releaseOther = await remote.releaseRemote(1, other);
assert.equal(releaseOther.success, false);
const released = await remote.releaseRemote(1, user);
assert.equal(released.success, true);
assert.ok(nat.rules.every(r => r.disabled === 'yes'), 'semua rule BILLING-REMOTE mati setelah release');

// --- hostname router dipakai apa adanya di URL ---
const byHost = await remote.startRemote(2, 'pelanggan3', '10.5.1.10', user);
assert.equal(byHost.url, 'http://mikrotik.example.net:19090/');
await remote.releaseRemote(2, user);

// --- kedaluwarsa: timer mematikan NAT tanpa release ---
const again = await remote.startRemote(1, 'pelanggan1', '10.5.0.128', user);
assert.equal(again.success, true);
assert.ok(nat.rules.some(r => r.disabled === 'no'), 'rule aktif sebelum kedaluwarsa');
assert.equal(remote.__expireRemoteLockForTest(1), true);
await new Promise(r => setTimeout(r, 50));
assert.ok(nat.rules.every(r => r.disabled === 'yes'), 'NAT mati saat sesi kedaluwarsa');

// --- port berbahaya tetap ditolak, NAT tidak disentuh ---
const callsBefore = nat.calls.length;
await assert.rejects(
  () => remote.startRemote(3, 'pelanggan4', '10.5.2.10', user),
  /tidak aman dipakai/);
assert.equal(nat.calls.length, callsBefore, 'port 22 ditolak sebelum menyentuh NAT');
assert.match(remote.remotePortError(8291), /ditolak/);
assert.equal(remote.remotePortError(18080), '');

console.log('test-remote-direct: OK');
