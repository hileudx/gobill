<?php
// Log pengiriman WhatsApp (khusus Super Admin)
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/config/auth.php';
requireRole(['super_admin']);
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';

$logs = $pdo->query("SELECT l.*, c.nama_pelanggan FROM wa_logs l LEFT JOIN customers c ON c.id=l.customer_id ORDER BY l.id DESC LIMIT 100")->fetchAll();
?>
<div class="card"><div class="card-body table-responsive p-2">
<b>Log Pengiriman (100 terakhir)</b>
<table id="tblWaLog" class="table table-bordered table-striped table-sm mt-2" style="width:100%">
<thead><tr><th>Waktu</th><th>Pelanggan</th><th>Tipe</th><th>Tujuan</th><th>Status</th><th>Respon</th></tr></thead>
<tbody>
<?php foreach($logs as $l): ?>
<tr><td><?= htmlspecialchars($l['created_at']) ?></td><td><?= htmlspecialchars($l['nama_pelanggan'] ?? '-') ?></td>
<td><?= htmlspecialchars($l['tipe']) ?></td><td><?= htmlspecialchars($l['target']) ?></td>
<td><span class="badge badge-<?= $l['status'] === 'terkirim' ? 'success' : 'secondary' ?>"><?= htmlspecialchars($l['status']) ?></span></td>
<td><?= htmlspecialchars(mb_substr($l['respon'] ?? '', 0, 120)) ?></td></tr>
<?php endforeach; ?>
</tbody>
</table>
</div></div>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
<script>
$(function(){ $('#tblWaLog').DataTable({ responsive: true, autoWidth: false, order: [[0,'desc']], language: window.DT_LANG || {} }); });
</script>
