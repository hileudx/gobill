// Uji unit protokol RouterOS (temuan T4): setelah !trap, client harus tetap
// membaca sampai !done sehingga perintah berikutnya pada koneksi yang sama
// tidak membaca sisa buffer. Memakai mock server TCP yang meniru framing
// kata RouterOS; kode client yang diuji adalah lib/server/routeros.ts asli
// (import db/auth di-stub, tipe TS di-strip Node >= 22.6).
//
// Jalankan: node scripts/test-routeros-trap.mjs
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let src = fs.readFileSync(path.join(repo, 'lib/server/routeros.ts'), 'utf8');
src = src
  .replace("import { decryptRouter } from './auth';", 'const decryptRouter = (r) => r;')
  .replace("import { queryAll } from './db';", 'const queryAll = async () => [];');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gobill-ros-test-'));
const modPath = path.join(tmp, 'routeros.ts');
fs.writeFileSync(modPath, src);
const { RouterOSClient, rosTrap } = await import(pathToFileURL(modPath).href);

// --- framing kata RouterOS (panjang < 0x80 cukup untuk uji ini) ---
function encodeWord(w) {
  const buf = Buffer.from(w, 'utf8');
  assert.ok(buf.length < 0x80);
  return Buffer.concat([Buffer.from([buf.length]), buf]);
}
function encodeSentence(words) {
  return Buffer.concat([...words.map(encodeWord), encodeWord('')]);
}

const server = net.createServer((socket) => {
  let buf = Buffer.alloc(0);
  let words = [];
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (!buf.length) break;
      const len = buf[0];
      if (buf.length < 1 + len) break;
      const word = buf.subarray(1, 1 + len).toString('utf8');
      buf = buf.subarray(1 + len);
      if (word !== '') { words.push(word); continue; }
      // akhir kalimat perintah
      const cmd = words[0];
      const tag = words.find((w) => w.startsWith('.tag='));
      const tagWord = tag ? [tag] : [];
      words = [];
      if (cmd === '/login') {
        socket.write(encodeSentence(['!done', ...tagWord]));
      } else if (cmd === '/ppp/secret/print') {
        // Perintah gagal: !trap lalu !done sebagai kalimat terpisah.
        socket.write(Buffer.concat([
          encodeSentence(['!trap', '=message=no such item', ...tagWord]),
          encodeSentence(['!done', ...tagWord]),
        ]));
      } else if (cmd === '/ppp/active/print') {
        socket.write(Buffer.concat([
          encodeSentence(['!re', '=.id=*1', '=name=pelanggan1', ...tagWord]),
          encodeSentence(['!done', ...tagWord]),
        ]));
      } else {
        socket.write(encodeSentence(['!done', ...tagWord]));
      }
    }
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

try {
  const client = new RouterOSClient('127.0.0.1', port, 'admin', 'secret', 3000);
  assert.equal(await client.connect(), true, 'login mock harus berhasil');

  const trapRows = await client.comm('/ppp/secret/print', { '?name': 'tidakada' }, ['?name']);
  assert.equal(rosTrap(trapRows), 'no such item', 'trap harus terbaca');

  // Inti T4: perintah berikutnya tidak boleh membaca sisa !done perintah
  // sebelumnya (yang akan menghasilkan hasil kosong).
  const active = await client.comm('/ppp/active/print');
  const re = active.find((r) => r['!re']);
  assert.ok(re, 'perintah setelah trap harus mendapat datanya sendiri');
  assert.equal(re.name, 'pelanggan1');

  client.disconnect();
  console.log('OK: !trap diikuti !done tidak menggeser perintah berikutnya.');
} finally {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
