<?php
// Daftar user PPPoE yang aktif di MikroTik tapi tidak terdaftar sebagai pelanggan.
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/config/auth.php';
requireLogin();

// Adopsi user unmanaged menjadi pelanggan aktif (POST sebelum output HTML)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['aksi'] ?? '') === 'adopt') {
    $username = trim($_POST['username'] ?? '');
    $routerId = (int)($_POST['router_id'] ?? 0);
    $nama = trim($_POST['nama'] ?? '');
    $wa = trim($_POST['whatsapp'] ?? '');
    $alamat = trim($_POST['alamat'] ?? '');
    $packageId = (int)($_POST['package_id'] ?? 0);
    $ip = trim($_POST['ip'] ?? '');

    $fail = function (string $msg) {
        $_SESSION['flash'] = ['type' => 'error', 'message' => $msg];
        header('Location: unmanaged.php'); exit;
    };

    if ($username === '' || $nama === '') $fail('Nama dan username PPPoE wajib diisi.');
    $r = $pdo->prepare("SELECT id FROM routers WHERE id=?");
    $r->execute([$routerId]);
    if (!$r->fetch()) $fail('Router tidak ditemukan.');
    $p = $pdo->prepare("SELECT id FROM packages WHERE id=?");
    $p->execute([$packageId]);
    if (!$p->fetch()) $fail('Paket tidak valid.');

    $dup = $pdo->prepare("SELECT id FROM customers WHERE pppoe_username=?");
    $dup->execute([$username]);
    if ($dup->fetch()) $fail("User PPPoE $username sudah terdaftar sebagai pelanggan.");

    $ipVal = filter_var($ip, FILTER_VALIDATE_IP) ? $ip : null;
    try {
        $ins = $pdo->prepare("INSERT INTO customers (nama_pelanggan, alamat, whatsapp, pppoe_username, router_id, package_id, status, ip, status_koneksi, last_seen)
            VALUES (?,?,?,?,?,?,'aktif',?,'online',NOW())");
        $ins->execute([$nama, $alamat, $wa, $username, $routerId, $packageId, $ipVal]);
    } catch (Throwable $e) {
        $fail('Gagal menyimpan: ' . $e->getMessage());
    }
    $_SESSION['flash'] = ['type' => 'success', 'message' => "User $username berhasil diadopsi sebagai pelanggan aktif."];
    header('Location: unmanaged.php'); exit;
}

require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';
require_once __DIR__ . '/includes/noc_helper.php';

$live = getMikrotikActiveSessions($pdo);
$unmanaged = getUnmanagedSessions($pdo, $live['sessions']);
$rows = $unmanaged['list'];
$down = array_filter($live['routers'], fn($r) => !$r['ok']);
$packages = $pdo->query("SELECT * FROM packages ORDER BY nama_paket ASC")->fetchAll();
?>
<?php if ($down): ?>
<div class="alert alert-warning">Tidak dapat membaca <?= count($down) ?> router: <b><?= htmlspecialchars(implode(', ', array_column($down, 'name'))) ?></b>. Data di bawah mungkin tidak lengkap.</div>
<?php endif; ?>
<div class="card"><div class="card-body table-responsive p-2">
<table id="tblUnmanaged" class="table table-bordered table-striped table-sm" style="width:100%">
<thead><tr><th>Router</th><th>User PPPoE</th><th>IP</th><th>Service</th><th>Uptime</th><th>Aksi</th></tr></thead>
<tbody>
<?php foreach($rows as $s): ?>
<tr><td><?= htmlspecialchars($s['router_name']) ?></td><td><?= htmlspecialchars($s['username']) ?></td>
<td><?= htmlspecialchars($s['ip']) ?></td><td><?= htmlspecialchars($s['service']) ?></td>
<td><?= htmlspecialchars($s['uptime']) ?></td>
<td style="white-space:nowrap">
<button class="btn btn-sm btn-info" onclick="remoteUnmanaged(<?= (int)$s['router_id'] ?>, '<?= htmlspecialchars($s['username'], ENT_QUOTES) ?>')">Remote</button>
<button class="btn btn-sm btn-success" data-toggle="modal" data-target="#modalAdopt"
  data-username="<?= htmlspecialchars($s['username'], ENT_QUOTES) ?>"
  data-router="<?= (int)$s['router_id'] ?>" data-routername="<?= htmlspecialchars($s['router_name'], ENT_QUOTES) ?>"
  data-ip="<?= htmlspecialchars($s['ip'], ENT_QUOTES) ?>">Import</button>
</td></tr>
<?php endforeach; ?>
</tbody>
</table>
</div></div>

<div class="modal fade" id="modalAdopt" tabindex="-1" role="dialog" aria-labelledby="modalAdoptLabel" aria-hidden="true">
  <div class="modal-dialog" role="document">
    <div class="modal-content">
      <form method="post">
        <input type="hidden" name="aksi" value="adopt">
        <input type="hidden" name="username">
        <input type="hidden" name="router_id">
        <input type="hidden" name="ip">
        <div class="modal-header">
          <h5 class="modal-title" id="modalAdoptLabel">Adopsi ke Pelanggan Aktif</h5>
          <button type="button" class="close" data-dismiss="modal" aria-label="Tutup"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="modal-body">
          <div class="form-group"><label>User PPPoE</label><input class="form-control adopt-pppoe" readonly disabled></div>
          <div class="form-group"><label>Router / IP</label><input class="form-control adopt-router" readonly disabled></div>
          <div class="form-group"><label>Nama Pelanggan</label><input name="nama" class="form-control" required></div>
          <div class="form-group"><label>HP / WhatsApp</label><input name="whatsapp" class="form-control" placeholder="08xx"></div>
          <div class="form-group"><label>Alamat</label><input name="alamat" class="form-control"></div>
          <div class="form-group"><label>Paket</label>
            <select name="package_id" class="form-control" required><option value="">- Paket -</option><?php foreach($packages as $p): ?><option value="<?= $p['id'] ?>"><?= htmlspecialchars($p['nama_paket']) ?></option><?php endforeach; ?></select>
          </div>
          <small class="form-text text-muted">Pelanggan dibuat dengan status <b>aktif</b> dan IP tersinkron dari sesi saat ini.</small>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-dismiss="modal">Batal</button>
          <button type="submit" class="btn btn-success">Adopsi</button>
        </div>
      </form>
    </div>
  </div>
</div>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
<script>
$(function(){
  $('#tblUnmanaged').DataTable({ responsive: true, autoWidth: false, language: window.DT_LANG || {} });
  $('#modalAdopt').on('show.bs.modal', function(e){
    var b = $(e.relatedTarget), m = $(this);
    m.find('[name=username]').val(b.data('username'));
    m.find('[name=router_id]').val(b.data('router'));
    m.find('[name=ip]').val(b.data('ip'));
    m.find('.adopt-pppoe').val(b.data('username'));
    m.find('.adopt-router').val(b.data('routername') + ' / ' + b.data('ip'));
  });
});
async function remoteUnmanaged(routerId, username){
  Swal.fire({ title: 'Menyiapkan remote...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    const r = await fetch('api/remote_forward.php',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'router_id='+encodeURIComponent(routerId)+'&username='+encodeURIComponent(username)});
    const txt = await r.text();
    let j;
    try { j = JSON.parse(txt); }
    catch(e) { Swal.fire('Error', 'Server tidak balas JSON (HTTP '+r.status+')', 'error'); return; }
    if (j.success) {
      Swal.fire({
        title: 'Remote Siap',
        html: 'Akses perangkat:<br><b>' + j.url + '</b><br><small>(' + j.ip + ':80 via port ' + j.port + ')</small>',
        icon: 'success',
        showCancelButton: true,
        confirmButtonText: 'Buka',
        cancelButtonText: 'Tutup'
      }).then(function(x){ if (x.isConfirmed) window.open(j.url, '_blank'); });
    } else {
      await Swal.fire('Gagal', j.message, 'error');
      if (r.status === 401) location.href = 'login.php';
    }
  } catch(e) { Swal.fire('Error', 'Gagal konek ke server: '+e.message, 'error'); }
}
</script>
