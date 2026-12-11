<?php
// Navigasi kiri (otomatis menyesuaikan Role Admin vs Teknisi)
$role = currentRole();
?>
<aside class="main-sidebar sidebar-dark-primary elevation-4">
  <a href="index.php" class="brand-link d-block p-2">
    <span class="brand-text font-weight-light">Billing Mikrotik</span>
  </a>
  <div class="sidebar">
    <nav class="mt-2">
      <ul class="nav nav-pills nav-sidebar flex-column" data-widget="treeview">
        <li class="nav-item"><a href="index.php" class="nav-link"><i class="nav-icon fas fa-gauge-high"></i><p>Dashboard</p></a></li>
        <li class="nav-item has-treeview">
          <a href="customers.php" class="nav-link"><i class="nav-icon fas fa-users"></i><p>Pelanggan<i class="right fas fa-angle-left"></i></p></a>
          <ul class="nav nav-treeview">
            <li class="nav-item"><a href="customers.php?status=aktif" class="nav-link"><i class="nav-icon fas fa-user-check"></i><p>Aktif</p></a></li>
            <li class="nav-item"><a href="customers.php?status=isolir" class="nav-link"><i class="nav-icon fas fa-user-slash"></i><p>Isolir</p></a></li>
            <li class="nav-item"><a href="customers_import.php" class="nav-link"><i class="nav-icon fas fa-file-import"></i><p>Impor</p></a></li>
            <li class="nav-item"><a href="unmanaged.php" class="nav-link"><i class="nav-icon fas fa-user-secret"></i><p>Unmanaged</p></a></li>
          </ul>
        </li>
        <?php if ($role === 'super_admin'): ?>
        <li class="nav-item has-treeview">
          <a href="invoices.php" class="nav-link"><i class="nav-icon fas fa-file-invoice-dollar"></i><p>Tagihan<i class="right fas fa-angle-left"></i></p></a>
          <ul class="nav nav-treeview">
            <li class="nav-item"><a href="invoices.php" class="nav-link"><i class="nav-icon fas fa-list"></i><p>Daftar Tagihan</p></a></li>
            <li class="nav-item"><a href="invoices_mass.php" class="nav-link"><i class="nav-icon fa-solid fa-sack-dollar"></i><p>Buat Tagihan Massal</p></a></li>
            <li class="nav-item"><a href="reminder.php" class="nav-link"><i class="nav-icon fas fa-bell"></i><p>Reminder WA</p></a></li>
          </ul>
        </li>
        <li class="nav-item has-treeview">
          <a href="#" class="nav-link"><i class="nav-icon fas fa-cog"></i><p>Setting<i class="right fas fa-angle-left"></i></p></a>
          <ul class="nav nav-treeview">
            <li class="nav-item"><a href="routers.php" class="nav-link"><i class="nav-icon fas fa-network-wired"></i><p>Router</p></a></li>
            <li class="nav-item"><a href="packages.php" class="nav-link"><i class="nav-icon fas fa-box"></i><p>Paket</p></a></li>
          </ul>
        </li>
        <li class="nav-item has-treeview">
          <a href="wa_settings.php" class="nav-link"><i class="nav-icon fab fa-whatsapp"></i><p>WhatsApp<i class="right fas fa-angle-left"></i></p></a>
          <ul class="nav nav-treeview">
            <li class="nav-item"><a href="wa_settings.php" class="nav-link"><i class="nav-icon fas fa-cog"></i><p>Pengaturan</p></a></li>
            <li class="nav-item"><a href="wa_connect.php" class="nav-link"><i class="nav-icon fas fa-qrcode"></i><p>Sambungkan Device</p></a></li>
            <li class="nav-item"><a href="wa_templates.php" class="nav-link"><i class="nav-icon fas fa-file-alt"></i><p>Template Pesan</p></a></li>
            <li class="nav-item"><a href="wa_logs.php" class="nav-link"><i class="nav-icon fas fa-history"></i><p>Log Pengiriman</p></a></li>
          </ul>
        </li>
        <?php endif; ?>
        <li class="nav-item"><a href="topologi.php" class="nav-link"><i class="nav-icon fas fa-project-diagram"></i><p>Topologi</p></a></li>
      </ul>
    </nav>
  </div>
</aside>
<div class="content-wrapper" style="padding:15px">
