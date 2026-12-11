<?php
// [CRON] Script harian pemutus otomatis jika lewat jatuh tempo (isolir).
// Isolir dilakukan dengan MENONAKTIFKAN secret PPPoE + memutus sesi aktif
// (bukan mengganti profile ke ISOLIR).
// Jalankan: 0 1 * * * /usr/bin/php /www/wwwroot/belling/api/cron_auto_isolir.php
// CLI ONLY agar tidak bisa dipicu lewat browser.
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die('CLI only');
}
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/routeros_api.class.php';
require_once __DIR__ . '/../includes/mt_ppp_helper.php';

$sql = "SELECT i.customer_id, c.pppoe_username, c.router_id, r.ip_address AS ip, r.api_username AS ruser, r.api_password AS rpass, r.api_port AS port
    FROM invoices i
    JOIN customers c ON c.id = i.customer_id
    LEFT JOIN routers r ON r.id = c.router_id
    WHERE i.status='unpaid' AND i.batas_bayar < CURDATE() AND c.status='aktif'
    GROUP BY i.customer_id";
$rows = $pdo->query($sql)->fetchAll();

foreach ($rows as $row) {
    $pdo->prepare("UPDATE customers SET status='isolir' WHERE id=?")->execute([$row['customer_id']]);
    if (empty($row['ip'])) {
        echo "Isolir customer {$row['customer_id']} (DB only, tanpa router).\n";
        continue;
    }
    $api = new RouterosAPI();
    if ($api->connect($row['ip'], $row['ruser'], $row['rpass'], (int)($row['port'] ?? 8728))) {
        $err = mt_ppp_set_secret($api, $row['pppoe_username'], true);
        if ($err === null) {
            $kicked = mt_ppp_kick_active($api, $row['pppoe_username']);
            echo "Isolir {$row['pppoe_username']} @ {$row['ip']} OK (secret disabled" . ($kicked ? ', sesi diputus' : ', tidak ada sesi aktif') . ").\n";
        } else {
            echo "Isolir {$row['pppoe_username']} @ {$row['ip']} GAGAL (DB tetap isolir): $err\n";
        }
        $api->disconnect();
    } else {
        echo "Isolir {$row['pppoe_username']} @ {$row['ip']} GAGAL konek.\n";
    }
}
echo "Selesai: " . count($rows) . " pelanggan diisolir.\n";
