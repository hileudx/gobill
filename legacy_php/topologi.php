<?php
// Halaman Topologi: daftar ODP (nama ODP + titik koordinat). CRUD sederhana, khusus Super Admin.
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';

// ---- Parse koordinat teks -> [lat, lng] bila memuat 2 angka valid ----
function odp_parse_latlng(?string $s): array {
    $s = trim((string)$s);
    if ($s === '') return [null, null];
    // cari pasangan lat,lng; abaikan noise seperti "api=1", zoom "17z", atau label
    if (preg_match('/(-?\d{1,3}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)/', $s, $m)) {
        $lat = (float)$m[1]; $lng = (float)$m[2];
        if ($lat >= -90 && $lat <= 90 && $lng >= -180 && $lng <= 180) return [$lat, $lng];
    }
    return [null, null];
}

// ---- Handle POST (Super Admin & Teknisi) ----
if ($_SERVER['REQUEST_METHOD'] === 'POST' && (isSuperAdmin() || isTeknisi())) {
    $action = $_POST['action'] ?? '';
    if ($action === 'delete') {
        $id = (int)($_POST['id'] ?? 0);
        if ($id > 0) $pdo->prepare("DELETE FROM odp WHERE id=?")->execute([$id]);
        $_SESSION['flash'] = ['type' => 'success', 'message' => 'ODP dihapus.'];
        header('Location: topologi.php'); exit;
    }
    $nama = trim($_POST['nama_odp'] ?? '');
    $koordinat = trim($_POST['koordinat'] ?? '');
    if ($nama === '') {
        $_SESSION['flash'] = ['type' => 'error', 'message' => 'Nama ODP wajib diisi.'];
        header('Location: topologi.php'); exit;
    }
    [$lat, $lng] = odp_parse_latlng($koordinat);
    if ($action === 'add') {
        $pdo->prepare("INSERT INTO odp (nama_odp, koordinat, latitude, longitude) VALUES (?,?,?,?)")
            ->execute([$nama, $koordinat === '' ? null : $koordinat, $lat, $lng]);
        $_SESSION['flash'] = ['type' => 'success', 'message' => "ODP '$nama' ditambahkan."];
    } elseif ($action === 'edit') {
        $id = (int)($_POST['id'] ?? 0);
        if ($id > 0) {
            $pdo->prepare("UPDATE odp SET nama_odp=?, koordinat=?, latitude=?, longitude=? WHERE id=?")
                ->execute([$nama, $koordinat === '' ? null : $koordinat, $lat, $lng, $id]);
            $_SESSION['flash'] = ['type' => 'success', 'message' => "ODP '$nama' diperbarui."];
        }
    }
    header('Location: topologi.php'); exit;
}

$rows = $pdo->query("SELECT * FROM odp ORDER BY nama_odp ASC")->fetchAll();
$total = count($rows);
?>

<?php $access = isSuperAdmin() || isTeknisi(); if (!$access): ?>
<div class="alert alert-danger mt-3"><i class="fas fa-lock mr-1"></i>Akses ditolak: halaman Topologi hanya untuk <b>Super Admin & Teknisi</b>.</div>
<?php else: ?>
<div class="card">
  <div class="card-header"><h5 class="mb-0"><i class="fas fa-project-diagram mr-2"></i>Topologi — Daftar ODP (<?= $total ?>)</h5></div>
  <div class="card-body">
    <p class="text-muted mb-3">Catat ODP (Optical Distribution Point) dan titik koordinatnya. Format koordinat bebas, contoh <code>-6.894505, 107.532571</code>. Bila link Google Maps ditempel, koordinat diekstrak otomatis. Titik ODP bisa ditautkan ke peta saat dibuka.</p>

    <button type="button" class="btn btn-primary mb-3" data-toggle="modal" data-target="#modalOdp">+ Tambah ODP</button>

    <div class="table-responsive p-2">
      <table id="tblOdp" class="table table-bordered table-striped table-sm" style="width:100%">
        <thead><tr><th>#</th><th>Nama ODP</th><th>Koordinat (Titik)</th><th>Peta</th><th>Aksi</th></tr></thead>
        <tbody>
        <?php foreach ($rows as $k => $o):
            $hasLat = $o['latitude'] !== null && $o['longitude'] !== null;
            $mapUrl = $hasLat
                ? 'https://www.google.com/maps?q=' . $o['latitude'] . ',' . $o['longitude']
                : ($o['koordinat'] ? 'https://www.google.com/maps/search/?api=1&query=' . urlencode($o['koordinat']) : null);
        ?>
          <tr><td><?= $k + 1 ?></td>
          <td><b><?= htmlspecialchars($o['nama_odp']) ?></b></td>
          <td><?= htmlspecialchars($o['koordinat'] ?: '-') ?>
              <?php if ($hasLat): ?><br><small class="text-muted">lat <?= $o['latitude'] ?>, lng <?= $o['longitude'] ?></small><?php endif; ?></td>
          <td><?php if ($mapUrl): ?><a href="<?= htmlspecialchars($mapUrl) ?>" target="_blank" rel="noopener"><i class="fas fa-map-marker-alt mr-1"></i>Buka peta</a><?php else: ?><span class="text-muted">-</span><?php endif; ?></td>
          <td style="white-space:nowrap">
            <button class="btn btn-sm btn-info" data-toggle="modal" data-target="#modalOdp"
              data-id="<?= $o['id'] ?>" data-nama="<?= htmlspecialchars($o['nama_odp'], ENT_QUOTES) ?>" data-koordinat="<?= htmlspecialchars($o['koordinat'] ?? '', ENT_QUOTES) ?>" title="Edit"><i class="fas fa-pencil-alt"></i></button>
            <form method="post" style="display:inline" onsubmit="return confirm('Hapus ODP <?= htmlspecialchars(addslashes($o['nama_odp'])) ?>?')">
              <input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="<?= $o['id'] ?>">
              <button type="submit" class="btn btn-sm btn-danger" title="Hapus"><i class="fas fa-trash"></i></button>
            </form>
          </td></tr>
        <?php endforeach; ?>
        <?php if (!$rows): ?><tr><td colspan="5" class="text-center text-muted">Belum ada data ODP. Klik "+ Tambah ODP".</td></tr><?php endif; ?>
        </tbody>
      </table>
    </div>
  </div>
</div>

<!-- Modal tambah/edit ODP -->
<div class="modal fade" id="modalOdp" tabindex="-1" role="dialog" aria-labelledby="modalOdpLabel" aria-hidden="true">
  <div class="modal-dialog" role="document">
    <div class="modal-content">
      <form method="post">
        <div class="modal-header">
          <h5 class="modal-title" id="modalOdpLabel">Tambah ODP</h5>
          <button type="button" class="close" data-dismiss="modal" aria-label="Tutup"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="modal-body">
          <input type="hidden" name="id" id="odpId" value="0">
          <input type="hidden" name="action" id="odpAction" value="add">
          <div class="form-group"><label>Nama ODP</label><input name="nama_odp" id="odpNama" class="form-control" required placeholder="mis. ODP-01 Kp. Dadap"></div>
          <div class="form-group"><label>Titik Koordinat (opsional)</label><input name="koordinat" id="odpKoord" class="form-control" placeholder="mis. -6.894505, 107.532571">
            <small class="form-text text-muted">Format latitude, longitude. Bisa juga paste link Google Maps.</small></div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-dismiss="modal">Batal</button>
          <button type="submit" class="btn btn-primary" id="btnSaveOdp">Simpan</button>
        </div>
      </form>
    </div>
  </div>
</div>

<script>
$(function(){
  $('#tblOdp').DataTable({ responsive: true, autoWidth: false, language: window.DT_LANG || {} });
});
$('#modalOdp').on('show.bs.modal', function(e){
  const b = $(e.relatedTarget), m = $(this);
  const id = Number(b.data('id') || 0);
  const edit = id > 0;
  m.find('.modal-title').text(edit ? 'Edit ODP' : 'Tambah ODP');
  m.find('#odpAction').val(edit ? 'edit' : 'add');
  m.find('#odpId').val(edit ? id : 0);
  m.find('#odpNama').val(edit ? (b.data('nama') || '') : '');
  m.find('#odpKoord').val(edit ? (b.data('koordinat') || '') : '');
  m.find('#btnSaveOdp').text(edit ? 'Perbarui' : 'Simpan');
});
</script>
<?php endif; ?>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
