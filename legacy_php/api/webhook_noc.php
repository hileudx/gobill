<?php
// Endpoint untuk menerima POST IP & status online/offline dari MikroTik (NOC)
header('Content-Type: application/json');
require_once __DIR__ . '/../config/database.php';

// Opsional: proteksi token sederhana via header/query
// $EXPECTED = 'SECRET_NOC_TOKEN';
// if (($_GET['token'] ?? '') !== $EXPECTED) { http_response_code(403); echo json_encode(['ok'=>false]); exit; }

$ip = $_POST['ip'] ?? $_GET['ip'] ?? null;
$status = strtolower($_POST['status'] ?? $_GET['status'] ?? 'online'); // online | offline
$username = $_POST['username'] ?? $_GET['username'] ?? null;

if (!$ip && !$username) {
    http_response_code(400);
    echo json_encode(['ok' => false, 'message' => 'ip / username wajib']);
    exit;
}

if (!in_array($status, ['online', 'offline'], true)) $status = 'online';

if ($username) {
    $stmt = $pdo->prepare("UPDATE customers SET status_koneksi=?, ip=?, last_seen=NOW() WHERE pppoe_username=?");
    $stmt->execute([$status, $ip, $username]);
} else {
    $stmt = $pdo->prepare("UPDATE customers SET status_koneksi=?, last_seen=NOW() WHERE ip=?");
    $stmt->execute([$status, $ip]);
}

echo json_encode(['ok' => true, 'ip' => $ip, 'status' => $status]);
