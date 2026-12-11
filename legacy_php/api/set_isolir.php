<?php
// [AJAX] Isolir / buka isolir pelanggan.
// Isolir = disable secret PPPoE + putuskan sesi aktif (bukan ganti profile).
// Aktif  = enable secret + kembalikan profile paket.
// Selalu balas JSON (jangan redirect HTML).
ob_start();
header('Content-Type: application/json');
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/auth.php';
require_once __DIR__ . '/routeros_api.class.php';
require_once __DIR__ . '/../includes/mt_ppp_helper.php';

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

$id = (int)($_POST['customer_id'] ?? 0);
$action = $_POST['action'] ?? 'isolir'; // isolir | aktif
if ($id <= 0 || !in_array($action, ['isolir', 'aktif'], true)) {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Parameter tidak valid']);
    exit;
}

$stmt = $pdo->prepare("SELECT c.*, p.profile_mikrotik,
    r.ip_address, r.api_username, r.api_password, r.api_port
    FROM customers c
    LEFT JOIN packages p ON p.id = c.package_id
    LEFT JOIN routers r ON r.id = c.router_id
    WHERE c.id = ?");
$stmt->execute([$id]);
$c = $stmt->fetch();
if (!$c) {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Pelanggan tidak ditemukan']);
    exit;
}

$targetStatus = ($action === 'isolir') ? 'isolir' : 'aktif';
$profile = $c['profile_mikrotik'] ?: 'default';

$pdo->prepare("UPDATE customers SET status=? WHERE id=?")->execute([$targetStatus, $id]);

$mikrotikMsg = 'tanpa router (DB saja).';
if (!empty($c['router_id']) && !empty($c['ip_address'])) {
    $api = new RouterosAPI();
    try {
        $connected = $api->connect($c['ip_address'], $c['api_username'], $c['api_password'], (int)($c['api_port'] ?? 8728));
    } catch (Throwable $e) {
        $connected = false;
    }
    if ($connected) {
        // Isolir = disable secret + putus sesi aktif. Aktif = enable + kembalikan profile paket.
        $err = mt_ppp_set_secret($api, $c['pppoe_username'], $action === 'isolir', $action === 'aktif' ? $profile : null);
        if ($err === null) {
            if ($action === 'isolir') {
                $kicked = mt_ppp_kick_active($api, $c['pppoe_username']);
                $mikrotikMsg = 'MikroTik OK (secret dinonaktifkan' . ($kicked ? ', sesi aktif diputus' : ', tidak ada sesi aktif') . ').';
            } else {
                $mikrotikMsg = "MikroTik OK (secret diaktifkan, profile: $profile).";
            }
        } else {
            $mikrotikMsg = "tapi MikroTik menolak: $err";
        }
        try { $api->disconnect(); } catch (Throwable $e) {}
    } else {
        $mikrotikMsg = 'tapi gagal konek ke MikroTik, sinkronkan manual.';
    }
}

ob_clean();
echo json_encode(['success' => true, 'message' => "Pelanggan {$c['pppoe_username']} -> $targetStatus, $mikrotikMsg"]);
