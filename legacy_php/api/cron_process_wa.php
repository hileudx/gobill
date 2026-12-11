<?php
// [CRON] Proses antrean WA dengan jeda + batas laju + jam kirim wajar (anti-blokir).
// Jalankan tiap 2 menit:
// */2 * * * * /usr/bin/php /www/wwwroot/belling/api/cron_process_wa.php
// CLI ONLY agar tidak bisa dipicu lewat browser.
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    die('CLI only');
}
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/wa.php';

$r = wa_process_queue();
if (!empty($r['skipped_window'])) {
    echo date('[Y-m-d H:i:s]') . " Di luar jam kirim, antrean ditahan.\n";
} else {
    echo date('[Y-m-d H:i:s]') . " WA: {$r['sent']} terkirim, {$r['failed']} gagal permanen.\n";
}
