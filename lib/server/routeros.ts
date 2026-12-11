// @ts-nocheck
import net from 'node:net';

/**
 * Minimal RouterOS API client (plain login, RouterOS v6.43+ / v7).
 * Implements length-prefixed word protocol. Best-effort for common operations.
 */
export class RouterOSClient {
  constructor({ host, port = 8728, user, password, timeout = 5000 }) {
    this.host = host;
    this.port = Number(port) || 8728;
    this.user = user;
    this.password = password;
    this.timeout = timeout;
    this.socket = null;
    this.connected = false;
    this.buffer = Buffer.alloc(0);
  }

  connect() {
    return new Promise((resolve) => {
      const socket = net.createConnection({ host: this.host, port: this.port });
      this.socket = socket;
      let settled = false;
      const fail = () => { if (settled) return; settled = true; this.disconnect(); resolve(false); };
      socket.setTimeout(this.timeout, fail);
      socket.on('error', fail);
      socket.on('connect', async () => {
        try {
          const resp = await this._talk(['/login', `=name=${this.user}`, `=password=${this.password}`]);
          const last = resp[resp.length - 1] || {};
          // Legacy challenge-response fallback
          if (last.ret) {
            // Not implementing MD5 challenge in this minimal version; most modern ROS accept plain login.
            // If legacy, treat as failure with message.
            this.disconnect();
            settled = true;
            resolve(false);
            return;
          }
          this.connected = !last['!trap'] && !last['!fatal'];
          settled = true;
          resolve(this.connected);
          if (!this.connected) this.disconnect();
        } catch (e) {
          fail();
        }
      });
    });
  }

  disconnect() {
    if (this.socket) {
      try { this.socket.destroy(); } catch {}
      this.socket = null;
    }
    this.connected = false;
  }

  async comm(command, params = {}) {
    if (!this.socket) return [{ '!trap': true, message: 'not connected' }];
    const words = [command];
    for (const [k, v] of Object.entries(params)) {
      if (k.startsWith('?') || k.startsWith('.')) words.push(`${k}=${v}`);
      else words.push(`=${k}=${v}`);
    }
    return this._talk(words);
  }

  _talk(words) {
    return new Promise((resolve, reject) => {
      const socket = this.socket;
      if (!socket) return reject(new Error('not connected'));
      const sentences = [];
      let current = {};
      let done = false;

      const cleanup = () => {
        socket.off('data', onData);
        socket.off('error', onErr);
        socket.off('timeout', onTimeout);
      };
      const onErr = (e) => { if (done) return; done = true; cleanup(); reject(e); };
      const onTimeout = () => { if (done) return; done = true; cleanup(); reject(new Error('timeout')); };
      const onData = (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        try {
          while (true) {
            const word = this._readWord();
            if (word === null) break; // need more data
            if (word === '') {
              // end of sentence
              if (Object.keys(current).length) sentences.push(current);
              const wasEnd = current['!done'] || current['!trap'] || current['!fatal'];
              current = {};
              if (wasEnd) {
                if (!done) { done = true; cleanup(); resolve(sentences); }
                return;
              }
            } else if (word.startsWith('!')) {
              current[word] = true;
            } else if (word.startsWith('=')) {
              const kv = word.slice(1);
              const pos = kv.indexOf('=');
              if (pos >= 0) current[kv.slice(0, pos)] = kv.slice(pos + 1);
              else current[kv] = '';
            } else if (word.startsWith('.')) {
              const pos = word.indexOf('=');
              if (pos >= 0) current[word.slice(0, pos)] = word.slice(pos + 1);
              else current[word] = true;
            }
          }
        } catch (e) {
          if (!done) { done = true; cleanup(); reject(e); }
        }
      };

      socket.on('data', onData);
      socket.on('error', onErr);
      socket.on('timeout', onTimeout);

      try {
        for (const w of words) this._writeWord(w);
        this._writeWord('');
      } catch (e) {
        cleanup();
        reject(e);
      }
    });
  }

  _writeWord(word) {
    const buf = Buffer.from(String(word), 'utf8');
    this._writeLen(buf.length);
    if (buf.length) this.socket.write(buf);
  }

  _writeLen(len) {
    let b;
    if (len < 0x80) b = Buffer.from([len]);
    else if (len < 0x4000) b = Buffer.from([(len >> 8) | 0x80, len & 0xff]);
    else if (len < 0x200000) b = Buffer.from([(len >> 16) | 0xc0, (len >> 8) & 0xff, len & 0xff]);
    else if (len < 0x10000000) b = Buffer.from([(len >> 24) | 0xe0, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff]);
    else b = Buffer.from([0xf0, (len >> 24) & 0xff, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff]);
    this.socket.write(b);
  }

  _readLen() {
    if (this.buffer.length < 1) return { len: null, size: 0 };
    const c = this.buffer[0];
    if ((c & 0x80) === 0x00) return { len: c, size: 1 };
    if ((c & 0xc0) === 0x80) {
      if (this.buffer.length < 2) return { len: null, size: 0 };
      return { len: ((c & 0x3f) << 8) + this.buffer[1], size: 2 };
    }
    if ((c & 0xe0) === 0xc0) {
      if (this.buffer.length < 3) return { len: null, size: 0 };
      return { len: ((c & 0x1f) << 16) + (this.buffer[1] << 8) + this.buffer[2], size: 3 };
    }
    if ((c & 0xf0) === 0xe0) {
      if (this.buffer.length < 4) return { len: null, size: 0 };
      return { len: ((c & 0x0f) << 24) + (this.buffer[1] << 16) + (this.buffer[2] << 8) + this.buffer[3], size: 4 };
    }
    if (this.buffer.length < 5) return { len: null, size: 0 };
    return { len: (this.buffer[1] << 24) + (this.buffer[2] << 16) + (this.buffer[3] << 8) + this.buffer[4], size: 5 };
  }

  _readWord() {
    const { len, size } = this._readLen();
    if (len === null) return null;
    if (this.buffer.length < size + len) return null;
    const word = this.buffer.slice(size, size + len).toString('utf8');
    this.buffer = this.buffer.slice(size + len);
    return word;
  }
}

export async function testMikrotik(router) {
  const api = new RouterOSClient({
    host: router.ip_address,
    port: router.api_port || 8728,
    user: router.api_username,
    password: router.api_password,
    timeout: 5000,
  });
  const ok = await api.connect();
  if (ok) {
    try { await api.comm('/system/identity/print'); } catch {}
    api.disconnect();
  }
  return ok;
}
