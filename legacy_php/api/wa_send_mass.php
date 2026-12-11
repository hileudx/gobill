<?php
// [AJAX] Antrekan WA untuk semua tagihan BELUM LUNAS pada periode tertentu.
// Kirim TIDAK langsung: pesan masuk ke wa_queue dan diproses bertahap (anti-blokir).
// POST: periode (YYYY-MM), scope (aktif|isolir|semua)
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
$scope = in_array($_POST['scope'] ?? 'semua', ['aktif', 'isolir', 'semua'], true) ? $_POST['scope'] : 'semua';

if ($scope === 'aktif') $in = "('aktif')";
elseif ($scope === 'isolir') $in = "('isolir')";
else $in = "('aktif','isolir')";

$rows = $pdo->query("SELECT i.id, i.nomor_tagihan, i.periode_bulan, i.total_tagihan, i.batas_bayar,
        i.customer_id, c.nama_pelanggan, c.whatsapp
    FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.periode_bulan = '$periode' AND i.status NOT IN ('paid','lunas') AND c.status IN $in
    ORDER BY c.nama_pelanggan")->fetchAll();

$queued = 0; $skipNoWa = 0; $skipDup = 0;
$cekQ = $pdo->prepare("SELECT 1 FROM wa_queue WHERE status='pending' AND tipe='tagihan' AND customer_id=? AND pesan LIKE ? LIMIT 1");
$tpl = wa_setting('wa_tpl_tagihan', '') ?: wa_default_tpl('wa_tpl_tagihan');

foreach ($rows as $inv) {
    $target = wa_normalize_phone($inv['whatsapp'] ?? '');
    if ($target === '') { $skipNoWa++; continue; }
    $cekQ->execute([(int)$inv['customer_id'], '%' . $inv['nomor_tagihan'] . '%']);
    if ($cekQ->fetch()) { $skipDup++; continue; }
    wa_enqueue($target, wa_render($tpl, [
        'nama' => $inv['nama_pelanggan'],
        'periode' => $inv['periode_bulan'],
        'nominal' => wa_rupiah($inv['total_tagihan']),
        'nomor' => $inv['nomor_tagihan'],
        'jatuh_tempo' => $inv['batas_bayar'],
    ]), (int)$inv['customer_id'], 'tagihan');
    $queued++;
}

$waOn = (int)wa_setting('wa_enabled', 0) === 1;
$msg = "Antrean WA periode $periode: $queued pesan dimasukkan"
    . ($skipDup ? ", $skipDup sudah ada di antrean" : "")
    . ($skipNoWa ? ", $skipNoWa tanpa nomor WA valid" : "") . ".";
if (!$waOn) $msg .= ' Catatan: gateway WhatsApp sedang NONAKTIF, pesan baru terkirim setelah WA diaktifkan kembali.';

out([
    'success' => true,
    'message' => $msg,
    'queued' => $queued,
    'skip_dup' => $skipDup,
    'skip_no_wa' => $skipNoWa,
    'invoiced' => count($rows),
    'wa_enabled' => $waOn,
]);
