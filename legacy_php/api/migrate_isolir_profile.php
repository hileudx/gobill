<?php
// [CLI] Migrasi pelanggan yang terlanjur memakai profile ISOLIR di MikroTik.
// Aturan baru: isolir = disable secret + putus sesi (BUKAN ganti profile).
//
// Perilaku per pelanggan:
//  - DB status 'isolir' -> secret di-disable + sesi aktif diputus.
//  - DB status 'aktif'  -> profile dikembalikan ke paket + secret di-enable,
//                          lalu sesi diputus agar profile baru langsung dipakai.
//  - Tidak ada di tabel customers -> dilewati (hanya dilaporkan).
//
// Pakai:
//   php api/migrate_isolir_profile.php            (dry-run, hanya lihat rencana)
//   php api/migrate_isolir_profile.php --apply    (eksekusi)
// CLI ONLY.
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die('CLI only');
}
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/routeros_api.class.php';
require_once __DIR__ . '/../includes/mt_ppp_helper.php';

$apply = in_array('--apply', $argv ?? [], true);

// Peta pelanggan: router_id|username -> data
$customers = $pdo->query("SELECT c.id, c.pppoe_username, c.status, c.router_id, p.profile_mikrotik
    FROM customers c LEFT JOIN packages p ON p.id = c.package_id")->fetchAll();
$map = [];
foreach ($customers as $c) {
    $map[$c['router_id'] . '|' . $c['pppoe_username']] = $c;
}

$routers = $pdo->query("SELECT * FROM routers")->fetchAll();
if (!$routers) {
    echo "Tidak ada router.\n";
    exit;
}

echo $apply ? "MODE: APPLY (perubahan nyata)\n" : "MODE: DRY-RUN (tidak ada perubahan, tambahkan --apply untuk eksekusi)\n";
$stats = ['isolir' => 0, 'aktif' => 0, 'skip' => 0, 'gagal' => 0];

foreach ($routers as $router) {
    $rid = (int)$router['id'];
    $label = ($router['lokasi_site'] ?? 'router') . " ({$router['ip_address']})";
    echo "\n== $label ==\n";

    $api = new RouterosAPI();
    try {
        $ok = $api->connect($router['ip_address'], $router['api_username'], $router['api_password'], (int)($router['api_port'] ?? 8728));
    } catch (Throwable $e) {
        $ok = false;
    }
    if (!$ok) {
        echo "SKIP: gagal konek.\n";
        continue;
    }

    try {
        $secrets = $api->comm('/ppp/secret/print');
        $activeRows = $api->comm('/ppp/active/print');
    } catch (Throwable $e) {
        echo "SKIP: {$e->getMessage()}\n";
        $api->disconnect();
        continue;
    }
    $actByName = [];
    foreach ($activeRows as $a) {
        if (!empty($a['name'])) $actByName[$a['name']] = true;
    }

    $found = 0;
    foreach ($secrets as $s) {
        $user = (string)($s['name'] ?? '');
        if ($user === '' || strcasecmp((string)($s['profile'] ?? ''), 'ISOLIR') !== 0) continue;
        $found++;
        $online = isset($actByName[$user]);
        $c = $map[$rid . '|' . $user] ?? null;

        if (!$c) {
            echo "  SKIP  $user (profile ISOLIR, " . ($online ? 'online' : 'offline') . "): tidak terdaftar di customers.\n";
            $stats['skip']++;
            continue;
        }

        if ($c['status'] === 'isolir') {
            $profile = $c['profile_mikrotik'] ?: 'default';
            echo "  ISOLIR $user (#{$c['id']}, " . ($online ? 'online' : 'offline') . "): disable secret + profile -> $profile" . ($online ? ' + putus sesi' : '') . ".\n";
            $stats['isolir']++;
            if ($apply) {
                $err = mt_ppp_set_secret($api, $user, true, $profile);
                if ($err !== null) {
                    echo "    GAGAL disable: $err\n";
                    $stats['gagal']++;
                    continue;
                }
                $kicked = mt_ppp_kick_active($api, $user);
                echo "    OK: secret disabled, profile $profile" . ($kicked ? ', sesi diputus' : '') . ".\n";
            }
        } else {
            $profile = $c['profile_mikrotik'] ?: 'default';
            echo "  AKTIF  $user (#{$c['id']}, " . ($online ? 'online' : 'offline') . "): profile -> $profile, enable" . ($online ? ' + putus sesi agar profile baru dipakai' : '') . ".\n";
            $stats['aktif']++;
            if ($apply) {
                $err = mt_ppp_set_secret($api, $user, false, $profile);
                if ($err !== null) {
                    echo "    GAGAL set profile: $err\n";
                    $stats['gagal']++;
                    continue;
                }
                $kicked = mt_ppp_kick_active($api, $user);
                echo "    OK: profile $profile, secret enabled" . ($kicked ? ', sesi diputus' : '') . ".\n";
            }
        }
    }
    if ($found === 0) echo "  Tidak ada secret ber-profile ISOLIR.\n";
    $api->disconnect();
}

echo "\nSelesai. isolir=" . $stats['isolir'] . ", aktif=" . $stats['aktif'] . ", skip=" . $stats['skip'] . ", gagal=" . $stats['gagal'] . ($apply ? "" : " (dry-run)") . ".\n";
