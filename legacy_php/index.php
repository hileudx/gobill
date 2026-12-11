<?php
// Halaman Dashboard (metrik jumlah pelanggan, status router)
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';

$pelangganAktif = $pdo->query("SELECT COUNT(*) FROM customers WHERE status='aktif'")->fetchColumn();
$pelangganIsolir = $pdo->query("SELECT COUNT(*) FROM customers WHERE status='isolir'")->fetchColumn();
$pelangganOnline = $pdo->query("SELECT COUNT(*) FROM customers WHERE status_koneksi='online'")->fetchColumn();
$pelangganOffline = $pdo->query("SELECT COUNT(*) FROM customers WHERE status_koneksi='offline' AND status='aktif'")->fetchColumn();
?>
<div class="row">
  <div class="col-lg-3 col-6">
    <a href="customers.php?status=aktif" style="color:inherit;text-decoration:none">
    <div class="small-box bg-success">
      <div class="inner"><h3><?= $pelangganAktif ?></h3><p>Pelanggan Aktif</p></div>
      <div class="icon"><i class="fas fa-user-check"></i></div>
      <span class="small-box-footer">Lihat Data <i class="fas fa-arrow-circle-right"></i></span>
    </div>
    </a>
  </div>
  <div class="col-lg-3 col-6">
    <a href="customers.php?status=isolir" style="color:inherit;text-decoration:none">
    <div class="small-box bg-danger">
      <div class="inner"><h3><?= $pelangganIsolir ?></h3><p>Pelanggan Isolir</p></div>
      <div class="icon"><i class="fas fa-user-slash"></i></div>
      <span class="small-box-footer">Lihat Data <i class="fas fa-arrow-circle-right"></i></span>
    </div>
    </a>
  </div>
  <div class="col-lg-3 col-6">
    <a href="customers.php?koneksi=online" style="color:inherit;text-decoration:none">
    <div class="small-box bg-primary">
      <div class="inner"><h3><?= $pelangganOnline ?></h3><p>Pelanggan ON</p></div>
      <div class="icon"><i class="fas fa-plug-circle-check"></i></div>
      <span class="small-box-footer">Lihat Data <i class="fas fa-arrow-circle-right"></i></span>
    </div>
    </a>
  </div>
  <div class="col-lg-3 col-6">
    <a href="customers.php?koneksi=offline&status=aktif" style="color:inherit;text-decoration:none">
    <div class="small-box bg-secondary">
      <div class="inner"><h3><?= $pelangganOffline ?></h3><p>Pelanggan OFF</p></div>
      <div class="icon"><i class="fas fa-plug-circle-xmark"></i></div>
      <span class="small-box-footer">Lihat Data <i class="fas fa-arrow-circle-right"></i></span>
    </div>
    </a>
  </div>
</div>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
