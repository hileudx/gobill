<?php
// Template pesan WhatsApp (khusus Super Admin)
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/config/auth.php';
requireRole(['super_admin']);
require_once __DIR__ . '/config/wa.php';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';

$msg = null;
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    wa_save('wa_tpl_tagihan', trim($_POST['wa_tpl_tagihan'] ?? ''));
    wa_save('wa_tpl_kwitansi', trim($_POST['wa_tpl_kwitansi'] ?? ''));
    wa_save('wa_tpl_aktivasi', trim($_POST['wa_tpl_aktivasi'] ?? ''));
    wa_save('wa_tpl_reminder', trim($_POST['wa_tpl_reminder'] ?? ''));
    wa_save('wa_salam_list', trim($_POST['wa_salam_list'] ?? ''));
    $_SESSION['flash'] = ['type' => 'success', 'message' => 'Template pesan disimpan.'];
    header('Location: wa_templates.php');
    exit;
}

$cfg = [
    'tpl_tagihan' => wa_setting('wa_tpl_tagihan', '') ?: wa_default_tpl('wa_tpl_tagihan'),
    'tpl_kwitansi' => wa_setting('wa_tpl_kwitansi', '') ?: wa_default_tpl('wa_tpl_kwitansi'),
    'tpl_aktivasi' => wa_setting('wa_tpl_aktivasi', '') ?: wa_default_tpl('wa_tpl_aktivasi'),
    'tpl_reminder' => wa_setting('wa_tpl_reminder', '') ?: wa_default_tpl('wa_tpl_reminder'),
    'salam' => wa_setting('wa_salam_list', '') ?: "Halo\nHai\nAssalamualaikum",
];
?>
<div class="card"><div class="card-body">
<form method="post">
  <h6 class="text-primary"><i class="fas fa-file-alt mr-1"></i>Template Pesan</h6>
  <div class="form-group"><label>Template Tagihan</label><textarea name="wa_tpl_tagihan" class="form-control" rows="3"><?= htmlspecialchars($cfg['tpl_tagihan']) ?></textarea>
    <small class="form-text text-muted">Variabel: {salam} {nama} {periode} {nominal} {nomor} {jatuh_tempo}</small></div>
  <div class="form-group"><label>Template Kwitansi</label><textarea name="wa_tpl_kwitansi" class="form-control" rows="3"><?= htmlspecialchars($cfg['tpl_kwitansi']) ?></textarea>
    <small class="form-text text-muted">Variabel: {salam} {nama} {periode} {nominal} {nomor} {tanggal_lunas} {admin}</small></div>
  <div class="form-group"><label>Template Aktivasi Pelanggan Baru</label><textarea name="wa_tpl_aktivasi" class="form-control" rows="5"><?= htmlspecialchars($cfg['tpl_aktivasi']) ?></textarea>
    <small class="form-text text-muted">Dikirim otomatis saat pelanggan berhasil ditambahkan. Variabel: {nama} {ppp} {salam}</small></div>
  <div class="form-group"><label>Template Reminder (Hari Terakhir Tagihan)</label><textarea name="wa_tpl_reminder" class="form-control" rows="4"><?= htmlspecialchars($cfg['tpl_reminder']) ?></textarea>
    <small class="form-text text-muted">Dipakai menu <b>Reminder WA</b> (dikirim manual, bukan cron). Variabel: {salam} {nama} {periode} {nominal} {nomor} {jatuh_tempo}</small></div>
  <div class="form-group"><label>Variasi salam (satu per baris, dipilih acak)</label><textarea name="wa_salam_list" class="form-control" rows="3"><?= htmlspecialchars($cfg['salam']) ?></textarea>
    <small class="form-text text-muted">Gunakan variabel {salam} di template agar pesan tidak identik semua.</small></div>
  <button class="btn btn-primary">Simpan Template</button>
</form>
</div></div>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
