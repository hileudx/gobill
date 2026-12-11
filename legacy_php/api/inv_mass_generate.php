<?php
// [AJAX] Buat Tagihan Massal: generate invoice untuk semua pelanggan dalam scope
// yang BELUM punya tagihan pada periode tertentu (mirip perilaku cron_generate_inv).
// POST: periode (YYYY-MM), batas_bayar (YYYY-MM-DD), scope (aktif|isolir|semua), wa (0|1)
ob_start();
header('Content-Type: application/json');
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/auth.php';
require_once __DIR__ . '/../config/wa.php';

function out($d): void {
    ob_clean();
    echo json_encode($d);
    exit;
}

if (!isLoggedIn()) {
    http_response_code(401);
    out(['success' => false, 'message' => 'Sesi habis, silakan login ulang.']);
}
if (!isSuperAdmin()) {
    http_response_code(403);
    out(['success' => false, 'message' => 'Akses ditolak: hanya Super Admin.']);
}

$periode = trim($_POST['periode'] ?? '');
if (!preg_match('/^\d{4}-\d{2}$/', $periode)) {
    out(['success' => false, 'message' => 'Periode tidak valid (format YYYY-MM).']);
}
$batas = trim($_POST['batas_bayar'] ?? '');
if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $batas)) {
    out(['success' => false, 'message' => 'Jatuh tempo tidak valid.']);
}
$scope = in_array($_POST['scope'] ?? 'aktif', ['aktif', 'isolir', 'semua'], true) ? $_POST['scope'] : 'aktif';
$waOn = (int)wa_setting('wa_enabled', 0) === 1;
$waFlag = ((int)($_POST['wa'] ?? 0) === 1) && $waOn;

if ($scope === 'aktif') $in = "('aktif')";
elseif ($scope === 'isolir') $in = "('isolir')";
else $in = "('aktif','isolir')";

// Pelanggan dalam scope yang belum punya tagihan pada periode ini
$stmt = $pdo->query("SELECT c.id, c.nama_pelanggan, c.whatsapp, p.harga
    FROM customers c JOIN packages p ON p.id = c.package_id
    WHERE c.status IN $in
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = c.id AND i.periode_bulan = '$periode')
    ORDER BY c.nama_pelanggan");
$pendaftar = $stmt->fetchAll();

$created = 0; $waOk = 0; $waNo = 0;
$cekN = $pdo->prepare("SELECT id FROM invoices WHERE nomor_tagihan=?");
$ins = $pdo->prepare("INSERT IGNORE INTO invoices (nomor_tagihan, customer_id, periode_bulan, total_tagihan, tanggal_dibuat, batas_bayar, status) VALUES (?,?,?, ?, CURDATE(), ?, 'unpaid')");
$tpl = wa_setting('wa_tpl_tagihan', '') ?: wa_default_tpl('wa_tpl_tagihan');

foreach ($pendaftar as $c) {
    $base = 'INV-' . str_replace('-', '', $periode) . '-' . $c['id'];
    $nomor = $base;
    for ($n = 1; $n < 1000; $n++) {
        $try = ($n === 1) ? $base : $base . '-' . $n;
        $cekN->execute([$try]);
        if (!$cekN->fetch()) { $nomor = $try; break; }
    }
    $ins->execute([$nomor, $c['id'], $periode, (float)$c['harga'], $batas]);
    $created++;
    if ($waFlag) {
        try {
            $target = wa_normalize_phone($c['whatsapp'] ?? '');
            if ($target !== '') {
                $cekQ = $pdo->prepare("SELECT 1 FROM wa_queue WHERE status='pending' AND tipe='tagihan' AND customer_id=? AND pesan LIKE ? LIMIT 1");
                $cekQ->execute([(int)$c['id'], '%' . $nomor . '%']);
                if (!$cekQ->fetch()) {
                    wa_enqueue($target, wa_render($tpl, [
                        'nama' => $c['nama_pelanggan'],
                        'periode' => $periode,
                        'nominal' => wa_rupiah($c['harga']),
                        'nomor' => $nomor,
                        'jatuh_tempo' => $batas,
                    ]), (int)$c['id'], 'tagihan');
                    $waOk++;
                } else $waNo++;
            } else $waNo++;
        } catch (Throwable $e) {
            error_log('inv_mass_generate WA error: ' . $e->getMessage());
        }
    }
}

$waInfo = $waFlag ? ", WA diantrekan: $waOk" . ($waNo ? " (lewati $waNo)" : "") : ($waOn ? ", WA tidak diantrekan" : " (WA nonaktif)");
out([
    'success' => true,
    'message' => "Tagihan massal periode $periode: {$created} tagihan dibuat$waInfo.",
    'created' => $created,
    'wa_queued' => $waOk,
    'wa_skip' => $waNo,
]);
