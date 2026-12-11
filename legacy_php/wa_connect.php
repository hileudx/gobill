<?php
// Sambungkan device GOWA via QR code langsung di web ini (khusus Super Admin).
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/config/auth.php';
requireRole(['super_admin']);
require_once __DIR__ . '/config/wa.php';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';

$base = wa_gowa_base();
$device = trim((string)wa_setting('wa_device_id', ''));
$gowa = ($base !== '') ? wa_gowa_status() : null;
?>
<div class="card"><div class="card-body">
  <h5 class="mb-1"><i class="fab fa-whatsapp mr-2"></i>Sambungkan Device GOWA</h5>
  <p class="text-muted mb-3">Scan QR langsung dari halaman ini. Tidak perlu membuka dashboard GOWA.</p>

  <?php if ($base === ''): ?>
    <div class="alert alert-warning">
      <b>Base URL GOWA belum diisi.</b> Isi Base URL GOWA di <a href="wa_settings.php">WhatsApp → Pengaturan</a>, lalu kembali ke halaman ini.
    </div>
  <?php endif; ?>

  <div class="card mb-3"><div class="card-body">
    <p class="mb-2">Status gateway: <span class="badge badge-<?= ($gowa && $gowa['ok']) ? 'success' : 'secondary' ?>"><?= ($gowa && $gowa['ok']) ? 'TERHUBUNG' : 'TIDAK TERHUBUNG' ?></span>
    <span class="ml-2">Device ID: <code><?= htmlspecialchars($device !== '' ? $device : 'default') ?></code></span></p>
    <?php if ($gowa): ?><p class="mb-0 small text-muted"><?= htmlspecialchars($gowa['message']) ?></p><?php endif; ?>
    <button type="button" class="btn btn-outline-primary mt-2" onclick="location.reload()"><i class="fas fa-sync-alt mr-1"></i>Perbarui Status</button>
  </div></div>

  <button type="button" id="btnBuatQr" class="btn btn-primary" onclick="buatQr()" <?= $base === '' ? 'disabled' : '' ?>>
    <i class="fas fa-qrcode mr-1"></i>Buat QR Baru
  </button>
  <button type="button" class="btn btn-secondary ml-2" onclick="location.reload()">Perbarui Status</button>

  <div id="qrArea" class="mt-4 text-center" style="display:none">
    <div class="d-inline-block border rounded p-3 bg-white">
      <img id="qrImage" alt="QR Code GOWA" style="max-width:320px;width:100%;height:auto">
    </div>
    <p id="qrInfo" class="text-muted mt-2 mb-0"></p>
  </div>

  <div class="alert alert-secondary mt-4 mb-0">
    <b>Cara pakai di HP:</b> WhatsApp → <b>Perangkat Tertaut</b> / <b>Linked Devices</b> → <b>Tautkan Perangkat</b> / <b>Link a Device</b> → scan QR ini.
    Setelah scan, klik <b>Perbarui Status</b>. QR GOWA biasanya hanya berlaku sebentar; buat QR baru jika kedaluwarsa.
  </div>
</div></div>

<script>
async function buatQr(){
  const btn = document.getElementById('btnBuatQr');
  btn.disabled = true;
  try {
    const r = await fetch('api/gowa_qr.php?action=start&t=' + Date.now(), { method: 'GET' });
    const txt = await r.text();
    let j; try { j = JSON.parse(txt); }
    catch(e) { Swal.fire('Error', 'Server tidak balas JSON (HTTP '+r.status+'). Isi: '+txt.slice(0,300), 'error'); return; }
    if (!j.success) { Swal.fire('Gagal membuat QR', j.message || 'Unknown error', 'error'); return; }
    document.getElementById('qrImage').src = j.qr_image_url + '&t=' + Date.now();
    document.getElementById('qrArea').style.display = 'block';
    document.getElementById('qrInfo').textContent = 'Device ID: ' + (j.device_id || 'default') + (j.qr_duration ? ' • QR berlaku sekitar ' + j.qr_duration + ' detik' : '');
  } catch(e) {
    Swal.fire('Error', 'Gagal konek ke server: ' + e.message, 'error');
  } finally {
    btn.disabled = <?= $base === '' ? 'true' : 'false' ?>;
  }
}
</script>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
