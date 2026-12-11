<?php
// [CLI] Isolir daftar pelanggan (disable secret PPPoE + putus sesi).
// Dipakai untuk batal-aktivasi / kembalikan status isolir sesuai daftar ID.
// Safe: DB status di-update dulu, lalu router diproses; gagal koneksi hanya dilaporkan.
// Pakai:
//   php api/isolir_list.php "1,2,3"            (dry-run)
//   php api/isolir_list.php "1,2,3" --apply    (eksekusi)
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die('CLI only');
}
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/routeros_api.class.php';
require_once __DIR__ . '/../includes/mt_ppp_helper.php';

$ids = [];
$apply = false;
foreach ($argv ?? [] as $arg) {
    if ($arg === '--apply') { $apply = true; continue; }
    $a = preg_replace('/[\s,"]+/', ',', (string)$arg);
    foreach (explode(',', $a) as $x) {
        if (is_numeric($x) && (int)$x > 0) $ids[] = (int)$x;
    }
}
$ids = array_values(array_unique($ids));
if (!$ids) { echo "Pemakaian: php api/isolir_list.php \"294,296,299\" --apply\n"; exit; }

$in = implode(',', array_fill(0, count($ids), '?'));
$stmt = $pdo->prepare("SELECT c.id, c.nama_pelanggan, c.pppoe_username, c.status, c.router_id,
        r.ip_address, r.api_username, r.api_password, r.api_port, r.lokasi_site
    FROM customers c LEFT JOIN routers r ON r.id = c.router_id
    WHERE c.id IN ($in) ORDER BY c.router_id, c.id");
$stmt->execute($ids);
$rows = $stmt->fetchAll();

echo "ID diminta: " . count($ids) . " | ditemukan: " . count($rows) . " | mode: " . ($apply ? "APPLY" : "DRY-RUN") . "\n";
if (!$rows) exit;

$api = null;
$routerOpen = null;
$stats = ['isolir' => 0, 'sekret_hilang' => 0, 'konek_gagal' => 0];

foreach ($rows as $c) {
    // Tandai status DB tetap isolir dulu (seperti perilaku set_isolir.php)
    if ($apply) {
        $pdo->prepare("UPDATE customers SET status='isolir' WHERE id=?")->execute([$c['id']]);
    }
    echo ($apply ? "[APPLY]  " : "[PLAN]   ") .
        "#{$c['id']} {$c['nama_pelanggan']} user={$c['pppoe_username']}\n";

    if (empty($c['ip_address'])) {
        echo "         -> tanpa router di DB, hanya status DB yang diisolir.\n";
        $stats['sekret_hilang']++;
        continue;
    }
    if ($routerOpen !== (int)$c['router_id']) {
        if ($api) { try { $api->disconnect(); } catch (Throwable $e) {} }
        $api = new RouterosAPI();
        try { $ok = $api->connect($c['ip_address'], $c['api_username'], $c['api_password'], (int)($c['api_port'] ?? 8728)); }
        catch (Throwable $e) { $ok = false; }
        $routerOpen = (int)$c['router_id'];
        if (!$ok) $api = null;
    }
    if ($api === null) {
        echo "         -> GAGAL konek router (" . ($c['lokasi_site'] ?? '-') . "): secret TIDAK di-disable.\n";
        $stats['konek_gagal']++;
        continue;
    }
    if ($apply) {
        $err = mt_ppp_set_secret($api, (string)$c['pppoe_username'], true);
        if ($err !== null) {
            echo "         -> GAGAL disable secret: $err\n";
            $stats['konek_gagal']++;
            continue;
        }
        $kicked = mt_ppp_kick_active($api, (string)$c['pppoe_username']);
        echo "         -> secret disabled" . ($kicked ? ", sesi diputus" : ", tidak ada sesi") . ".\n";
        $stats['isolir']++;
    } else {
        echo "         -> akan disable secret + putus sesi.\n";
        $stats['isolir']++;
    }
}
if ($api) { try { $api->disconnect(); } catch (Throwable $e) {} }

echo "\nSelesai: isolir={$stats['isolir']}, sekret_hilang={$stats['sekret_hilang']}, konek_gagal={$stats['konek_gagal']} (mode: " . ($apply ? "APPLY" : "DRY-RUN") . ")\n";
