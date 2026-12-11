<?php
// Helper NOC: ambil session PPP aktif dari semua router.
// Dipakai dashboard (hitung unmanaged) & halaman unmanaged.php (daftar).
// Mengembalikan ['routers' => [id => ['name','ip','ok']], 'sessions' => [...]].
require_once __DIR__ . '/../api/routeros_api.class.php';

function getMikrotikActiveSessions(PDO $pdo, int $timeout = 3): array {
    $routers = $pdo->query("SELECT * FROM routers")->fetchAll();
    $info = [];
    $sessions = [];
    foreach ($routers as $r) {
        $rid = (int)$r['id'];
        $info[$rid] = ['name' => $r['lokasi_site'] ?? $r['ip_address'], 'ip' => $r['ip_address'], 'ok' => false];
        $api = new RouterosAPI();
        try {
            $ok = $api->connect($r['ip_address'], $r['api_username'], $r['api_password'], (int)($r['api_port'] ?? 8728), $timeout);
        } catch (Throwable $e) {
            $ok = false;
        }
        if (!$ok) continue;
        try {
            $rows = $api->comm('/ppp/active/print');
        } catch (Throwable $e) {
            $rows = [];
        }
        try { $api->disconnect(); } catch (Throwable $e) {}
        $info[$rid]['ok'] = true;
        foreach ($rows as $s) {
            if (empty($s['name'])) continue;
            $sessions[] = [
                'router_id' => $rid,
                'router_name' => $info[$rid]['name'],
                'username' => $s['name'],
                'ip' => $s['address'] ?? '-',
                'uptime' => $s['uptime'] ?? '-',
                'service' => $s['service'] ?? '-',
            ];
        }
    }
    return ['routers' => $info, 'sessions' => $sessions];
}

/** Filter session yang username-nya tidak terdaftar sebagai pelanggan. */
function getUnmanagedSessions(PDO $pdo, array $sessions): array {
    $registered = $pdo->query("SELECT pppoe_username FROM customers")->fetchAll(PDO::FETCH_COLUMN);
    $regSet = array_flip(array_map('strval', $registered ?: []));
    $out = [];
    $seenUser = [];
    foreach ($sessions as $s) {
        if (isset($regSet[(string)$s['username']])) continue;
        $out[] = $s;
        $seenUser[$s['username']] = true;
    }
    return ['list' => $out, 'unique_count' => count($seenUser)];
}
