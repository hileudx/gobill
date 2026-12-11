#!/usr/bin/env php
<?php
// CLI ONLY: tes login API MikroTik dengan kredensial manual (melewati DB).
// Pakai: php api/mt_login_check.php <ip> <port> <user> <pass>
// Hanya menampilkan HASIL + pesan router, tidak pernah mencetak password.
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die('CLI only');
}
if ($argc < 5) {
    fwrite(STDERR, "Pakai: php api/mt_login_check.php <ip> <port> <user> <pass>\n");
    exit(2);
}
[, $ip, $port, $user, $pass] = $argv;

require_once __DIR__ . '/routeros_api.class.php';

$api = new RouterosAPI();
$ref = new ReflectionClass($api);
$prop = $ref->getProperty('socket');
$prop->setAccessible(true);
$wm = $ref->getMethod('writeWord');
$wm->setAccessible(true);
$rm = $ref->getMethod('readResponse');
$rm->setAccessible(true);

$fp = @fsockopen($ip, (int)$port, $en, $es, 5);
if (!$fp) {
    echo "TCP GAGAL: $es ($en)\n";
    exit(1);
}
echo "TCP OK ke $ip:$port\n";
stream_set_timeout($fp, 5);
$prop->setValue($api, $fp);

try {
    // 1) Coba login plain dulu
    $wm->invoke($api, '/login');
    $wm->invoke($api, '=name=' . $user);
    $wm->invoke($api, '=password=' . $pass);
    $wm->invoke($api, '');
    $r1 = $rm->invoke($api);
    $last = end($r1);
    if (is_array($last) && isset($last['!done']) && !isset($last['!trap']) && !isset($last['!fatal']) && count($r1) === 1) {
        echo "Mode auth: plain -- LOGIN BERHASIL\n";
    } else {
        // 2) Fallback legacy challenge-response bila router memberi =ret=
        $ret = null;
        foreach ($r1 as $s) {
            if (isset($s['ret'])) { $ret = $s['ret']; break; }
        }
        if ($ret === null) {
            echo 'LOGIN GAGAL: ' . ($last['message'] ?? 'tanpa pesan') . "\n";
            exit(0);
        }
        echo "Mode auth: legacy challenge-response\n";
        $md = md5(chr(0) . $pass . pack('H*', (string)$ret));
        $wm->invoke($api, '/login');
        $wm->invoke($api, '=name=' . $user);
        $wm->invoke($api, '=response=00' . $md);
        $wm->invoke($api, '');
        $r2 = $rm->invoke($api);
        $last2 = end($r2);
        if (is_array($last2) && isset($last2['!done']) && !isset($last2['!trap']) && !isset($last2['!fatal'])) {
            echo "LOGIN BERHASIL\n";
        } else {
            echo 'LOGIN GAGAL: ' . ($last2['message'] ?? 'tanpa pesan') . "\n";
        }
    }
    $id = $api->comm('/system/identity/print');
    if (isset($id[0]['name'])) echo 'identity: ' . $id[0]['name'] . "\n";
} catch (Throwable $e) {
    echo 'ERROR: ' . $e->getMessage() . "\n";
    exit(1);
} finally {
    if (is_resource($fp)) fclose($fp);
}
