<?php
// [AJAX] Proses antrean WA manual dari web (tanpa cron).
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

$r = wa_process_queue();
if (!empty($r['skipped_window'])) {
    $msg = 'Di luar jam kirim, antrean ditahan.';
} else {
    $msg = "WA: {$r['sent']} terkirim, {$r['failed']} gagal permanen.";
}

out([
    'success' => true,
    'message' => $msg,
    'sent' => (int)$r['sent'],
    'failed' => (int)$r['failed'],
    'skipped_window' => !empty($r['skipped_window']),
]);
