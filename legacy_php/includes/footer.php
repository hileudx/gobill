<?php // Tag penutup </body>, pemanggil script JS, & fungsi modal ?>
</div><!-- /.content-wrapper -->
</div><!-- /.wrapper -->
<script src="assets/js/jquery.min.js"></script>
<script src="assets/js/bootstrap.bundle.min.js"></script>
<script src="assets/js/adminlte.min.js"></script>
<script src="assets/js/jquery.dataTables.min.js"></script>
<script src="assets/js/dataTables.bootstrap4.min.js"></script>
<script src="assets/js/sweetalert2.min.js"></script>
<script>
window.DT_LANG = {
  search: 'Cari:',
  lengthMenu: 'Tampil _MENU_ data',
  info: 'Menampil _START_ - _END_ dari _TOTAL_ data',
  infoEmpty: 'Tidak ada data',
  infoFiltered: '(difilter dari _MAX_ total data)',
  zeroRecords: 'Data tidak ditemukan',
  emptyTable: 'Belum ada data',
  paginate: { first: 'Awal', last: 'Akhir', next: '»', previous: '«' }
};
// Konfirmasi hapus global: <a href="..." data-confirm-delete="Nama item">
document.addEventListener('click', function(e){
  var a = e.target.closest('[data-confirm-delete]');
  if (!a || typeof Swal === 'undefined') return;
  e.preventDefault();
  var nama = a.getAttribute('data-confirm-delete') || 'data ini';
  Swal.fire({
    title: 'Hapus ' + nama + '?',
    text: 'Data yang dihapus tidak bisa dikembalikan.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Ya, hapus',
    cancelButtonText: 'Batal'
  }).then(function(r){ if (r.isConfirmed) window.location.href = a.href; });
});
</script>
<?php if (!empty($_SESSION['flash'])): ?>
<script>
document.addEventListener('DOMContentLoaded', function(){
  if (typeof Swal !== 'undefined') {
    Swal.fire({ icon: <?= json_encode($_SESSION['flash']['type'] ?? 'success') ?>, title: <?= json_encode($_SESSION['flash']['message'] ?? 'Berhasil') ?>, timer: 2500, showConfirmButton: false });
  }
});
</script>
<?php unset($_SESSION['flash']); endif; ?>
</body>
</html>
