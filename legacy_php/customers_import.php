<?php
// Submenu Impor Pelanggan (bulk CSV, DB-only tanpa sentuh MikroTik)
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/config/auth.php';
requireLogin();

// Download template CSV (sebelum output HTML apapun)
if (isset($_GET['download']) && $_GET['download'] === 'template') {
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="template-impor-pelanggan.csv"');
    echo "\xEF\xBB\xBF"; // BOM agar Excel baca UTF-8
    echo "nama,whatsapp,alamat,pppoe_username,router,paket,status\n";
    echo "Budi Santoso,081234567890,Jl. Mawar No.1,budi01,Mikrotik utama,Paket 10 Mbps,aktif\n";
    echo "Siti Aminah,082345678901,Jl. Melati No.2,siti02,3,4,aktif\n";
    exit;
}

$routers = $pdo->query("SELECT * FROM routers ORDER BY lokasi_site ASC")->fetchAll();
$packages = $pdo->query("SELECT * FROM packages ORDER BY nama_paket ASC")->fetchAll();

// Lookup map (lowercase -> id) untuk pencocokan nama
$routerMap = [];
foreach ($routers as $r) {
    if (!empty($r['lokasi_site'])) $routerMap[mb_strtolower(trim($r['lokasi_site']))] = $r['id'];
    if (!empty($r['ip_address'])) $routerMap[mb_strtolower(trim($r['ip_address']))] = $r['id'];
    $routerMap[(string)$r['id']] = $r['id'];
}
$packageMap = [];
foreach ($packages as $p) {
    if (!empty($p['nama_paket'])) $packageMap[mb_strtolower(trim($p['nama_paket']))] = $p['id'];
    if (!empty($p['profile_mikrotik'])) $packageMap[mb_strtolower(trim($p['profile_mikrotik']))] = $p['id'];
    $packageMap[(string)$p['id']] = $p['id'];
}

// POST error fatal -> redirect (sebelum output); hasil parsial sukses -> tampil inline
$results = null;
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isLoggedIn()) {
    $defaultRouter = $_POST['default_router_id'] ?: null;
    $defaultPackage = $_POST['default_package_id'] ?: null;
    $results = ['ok' => 0, 'fail' => 0, 'rows' => []];

    if (empty($_FILES['csv']['tmp_name']) || !is_uploaded_file($_FILES['csv']['tmp_name'])) {
        $_SESSION['flash'] = ['type' => 'error', 'message' => 'File CSV belum dipilih.'];
        header('Location: customers_import.php'); exit;
    }
    if ($_FILES['csv']['size'] > 2 * 1024 * 1024) {
        $_SESSION['flash'] = ['type' => 'error', 'message' => 'File maksimal 2MB.'];
        header('Location: customers_import.php'); exit;
    }

    $raw = file_get_contents($_FILES['csv']['tmp_name']);
    // Hilangkan BOM
    $raw = preg_replace('/^\xEF\xBB\xBF/', '', $raw);
    $lines = preg_split('/\r\n|\r|\n/', trim($raw));
    if (count($lines) < 2) {
        $_SESSION['flash'] = ['type' => 'error', 'message' => 'File kosong / tanpa data.'];
        header('Location: customers_import.php'); exit;
    }

    // Deteksi delimiter dari baris header
    $headerLine = array_shift($lines);
    $delims = [',', ';', "\t"];
    $delim = ',';
    $maxCount = 0;
    foreach ($delims as $d) {
        $c = count(str_getcsv($headerLine, $d));
        if ($c > $maxCount) { $maxCount = $c; $delim = $d; }
    }
    $headers = array_map(fn($h) => mb_strtolower(trim($h)), str_getcsv($headerLine, $delim));

    // Aliaskan header fleksibel -> field kanonis
    $alias = [
        'nama_pelanggan' => 'nama', 'nama' => 'nama', 'name' => 'nama',
        'whatsapp' => 'whatsapp', 'phone' => 'whatsapp', 'hp' => 'whatsapp', 'no_hp' => 'whatsapp', 'nohp' => 'whatsapp',
        'alamat' => 'alamat', 'address' => 'alamat',
        'pppoe_username' => 'pppoe', 'pppoe' => 'pppoe', 'username' => 'pppoe', 'user' => 'pppoe', 'user_pppoe' => 'pppoe', 'username_pppoe' => 'pppoe',
        'router' => 'router', 'router_id' => 'router', 'lokasi' => 'router',
        'paket' => 'paket', 'package' => 'paket', 'package_id' => 'paket', 'profil' => 'paket', 'profile' => 'paket',
        'status' => 'status',
    ];
    $colIndex = [];
    foreach ($headers as $i => $h) {
        $canon = $alias[$h] ?? null;
        if ($canon) $colIndex[$canon] = $i;
    }
    if (!isset($colIndex['nama']) || !isset($colIndex['pppoe'])) {
        $_SESSION['flash'] = ['type' => 'error', 'message' => 'Header CSV wajib memuat kolom nama & pppoe_username. Unduh template.'];
        header('Location: customers_import.php'); exit;
    }

    $cekDup = $pdo->prepare("SELECT id FROM customers WHERE pppoe_username=?");
    $ins = $pdo->prepare("INSERT INTO customers (nama_pelanggan, alamat, whatsapp, pppoe_username, router_id, package_id, status) VALUES (?,?,?,?,?,?,?)");
    $seenInFile = [];

    foreach ($lines as $n => $line) {
        if (trim($line) === '') continue;
        $cols = str_getcsv($line, $delim);
        $get = fn($k) => isset($colIndex[$k]) ? trim($cols[$colIndex[$k]] ?? '') : '';
        $nama = $get('nama');
        $pppoe = $get('pppoe');
        $wa = $get('whatsapp');
        $alamat = $get('alamat');
        $routerKey = mb_strtolower($get('router'));
        $paketKey = mb_strtolower($get('paket'));
        $status = mb_strtolower($get('status') ?: 'aktif');
        $lineNo = $n + 2;

        $fail = function ($msg) use (&$results, $lineNo, $nama, $pppoe) {
            $results['fail']++;
            $results['rows'][] = ['baris' => $lineNo, 'nama' => $nama, 'pppoe' => $pppoe, 'status' => 'GAGAL', 'ket' => $msg];
        };

        if ($nama === '' || $pppoe === '') { $fail('nama & pppoe wajib diisi'); continue; }
        if (!in_array($status, ['aktif', 'isolir'], true)) $status = 'aktif';
        if (isset($seenInFile[$pppoe])) { $fail("pppoe '$pppoe' duplikat di file"); continue; }
        $seenInFile[$pppoe] = true;

        $cekDup->execute([$pppoe]);
        if ($cekDup->fetch()) { $fail("pppoe '$pppoe' sudah ada di database (skip)"); continue; }

        $routerId = ($routerKey !== '' && isset($routerMap[$routerKey])) ? $routerMap[$routerKey] : $defaultRouter;
        if (!$routerId) { $fail('router tidak dikenali & default kosong'); continue; }
        $packageId = ($paketKey !== '' && isset($packageMap[$paketKey])) ? $packageMap[$paketKey] : $defaultPackage;
        if (!$packageId) { $fail('paket tidak dikenali & default kosong'); continue; }

        try {
            $ins->execute([$nama, $alamat, $wa, $pppoe, $routerId, $packageId, $status]);
            $results['ok']++;
            $results['rows'][] = ['baris' => $lineNo, 'nama' => $nama, 'pppoe' => $pppoe, 'status' => 'OK', 'ket' => "router=$routerId paket=$packageId $status"];
        } catch (Throwable $e) {
            $fail('DB: ' . $e->getMessage());
        }
    }
    $_SESSION['flash'] = ['type' => $results['fail'] > 0 ? 'warning' : 'success', 'message' => "Impor selesai: {$results['ok']} OK, {$results['fail']} gagal."];
}
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';
?>
<div class="card"><div class="card-body">
  <h5>Impor Pelanggan (CSV)</h5>
  <p class="text-muted mb-2">Bulk insert <b>DB-only</b> (tidak menyentuh MikroTik — secret PPPoE diasumsikan sudah ada di router). Duplikat <code>pppoe_username</code> otomatis di-skip.</p>
  <ol class="small text-muted pl-3 mb-3">
    <li>Unduh template, isi data (wajib: <code>nama</code> &amp; <code>pppoe_username</code>).</li>
    <li>Kolom <code>router</code> bisa diisi id / nama lokasi / IP — kosongkan bila pakai Router Default.</li>
    <li>Kolom <code>paket</code> bisa diisi id / nama paket / profile — kosongkan bila pakai Paket Default.</li>
    <li>Format: CSV UTF-8, delimiter <code>,</code> / <code>;</code> otomatis terdeteksi, maks 2MB.</li>
  </ol>
  <a href="customers_import.php?download=template" class="btn btn-outline-info mb-3">Unduh Template CSV</a>
  <form method="post" enctype="multipart/form-data">
    <div class="form-row">
      <div class="form-group col-md-4"><label>File CSV</label><input type="file" name="csv" class="form-control-file" accept=".csv,.txt" required></div>
      <div class="form-group col-md-4"><label>Router Default</label>
        <select name="default_router_id" class="form-control"><option value="">- Wajib bila kolom router kosong -</option><?php foreach($routers as $r): ?><option value="<?= $r['id'] ?>"><?= htmlspecialchars(($r['lokasi_site'] ?? '') . " ({$r['ip_address']})") ?></option><?php endforeach; ?></select>
      </div>
      <div class="form-group col-md-4"><label>Paket Default</label>
        <select name="default_package_id" class="form-control"><option value="">- Wajib bila kolom paket kosong -</option><?php foreach($packages as $p): ?><option value="<?= $p['id'] ?>"><?= htmlspecialchars("{$p['nama_paket']} ({$p['profile_mikrotik']})") ?></option><?php endforeach; ?></select>
      </div>
    </div>
    <button class="btn btn-primary">Proses Impor</button>
    <a href="customers.php" class="btn btn-secondary">Kembali</a>
  </form>
</div></div>

<?php if ($results): ?>
<div class="card mt-3"><div class="card-body table-responsive p-2">
  <b>Hasil: <?= $results['ok'] ?> OK, <?= $results['fail'] ?> gagal</b>
  <table id="tblImpor" class="table table-bordered table-striped table-sm mt-2" style="width:100%">
    <thead><tr><th>Baris</th><th>Nama</th><th>PPPoE</th><th>Status</th><th>Keterangan</th></tr></thead>
    <tbody>
    <?php foreach($results['rows'] as $r): ?>
      <tr><td><?= $r['baris'] ?></td><td><?= htmlspecialchars($r['nama']) ?></td><td><?= htmlspecialchars($r['pppoe']) ?></td>
      <td><span class="badge badge-<?= $r['status'] === 'OK' ? 'success' : 'danger' ?>"><?= $r['status'] ?></span></td>
      <td><?= htmlspecialchars($r['ket']) ?></td></tr>
    <?php endforeach; ?>
    </tbody>
  </table>
</div></div>
<?php endif; ?>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
<script>
$(function(){ if ($('#tblImpor').length) $('#tblImpor').DataTable({ responsive: true, autoWidth: false, language: window.DT_LANG || {} }); });
</script>
