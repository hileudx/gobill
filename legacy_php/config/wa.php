<?php
// Helper WhatsApp Gateway GOWA (aldinokemal/go-whatsapp-web-multidevice).
// Konfigurasi tersimpan di tabel settings: wa_enabled, wa_api_url (base URL,
// mis. http://127.0.0.1:3000), wa_api_token (Basic Auth "user:pass"),
// wa_device_id (opsional, header X-Device-Id), wa_tpl_tagihan, wa_tpl_kwitansi.

function wa_setting(string $key, $default = null) {
    static $cache = null;
    global $pdo;
    if ($cache === null) {
        $cache = [];
        try {
            foreach ($pdo->query("SELECT kunci, nilai FROM settings")->fetchAll() as $r) {
                $cache[$r['kunci']] = $r['nilai'];
            }
        } catch (Throwable $e) { /* tabel belum ada: pakai default */ }
    }
    return $cache[$key] ?? $default;
}

function wa_save(string $key, $value): void {
    global $pdo;
    $pdo->prepare("INSERT INTO settings (kunci, nilai) VALUES (?,?) ON DUPLICATE KEY UPDATE nilai=VALUES(nilai)")
        ->execute([$key, $value]);
}

function wa_default_tpl(string $key): string {
    if ($key === 'wa_tpl_tagihan') {
        return "Halo {nama}, tagihan internet Billing Mikrotik periode {periode} sebesar {nominal} telah terbit (No: {nomor}). Mohon dibayar sebelum {jatuh_tempo}. Terima kasih.";
    }
    if ($key === 'wa_tpl_aktivasi') {
        return "Pelanggan yang terhormat,\nLayanan anda telah di Aktivasi\nNama : *{nama}*\nID : {ppp}\nSelamat menikmati layanan internet kami\nTerimakasih.\n_Pesan Otomatis Sistem_";
    }
    if ($key === 'wa_tpl_reminder') {
        return "⚠️ *PENTING — HARI TERAKHIR* ⚠️\nHalo {nama}, pembayaran internet Billing Mikrotik periode {periode} sebesar *{nominal}* (No: {nomor}) berbatas *{jatuh_tempo}*.\n\nAgar layanan internet Anda tidak terkena ISOLIR, mohon selesaikan pembayaran *HARI INI*.\nRekening Pembayaran BRI 410101033277533\n\nJika sudah dibayar, abaikan pesan ini. Terima kasih.\n_Pesan Otomatis Sistem_";
    }
    return "Terima kasih {nama}, pembayaran {nominal} untuk periode {periode} (No: {nomor}) telah kami terima pada {tanggal_lunas}. Petugas: {admin}.";
}

/** 08xx -> 628xx, +62 -> 62, hanya digit. '' bila tidak valid. */
function wa_normalize_phone(?string $raw): string {
    $d = preg_replace('/\D+/', '', (string)$raw);
    if (str_starts_with($d, '0')) $d = '62' . substr($d, 1);
    if (strlen($d) < 9 || strlen($d) > 16) return '';
    return $d;
}

function wa_render(string $template, array $data): string {
    if (!isset($data['salam'])) $data['salam'] = wa_random_salam();
    foreach ($data as $k => $v) {
        $template = str_replace('{' . $k . '}', (string)$v, $template);
    }
    return $template;
}

function wa_rupiah($n): string {
    return 'Rp ' . number_format((float)$n, 0, ',', '.');
}

/** Terbilang Indonesia. */
function wa_terbilang($n): string {
    $n = (int)floor(abs((float)$n));
    $a = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
    if ($n < 12) return $a[$n];
    if ($n < 20) return wa_terbilang($n - 10) . ' belas';
    if ($n < 100) return wa_terbilang(intdiv($n, 10)) . ' puluh ' . wa_terbilang($n % 10);
    if ($n < 200) return 'seratus ' . wa_terbilang($n - 100);
    if ($n < 1000) return wa_terbilang(intdiv($n, 100)) . ' ratus ' . wa_terbilang($n % 100);
    if ($n < 2000) return 'seribu ' . wa_terbilang($n - 1000);
    if ($n < 1000000) return wa_terbilang(intdiv($n, 1000)) . ' ribu ' . wa_terbilang($n % 1000);
    if ($n < 1000000000) return wa_terbilang(intdiv($n, 1000000)) . ' juta ' . wa_terbilang($n % 1000000);
    return wa_terbilang(intdiv($n, 1000000000)) . ' milyar ' . wa_terbilang($n % 1000000000);
}

/** Ambil salam acak dari daftar (variasi pesan anti-spam). */
function wa_random_salam(): string {
    $list = array_filter(array_map('trim', explode("\n", str_replace(',', "\n", (string)wa_setting('wa_salam_list', "Halo\nHai\nAssalamualaikum")))));
    if (!$list) $list = ['Halo'];
    return $list[array_rand($list)];
}

/** Masukkan pesan ke antrean (diproses cron dengan jeda + jam wajar). */
function wa_enqueue(string $target, string $message, $customerId = null, string $tipe = 'tagihan'): void {
    global $pdo;
    try {
        $pdo->prepare("INSERT INTO wa_queue (customer_id, tipe, target, pesan) VALUES (?,?,?,?)")
            ->execute([$customerId, $tipe, $target, $message]);
    } catch (Throwable $e) {
        error_log('Billing wa_enqueue gagal: ' . $e->getMessage());
    }
}

/** Cek jam kirim wajar (default 07:00-21:00). */
function wa_in_window(): bool {
    $mulai = (string)wa_setting('wa_jam_mulai', '07:00');
    $selesai = (string)wa_setting('wa_jam_selesai', '21:00');
    $now = date('H:i');
    return ($now >= $mulai && $now <= $selesai);
}

/**
 * Proses antrean: hormati jam kirim, batasi jumlah per jalan,
 * beri jeda + acak antar pesan agar tidak terdeteksi spam.
 */
function wa_process_queue(): array {
    $done = ['sent' => 0, 'failed' => 0, 'skipped_window' => false];
    if ((int)wa_setting('wa_enabled', 0) !== 1) return $done;
    if (!wa_in_window()) {
        $done['skipped_window'] = true;
        return $done;
    }
    $max = max(1, (int)wa_setting('wa_max_per_run', 20));
    $delay = max(0, (int)wa_setting('wa_delay_detik', 15));
    $jitter = max(0, (int)wa_setting('wa_jitter_detik', 10));
    global $pdo;
    $stmt = $pdo->prepare("SELECT * FROM wa_queue WHERE status='pending' AND scheduled_at <= NOW() ORDER BY id ASC LIMIT $max");
    $stmt->execute();
    $items = $stmt->fetchAll();
    $first = true;
    foreach ($items as $it) {
        if (!$first && ($delay > 0 || $jitter > 0)) {
            sleep($delay + ($jitter > 0 ? random_int(0, $jitter) : 0));
        }
        $first = false;
        $r = wa_send($it['target'], $it['pesan'], $it['customer_id'], $it['tipe']);
        if ($r['ok']) {
            $pdo->prepare("UPDATE wa_queue SET status='sent', sent_at=NOW(), respon=? WHERE id=?")
                ->execute(['OK', $it['id']]);
            $done['sent']++;
        } else {
            $att = (int)$it['attempts'] + 1;
            if ($att >= 3) {
                $pdo->prepare("UPDATE wa_queue SET status='failed', attempts=?, respon=? WHERE id=?")
                    ->execute([$att, mb_substr($r['message'], 0, 500), $it['id']]);
                $done['failed']++;
            } else {
                $pdo->prepare("UPDATE wa_queue SET attempts=?, scheduled_at=DATE_ADD(NOW(), INTERVAL 15 MINUTE), respon=? WHERE id=?")
                    ->execute([$att, mb_substr($r['message'], 0, 500), $it['id']]);
            }
        }
    }
    return $done;
}

/**
 * Kirim pesan WA via GOWA.
 * - Teks: POST {base}/send/message JSON {phone, message}
 * - Gambar (kwitansi): POST {base}/send/image multipart {phone, caption, image_url}
 *   GOWA yang mengunduh image_url, jadi wa_public_base wajib publik.
 * Selalu mencatat ke wa_logs. Return ['ok'=>bool,'skipped'=>bool,'message'=>string].
 */
function wa_gowa_base(): string {
    return rtrim(trim((string)wa_setting('wa_api_url', '')), '/');
}

/** Bangun header auth GOWA: Basic Auth "user:pass" -> "Basic base64". Kosong bila tanpa auth. */
function wa_gowa_auth_header(): ?string {
    $token = trim((string)wa_setting('wa_api_token', ''));
    if ($token === '') return null;
    if (stripos($token, 'basic ') === 0) return $token;
    if (strpos($token, ':') !== false) return 'Basic ' . base64_encode($token);
    // Toleransi: user menempel base64 langsung
    return 'Basic ' . $token;
}

function wa_gowa_headers(bool $isMultipart = false): array {
    $h = [];
    if (!$isMultipart) $h[] = 'Content-Type: application/json';
    if ($auth = wa_gowa_auth_header()) $h[] = 'Authorization: ' . $auth;
    if ($dev = trim((string)wa_setting('wa_device_id', ''))) $h[] = 'X-Device-Id: ' . $dev;
    return $h;
}

/** Mulai login QR GOWA: GET {base}/app/login. Return ['ok'=>bool,'message'=>string,'data'=>array]. */
function wa_gowa_qr_login(): array {
    $base = wa_gowa_base();
    if ($base === '') return ['ok' => false, 'message' => 'Base URL GOWA belum diisi.', 'data' => []];
    $ch = curl_init($base . '/app/login');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_HTTPHEADER => wa_gowa_headers(),
    ]);
    $resp = curl_exec($ch);
    $err = curl_error($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($resp === false) return ['ok' => false, 'message' => 'Gagal konek GOWA: ' . $err, 'data' => []];
    $j = json_decode((string)$resp, true);
    if ($code < 200 || $code >= 300) {
        return ['ok' => false, 'message' => 'GOWA HTTP ' . $code . ': ' . ($j['message'] ?? substr((string)$resp, 0, 200)), 'data' => []];
    }
    $results = is_array($j['results'] ?? null) ? $j['results'] : [];
    $qrLink = $results['qr_link'] ?? $results['qrLink'] ?? null;
    if (!is_string($qrLink) || $qrLink === '') {
        return ['ok' => false, 'message' => 'GOWA tidak mengembalikan qr_link. Respons: ' . substr((string)$resp, 0, 200), 'data' => $results];
    }
    $data = [
        'device_id' => $results['device_id'] ?? trim((string)wa_setting('wa_device_id', '')),
        'qr_link' => $qrLink,
        'qr_duration' => (int)($results['qr_duration'] ?? $results['qrDuration'] ?? 0),
    ];
    return ['ok' => true, 'message' => 'QR login dibuat.', 'data' => $data, 'raw' => (string)$resp, 'http' => $code];
}

/** Cek status koneksi GOWA: GET {base}/app/status. Return ['ok'=>bool,'message'=>string,'data'=>array]. */
function wa_gowa_status(): array {
    $base = wa_gowa_base();
    if ($base === '') return ['ok' => false, 'message' => 'Base URL GOWA belum diisi.', 'data' => []];
    $ch = curl_init($base . '/app/status');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => wa_gowa_headers(),
    ]);
    $resp = curl_exec($ch);
    $err = curl_error($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($resp === false) return ['ok' => false, 'message' => 'Gagal konek GOWA: ' . $err, 'data' => []];
    $j = json_decode((string)$resp, true);
    $res = is_array($j['results'] ?? null) ? $j['results'] : [];
    $connected = !empty($res['is_connected']) && !empty($res['is_logged_in']);
    $ok = ($code >= 200 && $code < 300) && $connected;
    $msg = $ok ? 'GOWA terhubung (' . ($res['device_id'] ?? $res['jid'] ?? 'default device') . ').'
        : 'GOWA HTTP ' . $code . ': ' . ($j['message'] ?? substr((string)$resp, 0, 200));
    return ['ok' => $ok, 'message' => $msg, 'data' => $res, 'raw' => (string)$resp, 'http' => $code];
}

function wa_send(string $target, string $message, $customerId = null, string $tipe = 'tagihan', ?string $mediaUrl = null, ?string $mediaName = null): array {
    global $pdo;
    $log = function (string $status, string $respon) use ($pdo, $customerId, $tipe, $target, $message) {
        try {
            $pdo->prepare("INSERT INTO wa_logs (customer_id, tipe, target, pesan, status, respon) VALUES (?,?,?,?,?,?)")
                ->execute([$customerId, $tipe, $target, $message, $status, mb_substr($respon, 0, 2000)]);
        } catch (Throwable $e) {}
    };
    if ((int)wa_setting('wa_enabled', 0) !== 1) {
        return ['ok' => false, 'skipped' => true, 'message' => 'WA gateway nonaktif. Centang "Aktifkan" lalu klik Simpan.'];
    }
    $base = wa_gowa_base();
    if ($base === '') {
        $log('gagal', 'konfigurasi base URL GOWA kosong');
        return ['ok' => false, 'skipped' => true, 'message' => 'Base URL GOWA belum dikonfigurasi (mis. http://127.0.0.1:3000).'];
    }
    if ($target === '' || $message === '') {
        $log('gagal', 'target/pesan kosong');
        return ['ok' => false, 'skipped' => false, 'message' => 'Nomor tujuan / pesan kosong.'];
    }
    if ($mediaUrl) {
        // Kwitansi gambar: POST /send/image (multipart: phone, caption, image_url)
        $ch = curl_init($base . '/send/image');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_TIMEOUT => 25,
            CURLOPT_HTTPHEADER => wa_gowa_headers(true),
            CURLOPT_POSTFIELDS => ['phone' => $target, 'caption' => $message, 'image_url' => $mediaUrl],
        ]);
    } else {
        // Teks: POST /send/message JSON {phone, message}
        $ch = curl_init($base . '/send/message');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_HTTPHEADER => wa_gowa_headers(),
            CURLOPT_POSTFIELDS => json_encode(['phone' => $target, 'message' => $message]),
        ]);
    }
    $resp = curl_exec($ch);
    $err = curl_error($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($resp === false) {
        $log('gagal', 'curl: ' . $err);
        return ['ok' => false, 'skipped' => false, 'message' => 'Gagal konek GOWA: ' . $err];
    }
    $j = json_decode((string)$resp, true);
    // GOWA sukses: HTTP 2xx + code=SUCCESS.
    $codeStr = strtoupper((string)($j['code'] ?? ''));
    if ($codeStr !== '') {
        $ok = ($code >= 200 && $code < 300) && in_array($codeStr, ['SUCCESS', '200', 'OK'], true);
    } else {
        $ok = ($code >= 200 && $code < 300) && is_array($j);
    }
    $errMsg = (!$ok && is_array($j) && isset($j['message'])) ? ' ' . substr((string)$j['message'], 0, 200) : '';
    $log($ok ? 'terkirim' : 'gagal', "HTTP $code: " . (string)$resp);
    return ['ok' => $ok, 'skipped' => false, 'message' => $ok ? 'Pesan WA terkirim via GOWA.' : 'GOWA menolak (HTTP ' . $code . ').' . $errMsg];
}

/**
 * Render kwitansi menjadi gambar PNG (logo + detail + cap LUNAS).
 * $data: nomor, tanggal_lunas, nama, periode, nominal(float), admin.
 * Return ['path'=>lokal, 'url'=>publik, 'file'=>nama] atau false bila gagal.
 * Butuh setting wa_public_base (URL publik aplikasi, mis. https://tagihan.domain.com).
 */
function wa_kwitansi_image(array $data) {
    if (!function_exists('imagecreatetruecolor')) return false;
    $base = rtrim((string)wa_setting('wa_public_base', ''), '/');
    if ($base === '') return false;

    $W = 800;
    $font = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
    $fontB = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
    if (!file_exists($font) || !file_exists($fontB)) return false;

    $nominal = wa_rupiah($data['nominal'] ?? 0);
    $terbilang = trim(preg_replace('/\s+/', ' ', wa_terbilang($data['nominal'] ?? 0))) . ' rupiah';
    $rows = [
        ['No. Kwitansi', $data['nomor'] ?? '-'],
        ['Tanggal', $data['tanggal_lunas'] ?? '-'],
        ['Diterima dari', $data['nama'] ?? '-'],
        ['Periode', $data['periode'] ?? '-'],
        ['Jumlah', $nominal],
        ['Terbilang', $terbilang],
        ['Petugas', $data['admin'] ?? '-'],
    ];

    // Bungkus teks panjang (terbilang) agar muat
    $lines = [];
    foreach ($rows as [$label, $val]) {
        $wrapped = [[]];
        foreach (explode(' ', (string)$val) as $word) {
            $cur = implode(' ', end($wrapped));
            $box = imagettfbbox(15, 0, $font, trim($cur . ' ' . $word));
            if (($box[2] - $box[0]) > 480 && trim($cur) !== '') {
                $wrapped[] = [$word];
            } else {
                $wrapped[count($wrapped) - 1][] = $word;
            }
        }
        foreach ($wrapped as $i => $wl) {
            $lines[] = [$i === 0 ? $label : '', implode(' ', $wl)];
        }
    }

    $headerH = 250;
    $rowH = 34;
    $H = $headerH + 70 + count($lines) * $rowH + 170;
    $img = imagecreatetruecolor($W, $H);
    $white = imagecolorallocate($img, 255, 255, 255);
    $black = imagecolorallocate($img, 0, 0, 0);
    $gray = imagecolorallocate($img, 90, 90, 90);
    $red = imagecolorallocate($img, 200, 30, 30);
    imagefilledrectangle($img, 0, 0, $W, $H, $white);
    // Header hitam + logo (logo berlatar hitam jadi menyatu)
    imagefilledrectangle($img, 0, 0, $W, 190, $black);
    $logoPath = __DIR__ . '/../assets/img/logo.png';
    if (file_exists($logoPath) && ($logo = @imagecreatefrompng($logoPath))) {
        $lw = imagesx($logo);
        $lh = imagesy($logo);
        $nw = 300;
        $nh = (int)($lh * ($nw / max(1, $lw)));
        $dx = (int)(($W - $nw) / 2);
        imagecopyresampled($img, $logo, $dx, 15, 0, 0, $nw, $nh, $lw, $lh);
        imagedestroy($logo);
    }
    imagettftext($img, 22, 0, (int)(($W - 360) / 2), 228, $black, $fontB, 'KWITANSI PEMBAYARAN');

    $y = $headerH + 60;
    foreach ($lines as [$label, $val]) {
        if ($label !== '') imagettftext($img, 15, 0, 40, $y, $gray, $font, $label);
        imagettftext($img, 15, 0, 230, $y, $black, $label !== '' && in_array($label, ['No. Kwitansi', 'Diterima dari', 'Jumlah'], true) ? $fontB : $font, $val);
        $y += $rowH;
    }

    // Tanda tangan + cap LUNAS miring
    imagettftext($img, 15, 0, 60, $y + 30, $black, $font, 'Penerima,');
    imagettftext($img, 15, 0, 60, $y + 110, $black, $font, '(' . ($data['admin'] ?? '-') . ')');
    $stamp = imagecreatetruecolor(220, 80);
    $sBg = imagecolorallocate($stamp, 255, 255, 255);
    $sRed = imagecolorallocate($stamp, 200, 30, 30);
    imagefilledrectangle($stamp, 0, 0, 220, 80, $sBg);
    imagerectangle($stamp, 4, 4, 215, 75, $sRed);
    imagerectangle($stamp, 8, 8, 211, 71, $sRed);
    imagettftext($stamp, 30, 0, 48, 55, $sRed, $fontB, 'LUNAS');
    $rot = imagerotate($stamp, 8, $sBg);
    imagecopymerge($img, $rot, $W - 270, $y - 10, 0, 0, imagesx($rot), imagesy($rot), 100);
    imagedestroy($stamp);
    imagedestroy($rot);

    $dir = __DIR__ . '/../assets/kwitansi';
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    $file = 'kwitansi-' . preg_replace('/[^A-Za-z0-9-]+/', '-', (string)($data['nomor'] ?? 'x')) . '.png';
    $path = $dir . '/' . $file;
    imagepng($img, $path);
    imagedestroy($img);
    return ['path' => $path, 'url' => $base . '/assets/kwitansi/' . $file, 'file' => $file];
}
