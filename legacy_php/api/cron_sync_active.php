<?php
// [CRON] Sinkronisasi IP & status koneksi dari ppp/active MikroTik ke tabel customers.
// - Yang sedang aktif  -> ip, status_koneksi='online', last_seen=NOW()
// - Pelanggan router itu yang tidak aktif -> status_koneksi='offline'
// - Router yang gagal dikonek dilewati (status pelanggannya tidak diubah).
// Jalankan tiap 5 menit:
// */5 * * * * /usr/bin/php /www/wwwroot/belling/api/cron_sync_active.php
// CLI ONLY agar tidak bisa dipicu lewat browser.
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die('CLI only');
}
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/routeros_api.class.php';

$routers = $pdo->query("SELECT * FROM routers")->fetchAll();
if (!$routers) {
    echo date('[Y-m-d H:i:s]') . " Tidak ada router.\n";
    exit;
}

$markOnline = $pdo->prepare("UPDATE customers SET ip=?, status_koneksi='online', last_seen=NOW() WHERE pppoe_username=? AND router_id=?");
$totalOnline = 0;

foreach ($routers as $router) {
    $rid = $router['id'];
    $label = ($router['lokasi_site'] ?? 'router') . " ({$router['ip_address']})";
    $api = new RouterosAPI();
    if (!$api->connect($router['ip_address'], $router['api_username'], $router['api_password'], (int)($router['api_port'] ?? 8728))) {
        echo date('[Y-m-d H:i:s]') . " SKIP $label: gagal konek.\n";
        continue;
    }
    try {
        $active = $api->comm('/ppp/active/print');
    } catch (Throwable $e) {
        echo date('[Y-m-d H:i:s]') . " SKIP $label: {$e->getMessage()}\n";
        $api->disconnect();
        continue;
    }
    $api->disconnect();

    $seen = [];
    foreach ($active as $row) {
        $uname = $row['name'] ?? null;
        if (!$uname || isset($seen[$uname])) continue;
        $seen[$uname] = true;
        $markOnline->execute([$row['address'] ?? null, $uname, $rid]);
        $totalOnline++;
    }

    // Tandai offline yang tidak terlihat aktif di router ini
    if ($seen) {
        $ph = implode(',', array_fill(0, count($seen), '?'));
        $off = $pdo->prepare("UPDATE customers SET status_koneksi='offline' WHERE router_id=? AND pppoe_username NOT IN ($ph)");
        $off->execute(array_merge([$rid], array_keys($seen)));
    } else {
        $off = $pdo->prepare("UPDATE customers SET status_koneksi='offline' WHERE router_id=?");
        $off->execute([$rid]);
    }
    $nOff = $off->rowCount();
    echo date('[Y-m-d H:i:s]') . " $label: " . count($seen) . " online, $nOff offline.\n";
}

echo date('[Y-m-d H:i:s]') . " Selesai: $totalOnline baris pelanggan online terupdate.\n";
