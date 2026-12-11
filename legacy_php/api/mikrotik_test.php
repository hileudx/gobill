<?php
// [AJAX] Tes ping / login API dari menu Manajemen Router
// Selalu balas JSON (jangan redirect HTML agar fetch().json() tidak error)
ob_start();
header('Content-Type: application/json');
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/auth.php';
require_once __DIR__ . '/routeros_api.class.php';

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

$routerId = (int)($_POST['router_id'] ?? $_GET['router_id'] ?? 0);
if ($routerId <= 0) {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'router_id tidak valid']);
    exit;
}

$stmt = $pdo->prepare("SELECT * FROM routers WHERE id=?");
$stmt->execute([$routerId]);
$router = $stmt->fetch();
if (!$router) {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Router tidak ditemukan']);
    exit;
}

$port = (int)($router['api_port'] ?? 8728) ?: 8728;
// Ping ICMP butuh exec() yang dimatikan di hosting ini -> fallback ke cek TCP port API
$pingOk = false;
if (function_exists('exec')) {
    $out = [];
    $code = 1;
    try {
        exec(sprintf('ping -c1 -W2 %s 2>&1', escapeshellarg($router['ip_address'])), $out, $code);
        $pingOk = ($code === 0);
    } catch (Throwable $e) {
        $pingOk = false;
    }
} elseif (function_exists('fsockopen')) {
    $fp = @fsockopen($router['ip_address'], $port, $errno, $errstr, 2);
    if ($fp) { $pingOk = true; fclose($fp); }
} else {
    $pingOk = false; // tidak ada cara cek reachability, biarkan login API yang menentukan
}

$api = new RouterosAPI();
try {
    $loginOk = $api->connect($router['ip_address'], $router['api_username'], $router['api_password'], $port);
} catch (Throwable $e) {
    $loginOk = false;
}
if ($loginOk) {
    try { $api->comm('/system/identity/print'); } catch (Throwable $e) {}
    $api->disconnect();
    $pdo->prepare("UPDATE routers SET status='online', last_check=NOW() WHERE id=?")->execute([$routerId]);
} else {
    try { $api->disconnect(); } catch (Throwable $e) {}
    $pdo->prepare("UPDATE routers SET status='offline', last_check=NOW() WHERE id=?")->execute([$routerId]);
}

ob_clean();
echo json_encode([
    'success' => $loginOk,
    'ping' => $pingOk,
    'login' => $loginOk,
    'message' => $loginOk ? "Konek ke {$router['ip_address']} OK (ping " . ($pingOk ? 'OK' : 'FAIL') . ")" : "Gagal login API ke {$router['ip_address']} (ping " . ($pingOk ? 'OK' : 'FAIL') . ")",
]);
