<?php
// Halaman Daftar Tagihan: lihat detail + tandai lunas + kirim WA per-tagihan.
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/sidebar.php';

$filter = in_array($_GET['filter'] ?? '', ['berjalan', 'lunas', 'nunggak'], true) ? $_GET['filter'] : '';
$where = '';
if ($filter === 'berjalan') $where = "WHERE i.status NOT IN ('paid','lunas') AND i.batas_bayar >= CURDATE()";
elseif ($filter === 'lunas') $where = "WHERE i.status IN ('paid','lunas')";
elseif ($filter === 'nunggak') $where = "WHERE i.status NOT IN ('paid','lunas') AND i.batas_bayar < CURDATE()";
$rows = $pdo->query("SELECT i.*, c.nama_pelanggan AS cname, py.tanggal_bayar, u.name AS admin_name
    FROM invoices i JOIN customers c ON c.id=i.customer_id
    LEFT JOIN payments py ON py.invoice_id=i.id
    LEFT JOIN users u ON u.id=py.diproses_oleh
    $where ORDER BY i.batas_bayar DESC, i.id DESC")->fetchAll();
$filterLabel = ['berjalan' => 'Tagihan Berjalan', 'lunas' => 'Tagihan Lunas', 'nunggak' => 'Tagihan Nunggak'][$filter] ?? '';
$totalHariIni = null;
if ($filter === 'lunas') {
    $totalHariIni = $pdo->query("SELECT COALESCE(SUM(nominal_bayar),0) FROM payments WHERE DATE(tanggal_bayar)=CURDATE()")->fetchColumn();
}
?>
<div class="mb-3">
  <a class="btn btn-sm <?= $filter === '' ? 'btn-primary' : 'btn-outline-primary' ?>" href="invoices.php">Semua</a>
  <a class="btn btn-sm <?= $filter === 'berjalan' ? 'btn-primary' : 'btn-outline-primary' ?>" href="invoices.php?filter=berjalan">Berjalan</a>
  <a class="btn btn-sm <?= $filter === 'lunas' ? 'btn-primary' : 'btn-outline-primary' ?>" href="invoices.php?filter=lunas">Lunas</a>
  <a class="btn btn-sm <?= $filter === 'nunggak' ? 'btn-primary' : 'btn-outline-primary' ?>" href="invoices.php?filter=nunggak">Nunggak</a>
</div>
<?php if ($filterLabel !== ''): ?>
<div class="alert alert-info">Menampilkan: <b><?= htmlspecialchars($filterLabel) ?></b> (<?= count($rows) ?> data)
<?php if ($totalHariIni !== null): ?> • Total masuk hari ini: <b>Rp <?= number_format((float)$totalHariIni) ?></b><?php endif; ?>
<a href="invoices.php" class="alert-link ml-2">Tampilkan Semua</a></div>
<?php endif; ?>
<?php if (isSuperAdmin()): ?>
<p class="mb-3"><a href="invoices_mass.php" class="btn btn-success"><i class="fas fa-file-invoice mr-1"></i>Buat Tagihan Massal</a> <span class="text-muted">— buat tagihan baru untuk periode tertentu ada di menu ini</span></p>
<?php endif; ?>
<div class="card"><div class="card-body table-responsive p-2">
<table id="tblInv" class="table table-bordered table-striped table-sm" style="width:100%">
<thead><tr><th>Pelanggan</th><th>Periode</th><th>Nominal</th><th>Jatuh Tempo</th><th>Status</th><th>Aksi</th></tr></thead>
<tbody>
<?php foreach($rows as $i): ?>
<tr><td><?= htmlspecialchars($i['cname']) ?></td><td><?= htmlspecialchars($i['periode_bulan'] ?? '-') ?></td>
<td>Rp <?= number_format((float)$i['total_tagihan']) ?></td><td><?= htmlspecialchars($i['batas_bayar']) ?></td>
<td><span class="badge badge-<?= in_array($i['status'], ['paid','lunas'], true) ? 'success' : 'warning' ?>"><?= htmlspecialchars($i['status']) ?></span></td>
<td style="white-space:nowrap"><button class="btn btn-sm btn-primary" data-toggle="modal" data-target="#modalInvDetail"
  data-nomor="<?= htmlspecialchars($i['nomor_tagihan']) ?>" data-cname="<?= htmlspecialchars($i['cname']) ?>"
  data-periode="<?= htmlspecialchars($i['periode_bulan'] ?? '-') ?>" data-nominal="<?= (float)$i['total_tagihan'] ?>"
  data-jatuh="<?= htmlspecialchars($i['batas_bayar']) ?>" data-status="<?= htmlspecialchars($i['status']) ?>"
  data-lunas="<?= htmlspecialchars($i['tanggal_lunas'] ?? $i['tanggal_bayar'] ?? '-') ?>"
  data-admin="<?= htmlspecialchars($i['admin_name'] ?? '-') ?>">Detail</button>
<?php if(!in_array($i['status'], ['paid','lunas'], true) && isSuperAdmin()): ?> <button class="btn btn-sm btn-success" onclick="payInv(<?= $i['id'] ?>)">Tandai Lunas</button><?php endif; ?>
<?php if(isSuperAdmin()): ?> <button class="btn btn-sm btn-info" onclick="waInv(<?= $i['id'] ?>)" title="Kirim via WhatsApp"><i class="fab fa-whatsapp"></i></button><?php endif; ?></td></tr>
<?php endforeach; ?>
</tbody>
</table>
</div></div>
<script>
async function payInv(id){
  const tanya = await Swal.fire({
    title: 'Tandai lunas?',
    text: 'Tagihan akan dilunasi + pelanggan diaktifkan di MikroTik.',
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'Ya, lunaskan',
    cancelButtonText: 'Batal'
  });
  if (!tanya.isConfirmed) return;
  Swal.fire({ title: 'Memproses...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    const r = await fetch('api/pay_invoice.php',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'invoice_id='+encodeURIComponent(id)});
    const txt = await r.text();
    let j;
    try { j = JSON.parse(txt); }
    catch(e) { Swal.fire('Error', 'Server tidak balas JSON (HTTP '+r.status+'). Isi: '+txt.slice(0,300), 'error'); return; }
    if (j.success) {
      await Swal.fire('Berhasil', j.message, 'success');
      location.reload();
    } else {
      await Swal.fire('Gagal', j.message, 'error');
      if (r.status === 401) location.href = 'login.php';
    }
  } catch(e) { Swal.fire('Error', 'Gagal konek ke server: '+e.message, 'error'); }
}
async function waInv(id){
  Swal.fire({ title: 'Mengirim WA...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    const r = await fetch('api/wa_send_invoice.php',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'invoice_id='+encodeURIComponent(id)});
    const txt = await r.text();
    let j;
    try { j = JSON.parse(txt); }
    catch(e) { Swal.fire('Error', 'Server tidak balas JSON (HTTP '+r.status+')', 'error'); return; }
    await Swal.fire(j.success ? 'Berhasil' : 'Gagal', j.message, j.success ? 'success' : 'error');
    if (r.status === 401) location.href = 'login.php';
  } catch(e) { Swal.fire('Error', 'Gagal konek ke server: '+e.message, 'error'); }
}
</script>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
<div class="modal fade" id="modalInvDetail" tabindex="-1" role="dialog" aria-labelledby="modalInvDetailLabel" aria-hidden="true">
  <div class="modal-dialog modal-lg" role="document">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title" id="modalInvDetailLabel">Detail Tagihan</h5>
        <button type="button" class="close" data-dismiss="modal" aria-label="Tutup"><span aria-hidden="true">&times;</span></button>
      </div>
      <div class="modal-body">
        <table class="table table-sm table-borderless mb-3">
          <tr><th style="width:150px">No. Tagihan</th><td class="v-nomor"></td></tr>
          <tr><th>Pelanggan</th><td class="v-cname"></td></tr>
          <tr><th>Periode</th><td class="v-periode"></td></tr>
          <tr><th>Nominal</th><td class="v-nominal"></td></tr>
          <tr><th>Jatuh Tempo</th><td class="v-jatuh"></td></tr>
          <tr><th>Status</th><td class="v-status"></td></tr>
          <tr><th>Tanggal Lunas</th><td class="v-lunas"></td></tr>
          <tr><th>Petugas</th><td class="v-admin"></td></tr>
        </table>
        <div id="kwitansiBox" style="display:none">
          <hr>
          <div id="kwitansi" style="border:2px solid #333;border-radius:10px;padding:20px;position:relative;background:#fff;color:#000">
            <div style="text-align:center;margin-bottom:10px">
              <img src="assets/img/logo.png" alt="Billing Mikrotik" style="max-width:220px;aspect-ratio:669/373;object-fit:contain;background:#000;border-radius:8px;padding:6px 14px;">
              <h4 style="margin:10px 0 0;letter-spacing:2px">KWITANSI PEMBAYARAN</h4>
            </div>
            <table style="width:100%;font-size:14px" cellspacing="4">
              <tr><td style="width:140px">No. Kwitansi</td><td>: <b class="k-nomor"></b></td></tr>
              <tr><td>Tanggal</td><td>: <span class="k-tanggal"></span></td></tr>
              <tr><td>Diterima dari</td><td>: <b class="k-nama"></b></td></tr>
              <tr><td>Periode</td><td>: <span class="k-periode"></span></td></tr>
              <tr><td>Jumlah</td><td>: <b class="k-nominal"></b></td></tr>
              <tr><td>Terbilang</td><td>: <i class="k-terbilang"></i></td></tr>
              <tr><td>Petugas</td><td>: <span class="k-admin"></span></td></tr>
            </table>
            <div style="display:flex;justify-content:space-between;margin-top:25px;font-size:14px">
              <div>Penerima,<br><br><br>(<span class="k-admin2"></span>)</div>
              <div style="color:#c00;border:3px solid #c00;border-radius:8px;padding:4px 18px;font-weight:bold;transform:rotate(-8deg);align-self:center">LUNAS</div>
            </div>
          </div>
        </div>
      </div>
      <div class="modal-footer justify-content-between">
        <div><button type="button" class="btn btn-info" id="btnPrintKwitansi" style="display:none">Print Kwitansi</button></div>
        <button type="button" class="btn btn-secondary" data-dismiss="modal">Tutup</button>
      </div>
    </div>
  </div>
</div>
<script>
$(function(){
  $('#tblInv').DataTable({ responsive: true, autoWidth: false, language: window.DT_LANG || {} });
});
function rupiah(n){ return 'Rp ' + Number(n).toLocaleString('id-ID'); }
function terbilang(n){
  n = Math.floor(Math.abs(Number(n)));
  const a = ['','satu','dua','tiga','empat','lima','enam','tujuh','delapan','sembilan','sepuluh','sebelas'];
  if (n < 12) return a[n];
  if (n < 20) return terbilang(n-10) + ' belas';
  if (n < 100) return terbilang(Math.floor(n/10)) + ' puluh ' + terbilang(n%10);
  if (n < 200) return 'seratus ' + terbilang(n-100);
  if (n < 1000) return terbilang(Math.floor(n/100)) + ' ratus ' + terbilang(n%100);
  if (n < 2000) return 'seribu ' + terbilang(n-1000);
  if (n < 1000000) return terbilang(Math.floor(n/1000)) + ' ribu ' + terbilang(n%1000);
  if (n < 1000000000) return terbilang(Math.floor(n/1000000)) + ' juta ' + terbilang(n%1000000);
  return terbilang(Math.floor(n/1000000000)) + ' milyar ' + terbilang(n%1000000000);
}
var invData = {};
$('#modalInvDetail').on('show.bs.modal', function(e){
  const b = $(e.relatedTarget), m = $(this);
  invData = { nomor: b.data('nomor'), cname: b.data('cname'), periode: b.data('periode'),
    nominal: b.data('nominal'), jatuh: b.data('jatuh'), status: b.data('status'),
    lunas: b.data('lunas'), admin: b.data('admin') };
  const paid = (invData.status === 'paid' || invData.status === 'lunas');
  m.find('.v-nomor').text(invData.nomor);
  m.find('.v-cname').text(invData.cname);
  m.find('.v-periode').text(invData.periode);
  m.find('.v-nominal').text(rupiah(invData.nominal));
  m.find('.v-jatuh').text(invData.jatuh);
  m.find('.v-status').html('<span class="badge badge-' + (paid ? 'success' : 'warning') + '">' + $('<div>').text(invData.status).html() + '</span>');
  m.find('.v-lunas').text(invData.lunas);
  m.find('.v-admin').text(invData.admin);
  m.find('#kwitansiBox').toggle(paid);
  m.find('#btnPrintKwitansi').toggle(paid);
  if (paid) {
    m.find('.k-nomor').text(invData.nomor);
    m.find('.k-tanggal').text(invData.lunas);
    m.find('.k-nama').text(invData.cname);
    m.find('.k-periode').text(invData.periode);
    m.find('.k-nominal').text(rupiah(invData.nominal));
    m.find('.k-terbilang').text(terbilang(invData.nominal).replace(/\s+/g,' ').trim() + ' rupiah');
    m.find('.k-admin').text(invData.admin);
    m.find('.k-admin2').text(invData.admin);
  }
});
$('#btnPrintKwitansi').on('click', function(){
  const w = window.open('', '_blank', 'width=800,height=600');
  w.document.write('<html><head><title>Kwitansi ' + invData.nomor + '</title></head><body>' +
    document.getElementById('kwitansi').outerHTML +
    '<scr' + 'ipt>window.onload=function(){window.print();}</scr' + 'ipt></body></html>');
  w.document.close();
});
</script>
