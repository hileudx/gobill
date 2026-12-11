<?php
// [AJAX] Proses tombol "Tandai Lunas" & aktivasi MikroTik
// Selalu balas JSON (jangan redirect HTML)
ob_start();
header('Content-Type: application/json');
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/auth.php';
require_once __DIR__ . '/routeros_api.class.php';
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

$stmt = $pdo->prepare("SELECT i.*, c.pppoe_username, c.router_id, c.nama_pelanggan, c.whatsapp, p.profile_mikrotik
    FROM invoices i
    JOIN customers c ON c.id = i.customer_id
    JOIN packages p ON p.id = c.package_id
    WHERE i.id = ?");
$stmt->execute([$id]);
$inv = $stmt->fetch();

if (!$inv) {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Tagihan tidak ditemukan']);
    exit;
}
if (in_array($inv['status'], ['paid', 'lunas'], true)) {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Tagihan sudah lunas']);
    exit;
}

try {
    $pdo->beginTransaction();
    $pdo->prepare("UPDATE invoices SET status='paid', tanggal_lunas=NOW() WHERE id=?")->execute([$id]);
    $pdo->prepare("INSERT INTO payments (invoice_id, nominal_bayar, tanggal_bayar, diproses_oleh, keterangan) VALUES (?,?,NOW(),?,?)")
        ->execute([$id, $inv['total_tagihan'], $_SESSION['user_id'], 'Pelunasan via admin']);
    // Buka isolir: kembalikan profile pelanggan
    $pdo->prepare("UPDATE customers SET status='aktif' WHERE id=?")->execute([$inv['customer_id']]);
    $pdo->commit();
} catch (Throwable $e) {
    $pdo->rollBack();
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Gagal update DB: ' . $e->getMessage()]);
    exit;
}

// Aktivasi ke MikroTik (enable secret / kembalikan profile)
$mikrotikMsg = 'DB updated, skip MikroTik (router tidak diset).';
if (!empty($inv['router_id'])) {
    $r = $pdo->prepare("SELECT * FROM routers WHERE id=?");
    $r->execute([$inv['router_id']]);
    $router = $r->fetch();
    if ($router) {
        $api = new RouterosAPI();
        if ($api->connect($router['ip_address'], $router['api_username'], $router['api_password'], (int)($router['api_port'] ?? 8728))) {
            try {
                $user = $inv['pppoe_username'];
                $profile = $inv['profile_mikrotik'] ?: 'default';
                // Cari secret PPP
                $res = $api->comm('/ppp/secret/print', ['?name' => $user]);
                // Enable + set profile kembali (implementasi generik, sesuaikan field .id bila perlu)
                $api->comm('/ppp/secret/set', ['numbers' => $user, 'profile' => $profile, 'disabled' => 'no']);
                $mikrotikMsg = "Pelanggan $user diaktifkan (profile: $profile).";
            } catch (Throwable $e) {
                error_log('Billing pay_invoice MikroTik error: ' . $e->getMessage());
                $mikrotikMsg = 'Gagal perintah ke MikroTik (' . $e->getMessage() . '). Aktifkan manual.';
            }
            $api->disconnect();
        } else {
            $mikrotikMsg = 'Gagal konek ke MikroTik, tapi DB sudah lunas. Aktifkan manual.';
        }
    }
}

// Kirim kwitansi WA otomatis (best effort, tidak menggagalkan pelunasan)
$waMsg = '';
try {
    $target = wa_normalize_phone($inv['whatsapp'] ?? '');
    if ($target !== '') {
        $kwData = [
            'nomor' => $inv['nomor_tagihan'],
            'tanggal_lunas' => date('Y-m-d H:i:s'),
            'nama' => $inv['nama_pelanggan'],
            'periode' => $inv['periode_bulan'] ?? '-',
            'nominal' => (float)$inv['total_tagihan'],
            'admin' => $_SESSION['user']['name'] ?? $_SESSION['user']['username'] ?? '-',
        ];
        // Prioritas: kirim sebagai gambar; fallback ke teks
        $img = ((int)wa_setting('wa_kwitansi_image', 1) === 1) ? wa_kwitansi_image($kwData) : false;
        if ($img) {
            $r = wa_send($target, "Kwitansi {$kwData['nomor']} - {$kwData['nama']} (terlampir).", (int)$inv['customer_id'], 'kwitansi', $img['url'], $img['file']);
        } else {
            $tpl = wa_setting('wa_tpl_kwitansi', '') ?: wa_default_tpl('wa_tpl_kwitansi');
            $r = wa_send($target, wa_render($tpl, [
                'nama' => $kwData['nama'],
                'periode' => $kwData['periode'],
                'nominal' => wa_rupiah($kwData['nominal']),
                'nomor' => $kwData['nomor'],
                'tanggal_lunas' => $kwData['tanggal_lunas'],
                'admin' => $kwData['admin'],
            ]), (int)$inv['customer_id'], 'kwitansi');
        }
        $waMsg = $r['ok'] ? ' Kwitansi WA terkirim.' : ($r['skipped'] ? '' : ' (WA gagal: ' . $r['message'] . ')');
    }
} catch (Throwable $e) {
    error_log('Billing pay_invoice WA error: ' . $e->getMessage());
}

ob_clean();
echo json_encode(['success' => true, 'message' => 'Tagihan dilunasi. ' . $mikrotikMsg . $waMsg]);
