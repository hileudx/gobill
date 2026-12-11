<?php
// CRUD Data Pelanggan & Pantauan NOC (Status & IP)
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/config/wa.php';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';

// Tambah (semua role login) / ubah / hapus (super admin)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isLoggedIn()) {
    // UPDATE pelanggan tetap khusus super admin (tanpa menyentuh user PPPoE di MikroTik)
    if (!empty($_POST['id'])) {
        requireRole(['super_admin']);
        $upd = $pdo->prepare("UPDATE customers SET nama_pelanggan=?, alamat=?, whatsapp=?, router_id=?, package_id=?, status=? WHERE id=?");
        $upd->execute([
            trim($_POST['name'] ?? ''),
            $_POST['address'] ?? '',
            $_POST['phone'] ?? '',
            $_POST['router_id'] ?: null,
            $_POST['package_id'],
            in_array($_POST['status'] ?? '', ['aktif', 'isolir'], true) ? $_POST['status'] : 'aktif',
            (int)$_POST['id'],
        ]);
        $_SESSION['flash'] = ['type' => 'success', 'message' => 'Pelanggan berhasil diubah'];
        header('Location: customers.php'); exit;
    }
    require_once __DIR__ . '/api/routeros_api.class.php';
    $nama = trim($_POST['name'] ?? '');
    $pppoe = trim($_POST['username_pppoe'] ?? '');
    $routerId = $_POST['router_id'] ?: null;
    $packageId = $_POST['package_id'];

    // Ambil profile MikroTik dari paket
    $pkgStmt = $pdo->prepare("SELECT profile_mikrotik FROM packages WHERE id=?");
    $pkgStmt->execute([$packageId]);
    $pkg = $pkgStmt->fetch();
    $profile = $pkg['profile_mikrotik'] ?? 'default';

    // Jika user PPPoE kosong: buat otomatis (pola YYYYMMDDHHMMSS, password = username) + daftarkan ke MikroTik
    if ($pppoe === '') {
        if (!$routerId) {
            $_SESSION['flash'] = ['type' => 'error', 'message' => 'Pilih router dulu untuk pembuatan user PPPoE otomatis.'];
            header('Location: customers.php'); exit;
        }
        // Generate username unik pola tahun-bulan-tanggal-jam-menit-detik
        $base = date('YmdHis');
        $cekU = $pdo->prepare("SELECT id FROM customers WHERE pppoe_username=?");
        $pppoe = $base;
        for ($n = 1; $n < 1000; $n++) {
            $try = ($n === 1) ? $base : $base . $n;
            $cekU->execute([$try]);
            if (!$cekU->fetch()) { $pppoe = $try; break; }
        }
        // Konek ke router tujuan
        $rStmt = $pdo->prepare("SELECT * FROM routers WHERE id=?");
        $rStmt->execute([$routerId]);
        $router = $rStmt->fetch();
        if (!$router) {
            $_SESSION['flash'] = ['type' => 'error', 'message' => 'Router tidak ditemukan.'];
            header('Location: customers.php'); exit;
        }
        $api = new RouterosAPI();
        try {
            $connected = $api->connect($router['ip_address'], $router['api_username'], $router['api_password'], (int)($router['api_port'] ?? 8728));
        } catch (Throwable $e) {
            $connected = false;
            error_log('Billing auto-PPPoE connect exception: ' . $e->getMessage());
        }
        if (!$connected) {
            $_SESSION['flash'] = ['type' => 'error', 'message' => 'Gagal konek ke MikroTik ' . $router['ip_address'] . '. Pelanggan tidak ditambahkan.'];
            header('Location: customers.php'); exit;
        }
        // Cek duplikat di MikroTik
        $dup = false;
        try {
            foreach ($api->comm('/ppp/secret/print', ['?name' => $pppoe]) as $row) {
                if (($row['name'] ?? '') === $pppoe) { $dup = true; break; }
            }
        } catch (Throwable $e) { $dup = false; }
        if ($dup) {
            $api->disconnect();
            $_SESSION['flash'] = ['type' => 'error', 'message' => "User PPPoE $pppoe sudah ada di MikroTik."];
            header('Location: customers.php'); exit;
        }
        // Tambah secret: password sama dengan username
        $errMsg = '';
        try {
            foreach ($api->comm('/ppp/secret/add', ['name' => $pppoe, 'password' => $pppoe, 'profile' => $profile, 'service' => 'pppoe', 'comment' => $nama]) as $row) {
                if (isset($row['!trap']) || isset($row['!fatal'])) { $errMsg = $row['message'] ?? 'gagal tambah secret'; break; }
            }
        } catch (Throwable $e) { $errMsg = $e->getMessage(); }
        $api->disconnect();
        if ($errMsg !== '') {
            error_log('Billing auto-PPPoE gagal: ' . $errMsg);
            $_SESSION['flash'] = ['type' => 'error', 'message' => 'Gagal buat user PPPoE di MikroTik: ' . $errMsg];
            header('Location: customers.php'); exit;
        }
    }

    $stmt = $pdo->prepare("INSERT INTO customers (nama_pelanggan, alamat, whatsapp, pppoe_username, router_id, package_id, status) VALUES (?,?,?,?,?,?,'aktif')");
    $stmt->execute([$nama, $_POST['address'] ?? '', $_POST['phone'] ?? '', $pppoe, $routerId, $packageId]);
    $newCustomerId = (int)$pdo->lastInsertId();

    // Kirim WA aktivasi otomatis (via antrean, hormati jam kirim & delay anti-blokir)
    $waInfo = '';
    $waTarget = wa_normalize_phone($_POST['phone'] ?? '');
    if ($waTarget !== '' && (int)wa_setting('wa_enabled', 0) === 1) {
        try {
            $tpl = wa_setting('wa_tpl_aktivasi', '') ?: wa_default_tpl('wa_tpl_aktivasi');
            wa_enqueue($waTarget, wa_render($tpl, ['nama' => $nama, 'ppp' => $pppoe]), $newCustomerId, 'aktivasi');
            $waInfo = ', WA aktivasi diantrekan';
        } catch (Throwable $e) {
            error_log('Billing aktivasi WA error: ' . $e->getMessage());
        }
    }

    $_SESSION['flash'] = ['type' => 'success', 'message' => 'Pelanggan berhasil ditambahkan (PPPoE: ' . $pppoe . ')' . $waInfo];
    header('Location: customers.php'); exit;
}
if (isset($_GET['delete']) && isSuperAdmin()) {
    $pdo->prepare("DELETE FROM customers WHERE id=?")->execute([(int)$_GET['delete']]);
    $_SESSION['flash'] = ['type' => 'success', 'message' => 'Pelanggan berhasil dihapus'];
    header('Location: customers.php'); exit;
}

// Filter dari card dashboard (?status=aktif/isolir & ?koneksi=online/offline)
$fStatus = in_array($_GET['status'] ?? '', ['aktif', 'isolir'], true) ? $_GET['status'] : '';
$fKoneksi = in_array($_GET['koneksi'] ?? '', ['online', 'offline'], true) ? $_GET['koneksi'] : '';
$where = [];
$params = [];
if ($fStatus !== '') { $where[] = 'c.status = ?'; $params[] = $fStatus; }
if ($fKoneksi !== '') { $where[] = 'c.status_koneksi = ?'; $params[] = $fKoneksi; }
$sql = "SELECT c.*, p.nama_paket AS package_name, r.lokasi_site AS router_name FROM customers c LEFT JOIN packages p ON p.id=c.package_id LEFT JOIN routers r ON r.id=c.router_id";
if ($where) $sql .= ' WHERE ' . implode(' AND ', $where);
$sql .= ' ORDER BY c.id DESC';
$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$rows = $stmt->fetchAll();
$routers = $pdo->query("SELECT * FROM routers")->fetchAll();
$packages = $pdo->query("SELECT * FROM packages")->fetchAll();
$filterLabel = trim(($fStatus ? 'Status: ' . $fStatus : '') . ($fStatus && $fKoneksi ? ' • ' : '') . ($fKoneksi ? 'Koneksi: ' . $fKoneksi : ''));
?>
<?php if ($filterLabel !== ''): ?>
<div class="alert alert-info">Menampilkan: <b><?= htmlspecialchars($filterLabel) ?></b> (<?= count($rows) ?> data) <a href="customers.php" class="alert-link ml-2">Tampilkan Semua</a></div>
<?php endif; ?>
<?php if (isSuperAdmin() || isTeknisi()): ?>
<button type="button" class="btn btn-primary mb-3" data-toggle="modal" data-target="#modalTambah">+ Tambah Pelanggan</button>

<div class="modal fade" id="modalTambah" tabindex="-1" role="dialog" aria-labelledby="modalTambahLabel" aria-hidden="true">
  <div class="modal-dialog" role="document">
    <div class="modal-content">
      <form method="post">
        <div class="modal-header">
          <h5 class="modal-title" id="modalTambahLabel">Tambah Pelanggan</h5>
          <button type="button" class="close" data-dismiss="modal" aria-label="Tutup"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="modal-body">
          <div class="form-group"><label>Nama</label><input name="name" class="form-control" placeholder="Nama" required></div>
          <div class="form-group"><label>HP / WhatsApp</label><input name="phone" class="form-control" placeholder="HP"></div>
          <div class="form-group"><label>Alamat</label><input name="address" class="form-control" placeholder="Alamat"></div>
          <div class="form-group"><label>Router</label>
            <select name="router_id" class="form-control"><option value="">- Router -</option><?php foreach($routers as $r): ?><option value="<?= $r['id'] ?>"><?= htmlspecialchars($r['lokasi_site'] ?? $r['ip_address']) ?></option><?php endforeach; ?></select>
          </div>
          <div class="form-group"><label>Paket</label>
            <select name="package_id" class="form-control" required><option value="">- Paket -</option><?php foreach($packages as $p): ?><option value="<?= $p['id'] ?>"><?= htmlspecialchars($p['nama_paket']) ?></option><?php endforeach; ?></select>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-dismiss="modal">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan</button>
        </div>
      </form>
    </div>
  </div>
</div>
<?php endif; ?>
<div class="modal fade" id="modalDetail" tabindex="-1" role="dialog" aria-labelledby="modalDetailLabel" aria-hidden="true">
  <div class="modal-dialog" role="document">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title" id="modalDetailLabel">Detail Pelanggan</h5>
        <button type="button" class="close" data-dismiss="modal" aria-label="Tutup"><span aria-hidden="true">&times;</span></button>
      </div>
      <div class="modal-body">
        <table class="table table-sm table-borderless mb-0">
          <tr><th style="width:130px">Nama</th><td class="d-name"></td></tr>
          <tr><th>User PPPoE</th><td class="d-pppoe"></td></tr>
          <tr><th>WhatsApp</th><td class="d-phone"></td></tr>
          <tr><th>Alamat</th><td class="d-address"></td></tr>
          <tr><th>Paket</th><td class="d-package"></td></tr>
          <tr><th>Router</th><td class="d-router"></td></tr>
          <tr><th>Status</th><td class="d-status"></td></tr>
          <tr><th>Koneksi</th><td class="d-koneksi"></td></tr>
          <tr><th>IP</th><td class="d-ip"></td></tr>
          <tr><th>Last Seen</th><td class="d-lastseen"></td></tr>
        </table>
      </div>
      <div class="modal-footer justify-content-between">
        <div>
          <?php if(isSuperAdmin()): ?>
          <button type="button" class="btn btn-danger" id="btnDetailIsolir">Isolir</button>
          <button type="button" class="btn btn-warning" id="btnDetailEdit">Edit</button>
          <a href="#" class="btn btn-outline-danger" id="btnDetailHapus" data-confirm-delete="pelanggan ini">Hapus</a>
          <?php endif; ?>
        </div>
        <button type="button" class="btn btn-secondary" data-dismiss="modal">Tutup</button>
      </div>
    </div>
  </div>
</div>
<div class="card"><div class="card-body table-responsive p-2">
<table id="tblPelanggan" class="table table-bordered table-striped table-sm" style="width:100%">
<thead><tr><th>Nama</th><th>User PPPoE</th><th>Alamat</th><th>Paket</th><th>Status</th><th>Koneksi</th><th>Aksi</th></tr></thead>
<tbody>
<?php foreach($rows as $c): ?>
<tr><td><?= htmlspecialchars($c['nama_pelanggan']) ?></td><td><?= htmlspecialchars($c['pppoe_username']) ?></td>
<td><?= ($c['alamat'] ?? '') !== '' ? htmlspecialchars($c['alamat']) : '-' ?></td>
<td><?= htmlspecialchars($c['package_name']) ?></td>
<td><span class="badge badge-<?= ($c['status'] === 'isolir') ? 'danger' : 'success' ?>"><?= htmlspecialchars($c['status']) ?></span></td><td><span class="badge badge-<?= (($c['status_koneksi'] ?? '') === 'online') ? 'success' : 'secondary' ?>"><?= htmlspecialchars($c['status_koneksi'] ?? '-') ?></span></td>
<td style="white-space:nowrap">
<button class="btn btn-sm btn-info" onclick="remoteCust(<?= $c['id'] ?>)">Remote</button>
<button class="btn btn-sm btn-primary" data-toggle="modal" data-target="#modalDetail"
  data-id="<?= $c['id'] ?>" data-name="<?= htmlspecialchars($c['nama_pelanggan']) ?>"
  data-pppoe="<?= htmlspecialchars($c['pppoe_username']) ?>" data-phone="<?= htmlspecialchars($c['whatsapp'] ?? '') ?>"
  data-address="<?= htmlspecialchars($c['alamat'] ?? '') ?>" data-router="<?= $c['router_id'] ?>"
  data-package="<?= $c['package_id'] ?>" data-status="<?= htmlspecialchars($c['status']) ?>"
  data-koneksi="<?= htmlspecialchars($c['status_koneksi'] ?? '-') ?>" data-ip="<?= htmlspecialchars($c['ip'] ?? '-') ?>"
  data-lastseen="<?= htmlspecialchars($c['last_seen'] ?? '-') ?>"
  data-packagename="<?= htmlspecialchars($c['package_name'] ?? '-') ?>"
  data-routername="<?= htmlspecialchars($c['router_name'] ?? '-') ?>">Detail</button>
</td></tr>
<?php endforeach; ?>
</tbody>
</table>
</div></div>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
<?php if (isSuperAdmin()): ?>
<div class="modal fade" id="modalEdit" tabindex="-1" role="dialog" aria-labelledby="modalEditLabel" aria-hidden="true">
  <div class="modal-dialog" role="document">
    <div class="modal-content">
      <form method="post">
        <div class="modal-header">
          <h5 class="modal-title" id="modalEditLabel">Edit Pelanggan</h5>
          <button type="button" class="close" data-dismiss="modal" aria-label="Tutup"><span aria-hidden="true">&times;</span></button>
        </div>
        <div class="modal-body">
          <input type="hidden" name="id">
          <div class="form-group"><label>Username PPPoE</label><input class="form-control pppoe-val" readonly disabled><small class="form-text text-muted">Username PPPoE tidak dapat diubah (tertaut ke MikroTik).</small></div>
          <div class="form-group"><label>Nama</label><input name="name" class="form-control" required></div>
          <div class="form-group"><label>HP / WhatsApp</label><input name="phone" class="form-control"></div>
          <div class="form-group"><label>Alamat</label><input name="address" class="form-control"></div>
          <div class="form-group"><label>Router</label>
            <select name="router_id" class="form-control"><option value="">- Router -</option><?php foreach($routers as $r): ?><option value="<?= $r['id'] ?>"><?= htmlspecialchars($r['lokasi_site'] ?? $r['ip_address']) ?></option><?php endforeach; ?></select>
          </div>
          <div class="form-group"><label>Paket</label>
            <select name="package_id" class="form-control" required><?php foreach($packages as $p): ?><option value="<?= $p['id'] ?>"><?= htmlspecialchars($p['nama_paket']) ?></option><?php endforeach; ?></select>
          </div>
          <div class="form-group"><label>Status</label>
            <select name="status" class="form-control"><option value="aktif">aktif</option><option value="isolir">isolir</option></select>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-dismiss="modal">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan</button>
        </div>
      </form>
    </div>
  </div>
</div>
<?php endif; ?>
<script>
$(function(){
  $('#tblPelanggan').DataTable({
    responsive: true,
    autoWidth: false,
    language: window.DT_LANG || {}
  });
  $('#modalEdit').on('show.bs.modal', function(e){
    var b = $(e.relatedTarget);
    if (!b || !b.data('id')) return; // diisi manual dari modal Detail
    var m = $(this);
    m.find('[name=id]').val(b.data('id'));
    m.find('[name=name]').val(b.data('name'));
    m.find('[name=phone]').val(b.data('phone'));
    m.find('[name=address]').val(b.data('address'));
    m.find('[name=router_id]').val(b.data('router'));
    m.find('[name=package_id]').val(b.data('package'));
    m.find('[name=status]').val(b.data('status'));
    m.find('.pppoe-val').val(b.data('pppoe'));
  });
  var detailData = {};
  $('#modalDetail').on('show.bs.modal', function(e){
    var b = $(e.relatedTarget), m = $(this);
    detailData = {
      id: b.data('id'), name: b.data('name'), pppoe: b.data('pppoe'),
      phone: b.data('phone'), address: b.data('address'),
      router: b.data('router'), package: b.data('package'), status: b.data('status'),
      koneksi: b.data('koneksi'), ip: b.data('ip'), lastseen: b.data('lastseen'),
      packagename: b.data('packagename'), routername: b.data('routername')
    };
    m.find('.d-name').text(detailData.name);
    m.find('.d-pppoe').text(detailData.pppoe);
    m.find('.d-phone').text(detailData.phone || '-');
    m.find('.d-address').text(detailData.address || '-');
    m.find('.d-package').text(detailData.packagename);
    m.find('.d-router').text(detailData.routername);
    m.find('.d-status').html('<span class="badge badge-' + (detailData.status === 'isolir' ? 'danger' : 'success') + '">' + $('<div>').text(detailData.status).html() + '</span>');
    m.find('.d-koneksi').html('<span class="badge badge-' + (detailData.koneksi === 'online' ? 'success' : 'secondary') + '">' + $('<div>').text(detailData.koneksi).html() + '</span>');
    m.find('.d-ip').text(detailData.ip);
    m.find('.d-lastseen').text(detailData.lastseen);
    var isIsolir = (detailData.status === 'isolir');
    var bIso = m.find('#btnDetailIsolir');
    if (bIso.length) {
      bIso.text(isIsolir ? 'Buka Isolir' : 'Isolir')
        .removeClass('btn-danger btn-success').addClass(isIsolir ? 'btn-success' : 'btn-danger');
    }
    var bDel = m.find('#btnDetailHapus');
    if (bDel.length) bDel.attr('href', '?delete=' + detailData.id);
  });
  $('#btnDetailEdit').on('click', function(){
    var m = $('#modalEdit');
    m.find('[name=id]').val(detailData.id);
    m.find('[name=name]').val(detailData.name);
    m.find('[name=phone]').val(detailData.phone);
    m.find('[name=address]').val(detailData.address);
    m.find('[name=router_id]').val(detailData.router);
    m.find('[name=package_id]').val(detailData.package);
    m.find('[name=status]').val(detailData.status);
    m.find('.pppoe-val').val(detailData.pppoe);
    $('#modalDetail').modal('hide');
    setTimeout(function(){ m.modal('show'); }, 350);
  });
  $('#btnDetailIsolir').on('click', function(){
    var toAktif = (detailData.status === 'isolir');
    var act = toAktif ? 'aktif' : 'isolir';
    Swal.fire({
      title: toAktif ? 'Buka isolir pelanggan?' : 'Isolir pelanggan?',
      text: toAktif ? 'Secret PPPoE diaktifkan & profile paket dikembalikan.' : 'Secret PPPoE dinonaktifkan & koneksi aktif diputus.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: toAktif ? 'Ya, aktifkan' : 'Ya, isolir',
      cancelButtonText: 'Batal'
    }).then(async function(x){
      if (!x.isConfirmed) return;
      Swal.fire({ title: 'Memproses...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
      try {
        const r = await fetch('api/set_isolir.php',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'customer_id='+encodeURIComponent(detailData.id)+'&action='+act});
        const txt = await r.text();
        let j;
        try { j = JSON.parse(txt); }
        catch(e) { Swal.fire('Error', 'Server tidak balas JSON (HTTP '+r.status+')', 'error'); return; }
        await Swal.fire(j.success ? 'Berhasil' : 'Gagal', j.message, j.success ? 'success' : 'error');
        if (j.success) location.reload();
        else if (r.status === 401) location.href = 'login.php';
      } catch(e) { Swal.fire('Error', 'Gagal konek ke server: '+e.message, 'error'); }
    });
  });
});
async function remoteCust(id){
  Swal.fire({ title: 'Menyiapkan remote...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    const r = await fetch('api/remote_forward.php',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'customer_id='+encodeURIComponent(id)});
    const txt = await r.text();
    let j;
    try { j = JSON.parse(txt); }
    catch(e) { Swal.fire('Error', 'Server tidak balas JSON (HTTP '+r.status+'). Isi: '+txt.slice(0,300), 'error'); return; }
    if (j.success) {
      Swal.fire({
        title: 'Remote Siap',
        html: 'Akses perangkat pelanggan:<br><b>' + j.url + '</b><br><small>(' + j.ip + ':80 via port ' + j.port + ')</small>',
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
