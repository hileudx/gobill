<?php
// Halaman Buat Tagihan Massal (Super Admin):
// Buat tagihan sekaligus untuk pelanggan yang belum punya tagihan pada periode terpilih.
// Opsional antrekan WA untuk tagihan yang baru dibuat; dipicu manual dari web.
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';
require_once __DIR__ . '/config/wa.php';

// ---- Filter (GET) ----
$periode = preg_match('/^\d{4}-\d{2}$/', $_GET['periode'] ?? '') ? $_GET['periode'] : date('Y-m');
$batas = preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['batas'] ?? '') ? $_GET['batas'] : $periode . '-11';
$scope = in_array($_GET['scope'] ?? 'aktif', ['aktif', 'isolir', 'semua'], true) ? $_GET['scope'] : 'aktif';

// ---- Daftar periode utk dropdown ----
$periodes = $pdo->query("SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24")->fetchAll();

// ---- WA status ----
$waOn = (int)wa_setting('wa_enabled', 0) === 1;

$access = isSuperAdmin();
if ($access):
?>
<div class="card">
  <div class="card-header"><h5 class="mb-0"><i class="fas fa-sack-dollar mr-2"></i>Buat Tagihan Massal — Periode <b><?= htmlspecialchars($periode) ?></b></h5></div>
  <div class="card-body">
    <div class="alert alert-secondary"><b>Buat tagihan baru untuk pelanggan yang belum punya tagihan pada periode terpilih.</b> Dipicu manual dari tombol di halaman ini, tanpa cron.</div>
    <form method="get" class="form-inline m-2 mb-4">
      <div class="form-group mr-2 mb-2"><label class="mr-1">Periode</label>
        <select name="periode" id="fPeriode" class="form-control"><?php
          $opts = array_column($periodes, 'periode_bulan');
          if (!in_array(date('Y-m'), $opts, true)) $opts[] = date('Y-m');
          rsort($opts);
          foreach ($opts as $p): ?><option value="<?= htmlspecialchars($p) ?>" <?= $p === $periode ? 'selected' : '' ?>><?= htmlspecialchars($p) ?></option><?php endforeach;
        ?></select>
      </div>
      <div class="form-group mr-2 mb-2"><label class="mr-1">Jatuh Tempo</label>
        <input type="date" name="batas" id="fBatas" class="form-control" value="<?= htmlspecialchars($batas) ?>">
      </div>
      <div class="form-group mr-2 mb-2"><label class="mr-1">Pelanggan</label>
        <select name="scope" class="form-control">
          <option value="aktif" <?= $scope === 'aktif' ? 'selected' : '' ?>>Hanya Aktif</option>
          <option value="isolir" <?= $scope === 'isolir' ? 'selected' : '' ?>>Hanya Isolir</option>
          <option value="semua" <?= $scope === 'semua' ? 'selected' : '' ?>>Semua (Aktif+Isolir)</option>
        </select>
      </div>
      <button type="submit" class="btn btn-primary mb-2"><i class="fas fa-sync-alt mr-1"></i>Tampilkan</button>
    </form>

    <?php if (!$waOn): ?>
    <div class="alert alert-warning"><i class="fas fa-exclamation-triangle mr-1"></i>
      <b>Gateway WhatsApp sedang NONAKTIF.</b> Pesan tetap bisa diantrekan, namun baru terkirim setelah WhatsApp diaktifkan kembali di menu WhatsApp.</div>
    <?php endif; ?>

<?php
if ($scope === 'aktif') $in = "('aktif')";
elseif ($scope === 'isolir') $in = "('isolir')";
else $in = "('aktif','isolir')";

// Pelanggan yang BELUM punya tagihan periode ini
$belum = $pdo->query("SELECT c.id, c.nama_pelanggan, c.whatsapp, c.status AS cstatus, p.nama_paket, p.harga
    FROM customers c JOIN packages p ON p.id = c.package_id
    WHERE c.status IN $in
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = c.id AND i.periode_bulan = '$periode')
    ORDER BY c.nama_pelanggan")->fetchAll();
$belumTotal = array_sum(array_map(fn($r) => (float)$r['harga'], $belum));
?>

    <h6 class="text-primary"><i class="fas fa-file-invoice mr-1"></i>Pelanggan Belum Punya Tagihan Periode Ini (<?= count($belum) ?> pelanggan — Rp <?= number_format($belumTotal) ?>)</h6>
    <div class="table-responsive p-2">
      <table class="table table-bordered table-striped table-sm" style="width:100%">
        <thead><tr><th>#</th><th>Nama</th><th>Paket</th><th>Nominal</th><th>Status</th><th>No. WA</th></tr></thead>
        <tbody>
        <?php foreach ($belum as $k => $b): ?>
          <tr><td><?= $k + 1 ?></td><td><?= htmlspecialchars($b['nama_pelanggan']) ?></td>
          <td><?= htmlspecialchars($b['nama_paket'] ?? '-') ?></td>
          <td>Rp <?= number_format((float)$b['harga']) ?></td>
          <td><span class="badge badge-<?= $b['cstatus'] === 'aktif' ? 'success' : 'warning' ?>"><?= $b['cstatus'] ?></span></td>
          <td><?= htmlspecialchars($b['whatsapp'] ?: '-') ?></td></tr>
        <?php endforeach; ?>
        <?php if (!$belum): ?><tr><td colspan="6" class="text-center text-muted">Semua pelanggan dalam scope sudah punya tagihan periode ini.</td></tr><?php endif; ?>
        </tbody>
      </table>
    </div>
    <div class="mb-4">
      <button type="button" class="btn btn-primary" onclick="buatMassal()"><i class="fas fa-file-invoice mr-1"></i>Buat <?= count($belum) ?> Tagihan</button>
      <label class="ml-3"><input type="checkbox" id="cbWa" <?= $waOn ? 'checked' : 'disabled' ?>> Sekalian antrekan WA untuk tagihan yang baru dibuat</label>
      <?php if (!$waOn): ?><span class="text-muted">(WA nonaktif — hanya bisa antre, tidak kirim)</span><?php endif; ?>
    </div>
  </div>
</div>

<script>
const massaInfo = {
  periode: '<?= htmlspecialchars($periode) ?>',
  batas: '<?= htmlspecialchars($batas) ?>',
  belum: <?= count($belum) ?>,
  nominal: <?= (float)$belumTotal ?>
};
$(function(){
  $('#fPeriode').on('change', function(){
    const v = $(this).val();
    if (/^\d{4}-\d{2}$/.test(v)) $('#fBatas').val(v + '-11');
  });
});
async function buatMassal(){
  const pakaiWa = $('#cbWa').is(':checked') ? 1 : 0;
  const tanya = await Swal.fire({
    title: 'Buat Tagihan Massal?',
    text: massaInfo.belum + ' tagihan akan dibuat untuk periode ' + massaInfo.periode + ' (total ' + rupiah(massaInfo.nominal) + ')' + (pakaiWa ? ' + WA diantrekan.' : '.'),
    icon: 'question', showCancelButton: true,
    confirmButtonText: 'Ya, buat semua', cancelButtonText: 'Batal'
  });
  if (!tanya.isConfirmed) return;
  Swal.fire({ title: 'Memproses...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    const body = new URLSearchParams({ periode: massaInfo.periode, batas_bayar: massaInfo.batas, scope: '<?= htmlspecialchars($scope) ?>', wa: pakaiWa });
    const r = await fetch('api/inv_mass_generate.php', { method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body: body.toString() });
    const txt = await r.text();
    let j; try { j = JSON.parse(txt); }
    catch(e) { Swal.fire('Error', 'Server tidak balas JSON (HTTP '+r.status+'). Isi: '+txt.slice(0,300), 'error'); return; }
    if (j.success) { await Swal.fire('Berhasil', j.message, 'success'); location.reload(); }
    else { await Swal.fire('Gagal', j.message, 'error'); if (r.status === 401) location.href = 'login.php'; }
  } catch(e) { Swal.fire('Error', 'Gagal konek ke server: '+e.message, 'error'); }
}
function rupiah(n){ return 'Rp ' + Number(n).toLocaleString('id-ID'); }
</script>
<?php else: ?>
<div class="alert alert-danger mt-3"><i class="fas fa-lock mr-1"></i>Akses ditolak: halaman Buat Tagihan Massal hanya untuk <b>Super Admin</b>.</div>
<?php endif; ?>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
