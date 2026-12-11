<?php
// Halaman Reminder WA (Super Admin): kirim pesan peringatan "hari terakhir tagihan"
// secara MANUAL lewat tombol (bukan cronjob otomatis). Pesan masuk lewat wa_queue (anti-blokir).
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';
require_once __DIR__ . '/config/wa.php';

// ---- Filter (GET) ----
$hari = isset($_GET['hari']) ? max(0, min(60, (int)$_GET['hari'])) : 0;
$periode = preg_match('/^\d{4}-\d{2}$/', $_GET['periode'] ?? '') ? $_GET['periode'] : '';
$periodes = $pdo->query("SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24")->fetchAll();

$waOn = (int)wa_setting('wa_enabled', 0) === 1;
$waPending = (int)$pdo->query("SELECT COUNT(*) FROM wa_queue WHERE status='pending'")->fetchColumn();

$access = isSuperAdmin();
if (!$access):
?>
<div class="alert alert-danger mt-3"><i class="fas fa-lock mr-1"></i>Akses ditolak: halaman Reminder WA hanya untuk <b>Super Admin</b>.</div>
<?php else: ?>
<div class="card">
  <div class="card-header"><h5 class="mb-0"><i class="fas fa-bell mr-2"></i>Reminder WA — Hari Terakhir Tagihan <?php if ($periode): ?>— Periode <b><?= htmlspecialchars($periode) ?></b><?php endif; ?></h5></div>
  <div class="card-body">
    <div class="alert alert-secondary">
      <b>Manual, bukan cronjob.</b> Pesan hanya keluar saat Anda klik tombol di bawah — tidak ada pengiriman otomatis harian.
      Pesan masuk lewat <b>antrean (anti-blokir)</b> dan dikirim bertahap lewat pengaturan WA. Saat ini ada <b><?= $waPending ?></b> pesan pending di antrean.
      <?php if (!$waOn): ?><br><span class="text-danger">Gateway WhatsApp sedang NONAKTIF — pesan baru antre saja sampai WA diaktifkan.</span><?php endif; ?>
    </div>

    <form method="get" class="form-inline m-2 mb-3">
      <div class="form-group mr-2 mb-2"><label class="mr-1">Jatuh Tempo</label>
        <select name="hari" class="form-control">
          <?php for ($n = 0; $n <= 7; $n++): ?>
          <option value="<?= $n ?>" <?= $n === $hari ? 'selected' : '' ?>><?= $n === 0 ? 'HARI INI' : ($n === 1 ? 'Besok' : "$n hari ke depan") ?></option>
          <?php endfor; ?>
        </select>
      </div>
      <div class="form-group mr-2 mb-2"><label class="mr-1">Periode (opsional)</label>
        <select name="periode" class="form-control">
          <option value="">Semua</option>
          <?php foreach ($periodes as $p): ?><option value="<?= htmlspecialchars($p['periode_bulan']) ?>" <?= $p['periode_bulan'] === $periode ? 'selected' : '' ?>><?= htmlspecialchars($p['periode_bulan']) ?></option><?php endforeach; ?>
        </select>
      </div>
      <button type="submit" class="btn btn-primary mb-2"><i class="fas fa-search mr-1"></i>Tampilkan</button>
    </form>

<?php
$sql = "SELECT i.id, i.nomor_tagihan, i.total_tagihan, i.batas_bayar, i.periode_bulan,
        c.id AS cid, c.nama_pelanggan AS cname, c.whatsapp,
        (SELECT 1 FROM wa_queue w WHERE w.status='pending' AND w.customer_id=i.customer_id AND w.pesan LIKE CONCAT('%', i.nomor_tagihan, '%') LIMIT 1) AS wa_pending
    FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.status NOT IN ('paid','lunas') AND i.batas_bayar = CURDATE() + INTERVAL " . $hari . " DAY";
$params = [];
if ($periode !== '') { $sql .= " AND i.periode_bulan = ?"; $params[] = $periode; }
$stmt = $pdo->prepare($sql . " ORDER BY c.nama_pelanggan");
$stmt->execute($params);
$rows = $stmt->fetchAll();
$reminderPending = count(array_filter($rows, fn($r) => !empty($r['wa_pending'])));
$hariLabel = $hari === 0 ? 'HARI INI' : ($hari === 1 ? 'BESOK' : "$hari hari ke depan");
$hariTanggal = date('Y-m-d', strtotime("+$hari day"));
$pesanBaru = count($rows) - $reminderPending;
?>

    <h6 class="text-danger"><i class="fas fa-bell mr-1"></i>Jatuh Tempo <u><?= $hariLabel ?></u> (<?= htmlspecialchars($hariTanggal) ?>): <b><?= count($rows) ?></b> tagihan belum lunas — sudah pending di antrean: <?= $reminderPending ?></h6>
    <div class="table-responsive p-2">
      <table class="table table-bordered table-striped table-sm" style="width:100%">
        <thead><tr><th>#</th><th>Pelanggan</th><th>Periode</th><th>Nomor</th><th>Nominal</th><th>Jatuh Tempo</th><th>No. WA</th><th>Antrean</th></tr></thead>
        <tbody>
        <?php foreach ($rows as $k => $r): ?>
          <tr><td><?= $k + 1 ?></td><td><?= htmlspecialchars($r['cname']) ?></td>
          <td><?= htmlspecialchars($r['periode_bulan']) ?></td>
          <td><?= htmlspecialchars($r['nomor_tagihan']) ?></td>
          <td>Rp <?= number_format((float)$r['total_tagihan']) ?></td>
          <td><?= htmlspecialchars($r['batas_bayar']) ?></td>
          <td><?= htmlspecialchars($r['whatsapp'] ?: '-') ?></td>
          <td><?= $r['wa_pending'] ? '<span class="badge badge-info">Pending</span>' : '<span class="badge badge-secondary">Belum</span>' ?></td></tr>
        <?php endforeach; ?>
        <?php if (!$rows): ?><tr><td colspan="8" class="text-center text-muted">Tidak ada tagihan jatuh tempo pada tanggal ini (atau semuanya sudah lunas).</td></tr><?php endif; ?>
        </tbody>
      </table>
    </div>
    <div class="mb-2">
      <button type="button" class="btn btn-danger <?= $pesanBaru ? '' : 'disabled' ?>" onclick="kirimReminder()"><i class="fas fa-bell mr-1"></i>Antrekan Reminder WA (<?= $pesanBaru ?> pesan baru)</button>
      <span class="text-muted ml-2">Pesan "hari terakhir" masuk ke antrean WA & dikirim bertahap lewat pengaturan WA — bukan kirim langsung.</span>
    </div>
  </div>
</div>

<script>
const remInfo = { hari: <?= $hari ?>, baru: <?= $pesanBaru ?>, tanggal: '<?= htmlspecialchars($hariTanggal) ?>' };
async function kirimReminder(){
  if (!remInfo.baru) return;
  const tanya = await Swal.fire({
    title: 'Antrekan Reminder WA?',
    text: remInfo.baru + ' pesan "hari terakhir (jatuh tempo ' + remInfo.tanggal + ')" akan dimasukkan ke antrean WA.',
    icon: 'question', showCancelButton: true,
    confirmButtonText: 'Ya, antrekan', cancelButtonText: 'Batal'
  });
  if (!tanya.isConfirmed) return;
  Swal.fire({ title: 'Memproses...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    const body = new URLSearchParams({ hari: remInfo.hari, periode: '<?= htmlspecialchars($periode) ?>' });
    const r = await fetch('api/wa_send_reminder.php', { method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body: body.toString() });
    const txt = await r.text();
    let j; try { j = JSON.parse(txt); }
    catch(e) { Swal.fire('Error', 'Server tidak balas JSON (HTTP '+r.status+'). Isi: '+txt.slice(0,300), 'error'); return; }
    await Swal.fire(j.success ? 'Berhasil' : 'Gagal', j.message, j.success ? 'success' : 'error');
    if (r.status === 401) location.href = 'login.php';
    if (j.success) location.reload();
  } catch(e) { Swal.fire('Error', 'Gagal konek ke server: '+e.message, 'error'); }
}
</script>
<?php endif; ?>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
