<?php
// [CRON] Hapus OTOMATIS SEMUA rule NAT remote (BILLING-REMOTE-*) agar bersih.
// Berbeda dengan versi yatim: rule milik pelanggan aktif pun ikut dihapus,
// buat ulang lewat tombol Remote bila masih dibutuhkan.
// Jalankan harian, mis. jam 2 pagi:
// 0 2 * * * /usr/bin/php /www/wwwroot/belling/api/cron_cleanup_remote.php
// CLI ONLY agar tidak bisa dipicu lewat browser.
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die('CLI only');
}
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/routeros_api.class.php';

const REMOTE_TAG_PREFIX = 'BILLING-REMOTE-';

$routers = $pdo->query("SELECT * FROM routers")->fetchAll();
if (!$routers) {
    echo date('[Y-m-d H:i:s]') . " Tidak ada router.\n";
    exit;
}

$totalHapus = 0;

foreach ($routers as $router) {
    $label = ($router['lokasi_site'] ?? 'router') . " ({$router['ip_address']})";
    $api = new RouterosAPI();
    if (!$api->connect($router['ip_address'], $router['api_username'], $router['api_password'], (int)($router['api_port'] ?? 8728))) {
        echo date('[Y-m-d H:i:s]') . " SKIP $label: gagal konek.\n";
        continue;
    }
    try {
        $rules = $api->comm('/ip/firewall/nat/print', ['?chain' => 'dstnat']);
    } catch (Throwable $e) {
        echo date('[Y-m-d H:i:s]') . " SKIP $label: {$e->getMessage()}\n";
        $api->disconnect();
        continue;
    }

    $hapus = 0;
    foreach ($rules as $row) {
        $comment = $row['comment'] ?? '';
        if (!str_starts_with($comment, REMOTE_TAG_PREFIX)) continue;
        if (!isset($row['.id'])) continue;
        try {
            $err = null;
            foreach ($api->comm('/ip/firewall/nat/remove', ['numbers' => $row['.id']]) as $resp) {
                if (isset($resp['!trap']) || isset($resp['!fatal'])) { $err = $resp['message'] ?? '?'; break; }
            }
            if ($err === null) {
                $hapus++;
                echo date('[Y-m-d H:i:s]') . " $label: hapus $comment.\n";
            } else {
                echo date('[Y-m-d H:i:s]') . " $label: GAGAL hapus $comment: $err\n";
            }
        } catch (Throwable $e) {
            echo date('[Y-m-d H:i:s]') . " $label: GAGAL hapus $comment: {$e->getMessage()}\n";
        }
    }
    if ($hapus === 0) echo date('[Y-m-d H:i:s]') . " $label: tidak ada rule remote.\n";
    $totalHapus += $hapus;
    $api->disconnect();
}

echo date('[Y-m-d H:i:s]') . " Selesai: $totalHapus rule remote dihapus.\n";
