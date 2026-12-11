<?php
// [AJAX] Reminder WA "hari terakhir tagihan" — dipicu MANUAL lewat menu Reminder WA (bukan cronjob).
// Pesan masuk ke wa_queue (anti-blokir) untuk semua tagihan BELUM LUNAS yang jatuh tempo
// H hari ke depan (H=0 berarti hari ini). Skip: nomor WA tidak valid & pesan yang sudah pending.
// POST: hari (0-7), periode (YYYY-MM, opsional untuk filter tambahan)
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

$hari = max(0, min(60, (int)($_POST['hari'] ?? 0)));
$periode = trim($_POST['periode'] ?? '');
if ($periode !== '' && !preg_match('/^\d{4}-\d{2}$/', $periode)) {
    out(['success' => false, 'message' => 'Periode tidak valid.']);
}

$sql = "SELECT i.nomor_tagihan, i.periode_bulan, i.total_tagihan, i.batas_bayar, i.customer_id,
        c.nama_pelanggan, c.whatsapp
    FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.status NOT IN ('paid','lunas') AND i.batas_bayar = CURDATE() + INTERVAL " . $hari . " DAY";
$params = [];
if ($periode !== '') {
    $sql .= " AND i.periode_bulan = ?";
    $params[] = $periode;
}
$stmt = $pdo->prepare($sql . " ORDER BY c.nama_pelanggan");
$stmt->execute($params);
$rows = $stmt->fetchAll();

$queued = 0; $skipNoWa = 0; $skipDup = 0;
$cekQ = $pdo->prepare("SELECT 1 FROM wa_queue WHERE status='pending' AND customer_id=? AND pesan LIKE ? LIMIT 1");
$tpl = wa_setting('wa_tpl_reminder', '') ?: wa_default_tpl('wa_tpl_reminder');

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
    ]), (int)$inv['customer_id'], 'reminder');
    $queued++;
}

$label = $hari === 0 ? 'hari ini' : ($hari === 1 ? 'besok' : "dalam $hari hari");
$msg = "Reminder WA ($label): $queued pesan dimasukkan ke antrean"
    . ($skipDup ? ", $skipDup sudah ada di antrean" : "")
    . ($skipNoWa ? ", $skipNoWa tanpa nomor WA valid" : "") . ".";
$waOn = (int)wa_setting('wa_enabled', 0) === 1;
if (!$waOn) $msg .= ' Catatan: gateway WhatsApp NONAKTIF, pesan baru terkirim setelah WA diaktifkan kembali.';

out([
    'success' => true,
    'message' => $msg,
    'queued' => $queued,
    'skip_dup' => $skipDup,
    'skip_no_wa' => $skipNoWa,
    'invoiced' => count($rows),
]);
