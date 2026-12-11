<?php
// [AJAX] Buat NAT port-forward di MikroTik ke IP pelanggan (dst port -> 80).
// Idempoten: bila rule untuk pelanggan sudah ada, kembalikan port yang ada.
// Selalu balas JSON (jangan redirect HTML).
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
if (!in_array(currentRole(), ['super_admin', 'teknisi'], true)) {
    http_response_code(403);
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Akses ditolak.']);
    exit;
}

define('REMOTE_BASE_PORT', 8000);

$id = (int)($_POST['customer_id'] ?? $_GET['customer_id'] ?? 0);
$username = trim($_POST['username'] ?? $_GET['username'] ?? '');
$routerIdParam = (int)($_POST['router_id'] ?? $_GET['router_id'] ?? 0);

$portSeed = null;
$targetIp = null;
$routerCred = null;
$displayName = '';

if ($id > 0) {
    // Mode pelanggan terdaftar
    $stmt = $pdo->prepare("SELECT c.*, r.ip_address, r.api_username, r.api_password, r.api_port
        FROM customers c LEFT JOIN routers r ON r.id = c.router_id WHERE c.id = ?");
    $stmt->execute([$id]);
    $c = $stmt->fetch();
    if (!$c) {
        ob_clean();
        echo json_encode(['success' => false, 'message' => 'Pelanggan tidak ditemukan']);
        exit;
    }
    if (empty($c['router_id']) || empty($c['ip_address'])) {
        ob_clean();
        echo json_encode(['success' => false, 'message' => 'Router belum diset.']);
        exit;
    }
    if (empty($c['ip'])) {
        ob_clean();
        echo json_encode(['success' => false, 'message' => 'IP pelanggan belum tersinkron (pelanggan offline?). Jalankan sinkronisasi dulu.']);
        exit;
    }
    $username = $c['pppoe_username'];
    $targetIp = $c['ip'];
    $routerCred = $c;
    $portSeed = $id % 20000;
    $displayName = $c['ip'];
} elseif ($username !== '' && $routerIdParam > 0) {
    // Mode unmanaged: IP diambil dari session aktif saat ini (tidak dipercaya dari browser)
    $rStmt = $pdo->prepare("SELECT * FROM routers WHERE id=?");
    $rStmt->execute([$routerIdParam]);
    $routerCred = $rStmt->fetch();
    if (!$routerCred) {
        ob_clean();
        echo json_encode(['success' => false, 'message' => 'Router tidak ditemukan']);
        exit;
    }
    $probe = new RouterosAPI();
    try {
        $pok = $probe->connect($routerCred['ip_address'], $routerCred['api_username'], $routerCred['api_password'], (int)($routerCred['api_port'] ?? 8728));
    } catch (Throwable $e) {
        $pok = false;
    }
    if ($pok) {
        try {
            foreach ($probe->comm('/ppp/active/print', ['?name' => $username]) as $row) {
                if (($row['name'] ?? '') === $username && !empty($row['address'])) {
                    $targetIp = $row['address'];
                    break;
                }
            }
        } catch (Throwable $e) {}
        try { $probe->disconnect(); } catch (Throwable $e) {}
    }
    if (empty($targetIp)) {
        ob_clean();
        echo json_encode(['success' => false, 'message' => "Session $username tidak aktif saat ini / router tidak terjangkau."]);
        exit;
    }
    $portSeed = abs(crc32($username)) % 20000;
    $displayName = $targetIp;
} else {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Parameter tidak valid']);
    exit;
}

$tag = 'BILLING-REMOTE-' . $username;
$api = new RouterosAPI();
try {
    $connected = $api->connect($routerCred['ip_address'], $routerCred['api_username'], $routerCred['api_password'], (int)($routerCred['api_port'] ?? 8728));
} catch (Throwable $e) {
    $connected = false;
}
if (!$connected) {
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Gagal konek ke MikroTik ' . $routerCred['ip_address']]);
    exit;
}

try {
    // Kunci antar-proses agar dua klik berbarengan tidak membuat rule ganda.
    // Tanpa ini: customer sama -> 2 rule identik; customer beda -> bisa berebut port bebas yang sama.
    $lockFp = fopen(sys_get_temp_dir() . '/billing_remote.lock', 'c');
    if ($lockFp) flock($lockFp, LOCK_EX);
    // 1) Rule sudah ada? pakai ulang (idempoten).
    $port = null;
    foreach ($api->comm('/ip/firewall/nat/print', ['?comment' => $tag]) as $row) {
        if (($row['comment'] ?? '') === $tag && !empty($row['dst-port'])) {
            $port = (int)$row['dst-port'];
            break;
        }
    }
    // 2) Belum ada: alokasikan port bebas (8000 + seed, geser bila tabrakan).
    if ($port === null) {
        $used = [];
        foreach ($api->comm('/ip/firewall/nat/print', ['?chain' => 'dstnat']) as $row) {
            if (($row['protocol'] ?? '') === 'tcp' && isset($row['dst-port'])) {
                foreach (explode(',', (string)$row['dst-port']) as $p) {
                    if (is_numeric(trim($p))) $used[(int)trim($p)] = true;
                }
            }
        }
        $port = REMOTE_BASE_PORT + $portSeed;
        for ($i = 0; $i < 500 && isset($used[$port]); $i++) $port++;
        if (isset($used[$port])) {
            throw new RuntimeException('Tidak ada port bebas untuk remote.');
        }
        $err = null;
        foreach ($api->comm('/ip/firewall/nat/add', [
            'chain' => 'dstnat',
            'action' => 'dst-nat',
            'protocol' => 'tcp',
            'dst-port' => (string)$port,
            'to-addresses' => $targetIp,
            'to-ports' => '80',
            'comment' => $tag,
        ]) as $row) {
            if (isset($row['!trap']) || isset($row['!fatal'])) { $err = $row['message'] ?? 'ditolak router'; break; }
        }
        if ($err !== null) throw new RuntimeException($err);
    }
    // Bersihkan duplikat sisa race lama: sisakan 1 rule per tag (yang pertama).
    $dupIds = [];
    foreach ($api->comm('/ip/firewall/nat/print', ['?comment' => $tag]) as $row) {
        if (($row['comment'] ?? '') === $tag && isset($row['.id'])) $dupIds[] = $row['.id'];
    }
    foreach (array_slice($dupIds, 1) as $dupId) {
        try { $api->comm('/ip/firewall/nat/remove', ['numbers' => $dupId]); } catch (Throwable $e) {}
    }
    $url = 'http://' . $routerCred['ip_address'] . ':' . $port;
    ob_clean();
    echo json_encode(['success' => true, 'message' => "Remote aktif: $url -> $displayName:80", 'port' => $port, 'url' => $url, 'ip' => $displayName]);
} catch (Throwable $e) {
    error_log('Billing remote_forward gagal: ' . $e->getMessage());
    ob_clean();
    echo json_encode(['success' => false, 'message' => 'Gagal buat NAT: ' . $e->getMessage()]);
} finally {
    try { $api->disconnect(); } catch (Throwable $e) {}
    if (isset($lockFp) && $lockFp) { flock($lockFp, LOCK_UN); fclose($lockFp); }
}
