<?php
/**
 * RouterOS API - Class helper standar MikroTik.
 * Protokol API: setiap kalimat (sentence) = deretan kata ber-length-prefix
 * diakhiri kata kosong. Balasan dibaca sampai kalimat !done / !trap / !fatal.
 */
class RouterosAPI {
    public $debug = false;
    private $socket = null;
    private $connected = false;

    public function connect(string $ip, string $user, string $pass, int $port = 8728, int $timeout = 5): bool {
        $this->disconnect();
        $this->socket = @fsockopen($ip, $port, $errno, $errstr, $timeout);
        if (!$this->socket) {
            if ($this->debug) error_log("RouterOS API: fsockopen gagal: $errstr ($errno)");
            return false;
        }
        stream_set_timeout($this->socket, $timeout);
        try {
            // Coba login plain dulu (RouterOS 6.43+ / v7 pada umumnya).
            $this->writeWord('/login');
            $this->writeWord('=name=' . $user);
            $this->writeWord('=password=' . $pass);
            $this->writeWord('');
            $resp = $this->readResponse();
            $last = end($resp);
            if (is_array($last) && isset($last['!done']) && !isset($last['!trap']) && !isset($last['!fatal']) && count($resp) === 1) {
                $this->connected = true;
                return true;
            }
            // Indikasi legacy (balasan !done + =ret=): pakai challenge-response.
            $ret = is_array($last) ? ($last['ret'] ?? null) : null;
            if ($ret === null) {
                foreach ($resp as $s) {
                    if (isset($s['ret'])) { $ret = $s['ret']; break; }
                }
            }
            if ($ret !== null) {
                $md = md5(chr(0) . $pass . pack('H*', (string)$ret));
                $this->writeWord('/login');
                $this->writeWord('=name=' . $user);
                $this->writeWord('=response=00' . $md);
                $this->writeWord('');
                $resp2 = $this->readResponse();
                $last2 = end($resp2);
                $this->connected = is_array($last2) && isset($last2['!done']) && !isset($last2['!trap']) && !isset($last2['!fatal']);
                if (!$this->connected) $this->disconnect();
                return $this->connected;
            }
            $this->disconnect();
            return false;
        } catch (Throwable $e) {
            if ($this->debug) error_log('RouterOS API connect error: ' . $e->getMessage());
            $this->disconnect();
            return false;
        }
    }

    /**
     * Kirim perintah. Kunci berawalan '?' (query) atau '.' (.id/.tag)
     * dikirim apa adanya tanpa prefix '='.
     * Contoh: comm('/ppp/secret/print', ['?name' => 'user1'])
     */
    public function comm(string $command, array $params = []): array {
        if (!$this->socket) return [['!trap' => true, 'message' => 'not connected']];
        $this->writeWord($command);
        foreach ($params as $k => $v) {
            $k = (string)$k;
            if (str_starts_with($k, '?') || str_starts_with($k, '.')) {
                $this->writeWord($k . '=' . $v);
            } else {
                $this->writeWord('=' . $k . '=' . $v);
            }
        }
        $this->writeWord('');
        return $this->readResponse();
    }

    public function disconnect(): void {
        if ($this->socket) {
            fclose($this->socket);
            $this->socket = null;
        }
        $this->connected = false;
    }

    private function writeWord(string $word): void {
        $len = strlen($word);
        $this->writeLen($len);
        if ($len > 0) fwrite($this->socket, $word);
    }

    private function writeLen(int $len): void {
        if ($len < 0x80) {
            fwrite($this->socket, chr($len));
        } elseif ($len < 0x4000) {
            fwrite($this->socket, chr(($len >> 8) | 0x80) . chr($len & 0xFF));
        } elseif ($len < 0x200000) {
            fwrite($this->socket, chr(($len >> 16) | 0xC0) . chr(($len >> 8) & 0xFF) . chr($len & 0xFF));
        } else {
            fwrite($this->socket, chr(0xE0) . chr(($len >> 24) & 0xFF) . chr(($len >> 16) & 0xFF) . chr(($len >> 8) & 0xFF) . chr($len & 0xFF));
        }
    }

    /** Baca tepat $n byte, throw jika koneksi putus/timeout. */
    private function readBytes(int $n): string {
        $data = '';
        while (strlen($data) < $n) {
            $chunk = @fread($this->socket, $n - strlen($data));
            if ($chunk === false || $chunk === '') {
                $meta = @stream_get_meta_data($this->socket);
                $why = (!empty($meta['timed_out'])) ? 'timeout' : 'terputus';
                throw new RuntimeException("Koneksi MikroTik $why saat membaca balasan.");
            }
            $data .= $chunk;
        }
        return $data;
    }

    private function readLen(): int {
        $c = ord($this->readBytes(1));
        if (($c & 0x80) === 0x00) return $c;
        if (($c & 0xC0) === 0x80) return (($c & 0x3F) << 8) + ord($this->readBytes(1));
        if (($c & 0xE0) === 0xC0) return (($c & 0x1F) << 16) + (ord($this->readBytes(1)) << 8) + ord($this->readBytes(1));
        $b = $this->readBytes(4);
        return (ord($b[0]) << 24) + (ord($b[1]) << 16) + (ord($b[2]) << 8) + ord($b[3]);
    }

    /**
     * Baca balasan penuh: kumpulkan kalimat sampai !done / !trap / !fatal.
     * Tiap entri = satu kalimat asosiatif; !re = satu baris data.
     */
    private function readResponse(): array {
        $result = [];
        while (true) {
            $sentence = [];
            while (true) {
                $len = $this->readLen();
                if ($len === 0) break; // akhir kalimat
                $word = $this->readBytes($len);
                if ($word === '!re' || $word === '!done' || $word === '!trap' || $word === '!fatal' || $word === '!empty') {
                    $sentence[$word] = true;
                } elseif (str_starts_with($word, '=') || (str_starts_with($word, '.') && str_contains($word, '='))) {
                    // =nama=nilai atau .id=*1 / .tag=...
                    $kv = substr($word, 1);
                    $pos = strpos($kv, '=');
                    if ($pos !== false) {
                        $key = substr($kv, 0, $pos);
                        if (str_starts_with($word, '.')) $key = '.' . $key;
                        $sentence[$key] = substr($kv, $pos + 1);
                    }
                } elseif (str_starts_with($word, '.')) {
                    $sentence[$word] = true;
                }
            }
            if (!empty($sentence)) {
                $result[] = $sentence;
                if (isset($sentence['!done']) || isset($sentence['!trap']) || isset($sentence['!fatal'])) {
                    break;
                }
            }
            // kalimat kosong (tak seharusnya ada) diabaikan, lanjut baca
        }
        return $result;
    }

    public function isConnected(): bool {
        return $this->connected;
    }
}
