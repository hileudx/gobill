<?php
// Pengaturan WhatsApp Gateway (khusus Super Admin)
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/config/auth.php';
requireRole(['super_admin']);
require_once __DIR__ . '/config/wa.php';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';

$msg = null;
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (($_POST['aksi'] ?? '') === 'test') {
        $to = wa_normalize_phone($_POST['test_target'] ?? '');
        if ($to === '') {
            $msg = ['type' => 'error', 'text' => 'Nomor tes tidak valid.'];
        } else {
            $r = wa_send($to, 'Tes gateway WA Billing Mikrotik: pesan ini menandakan konfigurasi benar. 👍', null, 'tes');
            $msg = ['type' => $r['ok'] ? 'success' : 'error', 'text' => $r['message']];
        }
    } else {
        wa_save('wa_enabled', isset($_POST['wa_enabled']) ? '1' : '0');
        wa_save('wa_api_url', rtrim(trim($_POST['wa_api_url'] ?? ''), '/'));
        wa_save('wa_api_token', trim($_POST['wa_api_token'] ?? ''));
        wa_save('wa_device_id', trim($_POST['wa_device_id'] ?? ''));
        wa_save('wa_delay_detik', max(0, (int)($_POST['wa_delay_detik'] ?? 15)));
        wa_save('wa_jitter_detik', max(0, (int)($_POST['wa_jitter_detik'] ?? 10)));
        wa_save('wa_max_per_run', max(1, (int)($_POST['wa_max_per_run'] ?? 20)));
        wa_save('wa_jam_mulai', trim($_POST['wa_jam_mulai'] ?? '07:00'));
        wa_save('wa_jam_selesai', trim($_POST['wa_jam_selesai'] ?? '21:00'));
        wa_save('wa_public_base', rtrim(trim($_POST['wa_public_base'] ?? ''), '/'));
        wa_save('wa_kwitansi_image', isset($_POST['wa_kwitansi_image']) ? '1' : '0');
        $_SESSION['flash'] = ['type' => 'success', 'message' => 'Pengaturan WA disimpan.'];
        header('Location: wa_settings.php');
        exit;
    }
}

$cfg = [
    'enabled' => (int)wa_setting('wa_enabled', 0),
    'url' => wa_setting('wa_api_url', 'http://127.0.0.1:3000'),
    'token' => wa_setting('wa_api_token', ''),
    'device' => wa_setting('wa_device_id', ''),
    'delay' => (int)wa_setting('wa_delay_detik', 15),
    'jitter' => (int)wa_setting('wa_jitter_detik', 10),
    'maxrun' => (int)wa_setting('wa_max_per_run', 20),
    'mulai' => wa_setting('wa_jam_mulai', '07:00'),
    'selesai' => wa_setting('wa_jam_selesai', '21:00'),
    'public_base' => wa_setting('wa_public_base', ''),
    'img' => (int)wa_setting('wa_kwitansi_image', 1),
];
$pendingQ = (int)$pdo->query("SELECT COUNT(*) FROM wa_queue WHERE status='pending'")->fetchColumn();
?>
<?php if ($msg): ?><div class="alert alert-<?= $msg['type'] === 'success' ? 'success' : 'danger' ?>"><?= htmlspecialchars($msg['text']) ?></div><?php endif; ?>
<?php
$pubWarn = '';
if ($cfg['img']) {
    if ($cfg['public_base'] === '') {
        $pubWarn = 'URL publik kosong — kwitansi terkirim sebagai teks. Isi URL publik agar terkirim sebagai gambar.';
    } else {
        $host = parse_url($cfg['public_base'], PHP_URL_HOST);
        $ip = $host ? gethostbyname($host) : '';
        if ($ip === '' || $host === '' || !filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
            $pubWarn = 'URL publik (' . $cfg['public_base'] . ') tidak mengarah ke IP publik — gateway tidak bisa mengunduh gambar, kwitansi jatuh ke teks.';
        }
    }
}
?>
<?php if ($pubWarn): ?><div class="alert alert-warning"><?= htmlspecialchars($pubWarn) ?></div><?php endif; ?>
<?php
$gowa = ($cfg['url'] !== '') ? wa_gowa_status() : null;
?>
<div class="card mb-3"><div class="card-body">
<p class="mb-0">Status gateway: <span class="badge badge-<?= $cfg['enabled'] ? 'success' : 'secondary' ?>"><?= $cfg['enabled'] ? 'AKTIF' : 'NONAKTIF' ?></span>
<span class="ml-2">Antrean menunggu: <b><?= $pendingQ ?></b> (dipicu manual dari web, bukan cron)</span></p>
<?php if ($gowa): ?>
<p class="mb-0 mt-2">GOWA: <span class="badge badge-<?= $gowa['ok'] ? 'success' : 'warning' ?>"><?= $gowa['ok'] ? 'TERHUBUNG' : 'TIDAK TERHUBUNG' ?></span>
<span class="ml-2"><?= htmlspecialchars($gowa['message']) ?></span>
<?php if (!$gowa['ok'] && $cfg['url'] !== ''): ?>
<br><small>Scan QR langsung di web ini lewat menu <b>WhatsApp → Sambungkan Device</b>. Jika multi-device, isi Device ID di bawah.</small>
<?php endif; ?></p>
<?php endif; ?>
</div></div>

<div class="card"><div class="card-body">
<form method="post">
  <div class="form-group form-check">
    <input type="checkbox" class="form-check-input" id="wa_enabled" name="wa_enabled" value="1" <?= $cfg['enabled'] ? 'checked' : '' ?>>
    <label class="form-check-label" for="wa_enabled"><b>Aktifkan pengiriman WA otomatis</b></label>
  </div>
  <div class="form-group"><label>Base URL GOWA</label><input name="wa_api_url" class="form-control" value="<?= htmlspecialchars($cfg['url']) ?>" placeholder="http://127.0.0.1:3000" required>
    <small class="form-text text-muted">Alamat server GOWA (tanpa /send/message). Teks via <code>POST /send/message {phone, message}</code>, gambar via <code>POST /send/image</code>.</small></div>
  <div class="form-row">
    <div class="form-group col-md-6"><label>Basic Auth (user:pass)</label><input name="wa_api_token" class="form-control" value="<?= htmlspecialchars($cfg['token']) ?>" placeholder="admin:admin123" autocomplete="off">
      <small class="form-text text-muted">Sesuai <code>--basic-auth</code> GOWA. Kosongkan bila GOWA tanpa auth. Dikirim sebagai header <code>Authorization: Basic base64(user:pass)</code>.</small></div>
    <div class="form-group col-md-6"><label>Device ID (opsional)</label><input name="wa_device_id" class="form-control" value="<?= htmlspecialchars($cfg['device']) ?>" placeholder="kosongkan bila 1 device">
      <small class="form-text text-muted">Wajib bila GOWA multi-device. Dikirim sebagai header <code>X-Device-Id</code>.</small></div>
  </div>
  <div class="form-row">
    <div class="form-group col-md-4"><label>Jeda antar pesan (detik)</label><input name="wa_delay_detik" type="number" min="0" class="form-control" value="<?= (int)$cfg['delay'] ?>"></div>
    <div class="form-group col-md-4"><label>Acak tambahan (detik)</label><input name="wa_jitter_detik" type="number" min="0" class="form-control" value="<?= (int)$cfg['jitter'] ?>"></div>
    <div class="form-group col-md-4"><label>Maks per jalan</label><input name="wa_max_per_run" type="number" min="1" class="form-control" value="<?= (int)$cfg['maxrun'] ?>"></div>
  </div>
  <div class="form-row">
    <div class="form-group col-md-6"><label>Jam kirim mulai</label><input name="wa_jam_mulai" type="time" class="form-control" value="<?= htmlspecialchars($cfg['mulai']) ?>"></div>
    <div class="form-group col-md-6"><label>Jam kirim selesai</label><input name="wa_jam_selesai" type="time" class="form-control" value="<?= htmlspecialchars($cfg['selesai']) ?>"></div>
  </div>
  <div class="form-group"><label>URL publik aplikasi</label><input name="wa_public_base" class="form-control" value="<?= htmlspecialchars($cfg['public_base']) ?>" placeholder="https://tagihan.domain.com">
    <small class="form-text text-muted">Wajib agar GOWA bisa mengunduh gambar kwitansi (<code>image_url</code>). Harus bisa diakses publik oleh server GOWA (bukan IP lokal).</small></div>
  <div class="form-group form-check">
    <input type="checkbox" class="form-check-input" id="wa_kwitansi_image" name="wa_kwitansi_image" value="1" <?= $cfg['img'] ? 'checked' : '' ?>>
    <label class="form-check-label" for="wa_kwitansi_image"><b>Kirim kwitansi sebagai gambar</b> via <code>/send/image</code> (fallback ke teks bila gagal dibuat)</label>
  </div>
  <button class="btn btn-primary">Simpan Pengaturan</button>
</form>
</div></div>

<div class="card mt-3"><div class="card-body">
<b>Tes Kirim</b>
<form method="post" class="form-inline mt-2">
  <input type="hidden" name="aksi" value="test">
  <input name="test_target" class="form-control mr-2" placeholder="08xx / 628xx" required>
  <button class="btn btn-info">Kirim Tes</button>
</form>
</div></div>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
