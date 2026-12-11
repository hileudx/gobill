<?php
// CRUD Data Paket Layanan (sinkron dengan Profile MikroTik)
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/config/auth.php';
requireRole(['super_admin']);
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!empty($_POST['id'])) {
        $stmt = $pdo->prepare("UPDATE packages SET nama_paket=?, harga=?, profile_mikrotik=? WHERE id=?");
        $stmt->execute([$_POST['name'], $_POST['price'], $_POST['mikrotik_profile'], (int)$_POST['id']]);
        $_SESSION['flash'] = ['type' => 'success', 'message' => 'Paket berhasil diubah'];
        header('Location: packages.php'); exit;
    }
    $stmt = $pdo->prepare("INSERT INTO packages (nama_paket, harga, profile_mikrotik) VALUES (?,?,?)");
    $stmt->execute([$_POST['name'], $_POST['price'], $_POST['mikrotik_profile']]);
    $_SESSION['flash'] = ['type' => 'success', 'message' => 'Paket berhasil ditambahkan'];
    header('Location: packages.php'); exit;
}
if (isset($_GET['delete'])) {
    $pdo->prepare("DELETE FROM packages WHERE id=?")->execute([(int)$_GET['delete']]);
    $_SESSION['flash'] = ['type' => 'success', 'message' => 'Paket berhasil dihapus'];
    header('Location: packages.php'); exit;
}
$rows = $pdo->query("SELECT * FROM packages ORDER BY harga ASC")->fetchAll();
?>
<button type="button" class="btn btn-primary mb-3" data-toggle="modal" data-target="#modalPaket">+ Tambah Paket</button>

<div class="modal fade" id="modalPaket" tabindex="-1" role="dialog" aria-labelledby="modalPaketLabel" aria-hidden="true">
  <div class="modal-dialog" role="document">
    <div class="modal-content">
      <form method="post">
        <div class="modal-header">
          <h5 class="modal-title" id="modalPaketLabel">Tambah Paket</h5>
          <button type="button" class="close" data-dismiss="modal" aria-label="Tutup"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="modal-body">
          <div class="form-group"><label>Nama Paket</label><input name="name" class="form-control" placeholder="Nama paket" required></div>
          <div class="form-group"><label>Harga</label><input name="price" type="number" class="form-control" placeholder="Harga" required></div>
          <div class="form-group"><label>Profile MikroTik</label><input name="mikrotik_profile" class="form-control" placeholder="Profile MikroTik (mis. 10Mbps)" required></div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-dismiss="modal">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan</button>
        </div>
      </form>
    </div>
  </div>
</div>
<div class="card"><div class="card-body table-responsive p-2">
<table id="tblPackages" class="table table-bordered table-striped table-sm" style="width:100%">
<thead><tr><th>Nama</th><th>Harga</th><th>Profile MikroTik</th><th>Aksi</th></tr></thead>
<tbody>
<?php foreach($rows as $p): ?>
<tr><td><?= htmlspecialchars($p['nama_paket']) ?></td><td>Rp <?= number_format((float)$p['harga']) ?></td>
<td><?= htmlspecialchars($p['profile_mikrotik']) ?></td><td style="white-space:nowrap">
<button class="btn btn-sm btn-warning" data-toggle="modal" data-target="#modalEditPaket"
  data-id="<?= $p['id'] ?>" data-name="<?= htmlspecialchars($p['nama_paket']) ?>"
  data-price="<?= htmlspecialchars($p['harga']) ?>" data-profile="<?= htmlspecialchars($p['profile_mikrotik']) ?>">Edit</button>
<a class="btn btn-sm btn-danger" href="?delete=<?= $p['id'] ?>" data-confirm-delete="paket ini">Hapus</a></td></tr>
<?php endforeach; ?>
</tbody>
</table>
</div></div>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
<div class="modal fade" id="modalEditPaket" tabindex="-1" role="dialog" aria-labelledby="modalEditPaketLabel" aria-hidden="true">
  <div class="modal-dialog" role="document">
    <div class="modal-content">
      <form method="post">
        <div class="modal-header">
          <h5 class="modal-title" id="modalEditPaketLabel">Edit Paket</h5>
          <button type="button" class="close" data-dismiss="modal" aria-label="Tutup"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="modal-body">
          <input type="hidden" name="id">
          <div class="form-group"><label>Nama Paket</label><input name="name" class="form-control" required></div>
          <div class="form-group"><label>Harga</label><input name="price" type="number" class="form-control" required></div>
          <div class="form-group"><label>Profile MikroTik</label><input name="mikrotik_profile" class="form-control" required></div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-dismiss="modal">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan</button>
        </div>
      </form>
    </div>
  </div>
</div>
<script>
$(function(){
  $('#tblPackages').DataTable({ responsive: true, autoWidth: false, language: window.DT_LANG || {} });
  $('#modalEditPaket').on('show.bs.modal', function(e){
    var b = $(e.relatedTarget), m = $(this);
    m.find('[name=id]').val(b.data('id'));
    m.find('[name=name]').val(b.data('name'));
    m.find('[name=price]').val(b.data('price'));
    m.find('[name=mikrotik_profile]').val(b.data('profile'));
  });
});
</script>
