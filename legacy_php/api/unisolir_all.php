<?php
// [CLI] Buka isolir massal: semua pelanggan status 'isolir' -> 'aktif'.
// Isolir = secret PPPoE di-disable, jadi script ini hanya MENG-ENABLE secret.
// Profile TIDAK diubah — jangan sampai kecepatan pelanggan berubah hanya
// karena proses buka isolir.
// - Secret tidak ditemukan di router: status DB tetap diaktifkan + dilaporkan.
// - Router gagal dikonek: pelanggan di router itu dilewati (tetap isolir).
//
// Pakai:
//   php api/unisolir_all.php            (dry-run)
//   php api/unisolir_all.php --apply    (eksekusi)
// CLI ONLY.
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die('CLI only');
}
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/routeros_api.class.php';
require_once __DIR__ . '/../includes/mt_ppp_helper.php';

$apply = in_array('--apply', $argv ?? [], true);

$customers = $pdo->query("SELECT c.id, c.nama_pelanggan, c.pppoe_username, c.router_id,
        r.ip_address, r.api_username, r.api_password, r.api_port, r.lokasi_site
    FROM customers c
    LEFT JOIN routers r ON r.id = c.router_id
    WHERE c.status = 'isolir'
    ORDER BY c.router_id ASC, c.id ASC")->fetchAll();

echo $apply ? "MODE: APPLY\n" : "MODE: DRY-RUN (tambahkan --apply untuk eksekusi)\n";
echo "Pelanggan isolir: " . count($customers) . "\n";
if (!$customers) exit;

$stats = ['aktif' => 0, 'tanpa_secret' => 0, 'gagal' => 0];
$api = null;
$currentRouter = null;
$routerDown = false;
$secretNames = [];

foreach ($customers as $c) {
    $rid = (int)$c['router_id'];
    $user = (string)$c['pppoe_username'];

    // Dry-run: tidak perlu konek router sama sekali.
    if (!$apply) {
        echo "  AKTIF {$user} (#{$c['id']}): enable secret (profile tetap).\n";
        $stats['aktif']++;
        continue;
    }

    // Konek + ambil daftar secret sekali per router; jangan retry per pelanggan.
    if ($rid !== $currentRouter) {
        if ($api) { try { $api->disconnect(); } catch (Throwable $e) {} }
        $currentRouter = $rid;
        $api = new RouterosAPI();
        $routerDown = true;
        $secretNames = [];
        if (!empty($c['ip_address'])) {
            try {
                $routerDown = !$api->connect($c['ip_address'], $c['api_username'], $c['api_password'], (int)($c['api_port'] ?? 8728));
            } catch (Throwable $e) {
                $routerDown = true;
            }
        }
        if (!$routerDown) {
            try {
                foreach ($api->comm('/ppp/secret/print') as $s) {
                    $n = (string)($s['name'] ?? '');
                    if ($n !== '') $secretNames[$n] = true;
                }
            } catch (Throwable $e) {
                echo "GAGAL baca secret router #$rid: {$e->getMessage()} — pelanggan dilewati.\n";
                $routerDown = true;
            }
        }
        echo ($routerDown ? "GAGAL konek" : "Terhubung ke") . " router #$rid ("
            . ($c['lokasi_site'] ?? $c['ip_address'] ?? '-') . ").\n";
    }

    if ($routerDown || $api === null) {
        $stats['gagal']++;
        continue;
    }

    $upd = $pdo->prepare("UPDATE customers SET status='aktif' WHERE id=?");

    if (!isset($secretNames[$user])) {
        $upd->execute([$c['id']]);
        echo "  AKTIF {$user} (#{$c['id']}): secret TIDAK ADA di router — status DB diaktifkan, cek manual.\n";
        $stats['tanpa_secret']++;
        $stats['aktif']++;
        continue;
    }

    $err = mt_ppp_set_secret($api, $user, false);
    if ($err !== null) {
        echo "  GAGAL {$user} (#{$c['id']}): $err (status DB tetap isolir).\n";
        $stats['gagal']++;
        continue;
    }
    $upd->execute([$c['id']]);
    echo "  AKTIF {$user} (#{$c['id']}): secret enabled, profile tetap.\n";
    $stats['aktif']++;
}

if ($api) { try { $api->disconnect(); } catch (Throwable $e) {} }
echo "Selesai. aktif={$stats['aktif']} (tanpa secret={$stats['tanpa_secret']}), gagal={$stats['gagal']}"
    . ($apply ? "" : " (dry-run)") . ".\n";
