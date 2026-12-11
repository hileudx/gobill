<?php
// [AJAX] GOWA QR login proxy (khusus Super Admin).
// action=start: mulai QR login dan kembalikan qr_image_url internal.
// action=image: proxy gambar QR dari GOWA agar tidak perlu buka dashboard GOWA.
ob_start();
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/auth.php';
require_once __DIR__ . '/../config/wa.php';

function out_json($d, int $status = 200): void {
    ob_clean();
    header('Content-Type: application/json; charset=utf-8');
    http_response_code($status);
    echo json_encode($d, JSON_UNESCAPED_SLASHES);
    exit;
}

if (!isLoggedIn()) {
    out_json(['success' => false, 'message' => 'Sesi habis, silakan login ulang.'], 401);
}
if (!isSuperAdmin()) {
    out_json(['success' => false, 'message' => 'Akses ditolak: hanya Super Admin.'], 403);
}

$action = $_GET['action'] ?? 'start';

if ($action === 'image') {
    $qr = trim($_GET['qr'] ?? '');
    if ($qr === '') {
        out_json(['success' => false, 'message' => 'QR link kosong.'], 400);
    }

    $base = rtrim(wa_gowa_base(), '/');
    if (!preg_match('#^https?://#i', $qr)) {
        if ($base === '') {
            out_json(['success' => false, 'message' => 'Base URL GOWA belum diisi.'], 400);
        }
        $qr = $base . '/' . ltrim($qr, '/');
    }

    // GOWA kadang menghasilkan qr_link http:// padahal Base URL aplikasi https://.
    // Samakan scheme dengan Base URL sebelum memvalidasi agar QR bisa diambil.
    $baseScheme = strtolower((string)parse_url($base, PHP_URL_SCHEME));
    $qrScheme = strtolower((string)parse_url($qr, PHP_URL_SCHEME));
    if ($baseScheme === 'https' && $qrScheme === 'http') {
        $qr = preg_replace('#^http://#i', 'https://', $qr, 1);
    }

    // Hanya proxy gambar dari GOWA sendiri, jangan jadi open proxy.
    if ($base === '' || !str_starts_with($qr, $base . '/')) {
        out_json(['success' => false, 'message' => 'QR link bukan dari GOWA.'], 400);
    }

    $ch = curl_init($qr);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_HTTPHEADER => wa_gowa_headers(true),
    ]);
    $img = curl_exec($ch);
    $err = curl_error($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $contentType = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
    curl_close($ch);

    if ($img === false || $code < 200 || $code >= 300) {
        out_json(['success' => false, 'message' => 'Gagal ambil gambar QR dari GOWA' . ($err !== '' ? ': ' . $err : '') . ($code ? ' (HTTP ' . $code . ')' : '')], 502);
    }

    ob_clean();
    header('Content-Type: ' . ($contentType !== '' ? $contentType : 'image/png'));
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('X-Content-Type-Options: nosniff');
    echo $img;
    exit;
}

$r = wa_gowa_qr_login();
if (!$r['ok']) {
    out_json(['success' => false, 'message' => $r['message']], 502);
}

$d = $r['data'];
$qr = $d['qr_link'];
$qrImageUrl = 'api/gowa_qr.php?action=image&qr=' . urlencode($qr);

out_json([
    'success' => true,
    'message' => $r['message'],
    'device_id' => $d['device_id'] ?? null,
    'qr_link' => $qr,
    'qr_duration' => (int)($d['qr_duration'] ?? 0),
    'qr_image_url' => $qrImageUrl,
]);
