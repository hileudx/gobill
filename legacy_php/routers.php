<?php
// CRUD Data Router (IP, Username, Password, Port API)
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/config/auth.php';
requireRole(['super_admin']);
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!empty($_POST['id'])) {
        if (trim($_POST['password'] ?? '') !== '') {
            $stmt = $pdo->prepare("UPDATE routers SET lokasi_site=?, ip_address=?, api_username=?, api_password=?, api_port=? WHERE id=?");
            $stmt->execute([$_POST['name'], $_POST['ip'], $_POST['username'], $_POST['password'], $_POST['port'] ?: 8728, (int)$_POST['id']]);
        } else {
            $stmt = $pdo->prepare("UPDATE routers SET lokasi_site=?, ip_address=?, api_username=?, api_port=? WHERE id=?");
            $stmt->execute([$_POST['name'], $_POST['ip'], $_POST['username'], $_POST['port'] ?: 8728, (int)$_POST['id']]);
        }
        $_SESSION['flash'] = ['type' => 'success', 'message' => 'Router berhasil diubah'];
        header('Location: routers.php'); exit;
    }
    $stmt = $pdo->prepare("INSERT INTO routers (lokasi_site, ip_address, api_username, api_password, api_port, status) VALUES (?,?,?,?,?, 'unknown')");
    $stmt->execute([$_POST['name'], $_POST['ip'], $_POST['username'], $_POST['password'], $_POST['port'] ?: 8728]);
    $_SESSION['flash'] = ['type' => 'success', 'message' => 'Router berhasil ditambahkan'];
    header('Location: routers.php'); exit;
}
if (isset($_GET['delete'])) {
    $pdo->prepare("DELETE FROM routers WHERE id=?")->execute([(int)$_GET['delete']]);
    $_SESSION['flash'] = ['type' => 'success', 'message' => 'Router berhasil dihapus'];
    header('Location: routers.php'); exit;
}
$rows = $pdo->query("SELECT * FROM routers ORDER BY id DESC")->fetchAll();
?>
<button type="button" class="btn btn-primary mb-3" data-toggle="modal" data-target="#modalRouter">+ Tambah Router</button>

<div class="modal fade" id="modalRouter" tabindex="-1" role="dialog" aria-labelledby="modalRouterLabel" aria-hidden="true">
  <div class="modal-dialog" role="document">
    <div class="modal-content">
      <form method="post">
        <div class="modal-header">
          <h5 class="modal-title" id="modalRouterLabel">Tambah Router</h5>
          <button type="button" class="close" data-dismiss="modal" aria-label="Tutup"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="modal-body">
          <div class="form-group"><label>Nama / Lokasi</label><input name="name" class="form-control" placeholder="Nama" required></div>
          <div class="form-group"><label>IP</label><input name="ip" class="form-control" placeholder="IP" required></div>
          <div class="form-group"><label>API User</label><input name="username" class="form-control" placeholder="API User" required></div>
          <div class="form-group"><label>API Password</label><input name="password" class="form-control" placeholder="API Pass"></div>
          <div class="form-group"><label>Port API</label><input name="port" class="form-control" placeholder="8728" value="8728"></div>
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
<table id="tblRouters" class="table table-bordered table-striped table-sm" style="width:100%">
<thead><tr><th>Nama</th><th>IP</th><th>User</th><th>Port</th><th>Status</th><th>Last Check</th><th>Aksi</th></tr></thead>
<tbody>
<?php foreach($rows as $r): ?>
<tr><td><?= htmlspecialchars($r['lokasi_site'] ?? '-') ?></td><td><?= htmlspecialchars($r['ip_address']) ?></td>
<td><?= htmlspecialchars($r['api_username']) ?></td><td><?= htmlspecialchars($r['api_port']) ?></td>
<td><?= htmlspecialchars($r['status'] ?? '-') ?></td><td><?= htmlspecialchars($r['last_check'] ?? '-') ?></td>
<td style="white-space:nowrap"><button class="btn btn-sm btn-warning" data-toggle="modal" data-target="#modalEditRouter"
  data-id="<?= $r['id'] ?>" data-name="<?= htmlspecialchars($r['lokasi_site'] ?? '') ?>"
  data-ip="<?= htmlspecialchars($r['ip_address']) ?>" data-username="<?= htmlspecialchars($r['api_username']) ?>"
  data-port="<?= htmlspecialchars($r['api_port']) ?>">Edit</button>
<button class="btn btn-sm btn-info" onclick="testRouter(<?= $r['id'] ?>)">Tes</button> <a class="btn btn-sm btn-danger" href="?delete=<?= $r['id'] ?>" data-confirm-delete="router ini">Hapus</a></td></tr>
<?php endforeach; ?>
</tbody>
</table>
</div></div>
<script>
async function testRouter(id){
  Swal.fire({ title: 'Mengetes router...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    const r = await fetch('api/mikrotik_test.php',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'router_id='+encodeURIComponent(id)});
    const txt = await r.text();
    let j;
    try { j = JSON.parse(txt); }
    catch(e) { Swal.fire('Error', 'Server tidak balas JSON (HTTP '+r.status+'). Isi: '+txt.slice(0,300), 'error'); return; }
    if (j.success) {
      await Swal.fire('Terkoneksi', j.message || 'Koneksi OK', 'success');
      location.reload();
    } else {
      await Swal.fire('Gagal', j.message || 'Koneksi gagal', 'error');
      if (r.status === 401) location.href = 'login.php';
      else location.reload();
    }
  } catch(e) { Swal.fire('Error', 'Gagal konek ke server: '+e.message, 'error'); }
}
</script>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
<div class="modal fade" id="modalEditRouter" tabindex="-1" role="dialog" aria-labelledby="modalEditRouterLabel" aria-hidden="true">
  <div class="modal-dialog" role="document">
    <div class="modal-content">
      <form method="post">
        <div class="modal-header">
          <h5 class="modal-title" id="modalEditRouterLabel">Edit Router</h5>
          <button type="button" class="close" data-dismiss="modal" aria-label="Tutup"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="modal-body">
          <input type="hidden" name="id">
          <div class="form-group"><label>Nama / Lokasi</label><input name="name" class="form-control" required></div>
          <div class="form-group"><label>IP</label><input name="ip" class="form-control" required></div>
          <div class="form-group"><label>API User</label><input name="username" class="form-control" required></div>
          <div class="form-group"><label>API Password</label><input name="password" class="form-control" placeholder="Kosongkan jika tidak diubah"></div>
          <div class="form-group"><label>Port API</label><input name="port" class="form-control" value="8728"></div>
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
  $('#tblRouters').DataTable({ responsive: true, autoWidth: false, language: window.DT_LANG || {} });
  $('#modalEditRouter').on('show.bs.modal', function(e){
    var b = $(e.relatedTarget), m = $(this);
    m.find('[name=id]').val(b.data('id'));
    m.find('[name=name]').val(b.data('name'));
    m.find('[name=ip]').val(b.data('ip'));
    m.find('[name=username]').val(b.data('username'));
    m.find('[name=password]').val('');
    m.find('[name=port]').val(b.data('port'));
  });
});
</script>
