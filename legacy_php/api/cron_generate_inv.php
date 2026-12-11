<?php
// [CRON] Script harian buat generate tagihan (tanggal 1)
// Jalankan: 0 0 1 * * /usr/bin/php /www/wwwroot/belling/api/cron_generate_inv.php
// CLI ONLY agar tidak bisa dipicu lewat browser.
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die('CLI only');
}
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/wa.php';

$period = date('Y-m'); // periode berjalan, mis. 2026-11
$dueDate = date('Y-m-11'); // jatuh tempo tiap tanggal 11
$waOn = (int)wa_setting('wa_enabled', 0) === 1;

// Ambil pelanggan aktif
$customers = $pdo->query("SELECT c.id, c.nama_pelanggan, c.whatsapp, p.harga FROM customers c JOIN packages p ON p.id = c.package_id WHERE c.status IN ('aktif','isolir')")->fetchAll();

$count = 0;
$waOk = 0;
foreach ($customers as $c) {
    // Cek duplikat periode
    $cek = $pdo->prepare("SELECT id FROM invoices WHERE customer_id=? AND periode_bulan=?");
    $cek->execute([$c['id'], $period]);
    if ($cek->fetch()) continue;
    $nomor = 'INV-' . str_replace('-', '', $period) . '-' . $c['id'];
    $ins = $pdo->prepare("INSERT IGNORE INTO invoices (nomor_tagihan, customer_id, periode_bulan, total_tagihan, tanggal_dibuat, batas_bayar, status) VALUES (?,?,?, ?, CURDATE(), ?, 'unpaid')");
    $ins->execute([$nomor, $c['id'], $period, $c['harga'], $dueDate]);
    $count++;
    // Masukkan tagihan ke antrean WA hanya bila gateway WA aktif.
    // Kalau WA nonaktif, jangan menumpuk antrean pesan basi.
    if ($waOn) {
        try {
            $target = wa_normalize_phone($c['whatsapp'] ?? '');
            if ($target !== '') {
                $tpl = wa_setting('wa_tpl_tagihan', '') ?: wa_default_tpl('wa_tpl_tagihan');
                wa_enqueue($target, wa_render($tpl, [
                    'nama' => $c['nama_pelanggan'],
                    'periode' => $period,
                    'nominal' => wa_rupiah($c['harga']),
                    'nomor' => $nomor,
                    'jatuh_tempo' => $dueDate,
                ]), (int)$c['id'], 'tagihan');
                $waOk++;
            }
        } catch (Throwable $e) {
            error_log('Billing cron_generate WA error: ' . $e->getMessage());
        }
    }
}

$waInfo = $waOn ? "$waOk WA diantrekan" : "WA nonaktif (tidak ada antrean)";
echo date('[Y-m-d H:i:s]') . " Generate invoice $period: $count tagihan dibuat, $waInfo.\n";
