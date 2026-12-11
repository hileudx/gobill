<?php
// [AJAX] Kirim tagihan / kwitansi via WA untuk satu invoice (tombol manual).
// Selalu balas JSON.
ob_start();
header('Content-Type: application/json');
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/auth.php';
require_once __DIR__ . '/../config/wa.php';

if (!isLoggedIn()) {
    http_response_code(401);
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Session habis. Silakan login ulang.']);
    exit;
}
if (!in_array(currentRole(), ['super_admin'], true)) {
    http_response_code(403);
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Akses ditolak: hanya Super Admin.']);
    exit;
}

$id = (int)($_POST['invoice_id'] ?? 0);
if ($id <= 0) {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'invoice_id tidak valid']);
    exit;
}

$stmt = $pdo->prepare("SELECT i.*, c.nama_pelanggan, c.whatsapp, py.tanggal_bayar, u.name AS admin_name
    FROM invoices i JOIN customers c ON c.id = i.customer_id
    LEFT JOIN payments py ON py.invoice_id = i.id
    LEFT JOIN users u ON u.id = py.diproses_oleh
    WHERE i.id = ?");
$stmt->execute([$id]);
$inv = $stmt->fetch();
if (!$inv) {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Tagihan tidak ditemukan']);
    exit;
}

$target = wa_normalize_phone($inv['whatsapp'] ?? '');
if ($target === '') {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Nomor WA pelanggan kosong/tidak valid.']);
    exit;
}

$paid = in_array($inv['status'], ['paid', 'lunas'], true);
$data = [
    'nama' => $inv['nama_pelanggan'],
    'periode' => $inv['periode_bulan'] ?? '-',
    'nominal' => wa_rupiah($inv['total_tagihan']),
    'nomor' => $inv['nomor_tagihan'],
    'jatuh_tempo' => $inv['batas_bayar'],
    'tanggal_lunas' => $inv['tanggal_lunas'] ?? $inv['tanggal_bayar'] ?? '-',
    'admin' => $inv['admin_name'] ?? '-',
];
if ($paid) {
    // Kwitansi: prioritaskan gambar, fallback teks
    $kwData = [
        'nomor' => $inv['nomor_tagihan'],
        'tanggal_lunas' => $inv['tanggal_lunas'] ?? $inv['tanggal_bayar'] ?? '-',
        'nama' => $inv['nama_pelanggan'],
        'periode' => $inv['periode_bulan'] ?? '-',
        'nominal' => (float)$inv['total_tagihan'],
        'admin' => $inv['admin_name'] ?? '-',
    ];
    $img = ((int)wa_setting('wa_kwitansi_image', 1) === 1) ? wa_kwitansi_image($kwData) : false;
    if ($img) {
        $r = wa_send($target, "Kwitansi {$kwData['nomor']} - {$kwData['nama']} (terlampir).", (int)$inv['customer_id'], 'kwitansi', $img['url'], $img['file']);
    } else {
        $tpl = wa_setting('wa_tpl_kwitansi', '') ?: wa_default_tpl('wa_tpl_kwitansi');
        $r = wa_send($target, wa_render($tpl, $data), (int)$inv['customer_id'], 'kwitansi');
    }
} else {
    $tpl = wa_setting('wa_tpl_tagihan', '') ?: wa_default_tpl('wa_tpl_tagihan');
    $r = wa_send($target, wa_render($tpl, $data), (int)$inv['customer_id'], 'tagihan');
}
$tipe = $paid ? 'kwitansi' : 'tagihan';

ob_clean();
echo json_encode(['success' => $r['ok'], 'message' => $r['ok'] ? "WA $tipe terkirim ke $target." : ('Gagal kirim WA: ' . $r['message'])]);
