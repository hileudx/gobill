import { NextRequest } from 'next/server';
import { queryAll, queryExec, queryOne } from '@/lib/server/db';
import { fail, json, requireCap } from '@/lib/server/auth';
import { nowJakarta } from '@/lib/server/time';

function parseCSV(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); field = ''; rows.push(row); row = []; }
    else field += ch;
  }
  if (field.length || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row); }
  return rows;
}
function normalizePhone(phone: string) {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  return digits;
}

// Batas impor: cegah payload raksasa menghabiskan memori/waktu proses.
// 1 MB teks / 2000 baris data jauh di atas kebutuhan impor pelanggan
// manual lewat textarea; pecah file yang lebih besar jadi beberapa impor.
const MAX_CSV_BYTES = 1024 * 1024;
const MAX_CSV_ROWS = 2000;

export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'customers.import');
  if (u instanceof Response) return u;
  const body = await req.json().catch(() => ({} as any));
  const csvText = String(body.csv_data || '');
  if (!csvText.trim()) return fail('Data CSV kosong.', 400);
  if (Buffer.byteLength(csvText, 'utf8') > MAX_CSV_BYTES) {
    return fail(`Data CSV terlalu besar (maks ${MAX_CSV_BYTES / 1024} KB). Pecah menjadi beberapa impor.`, 413);
  }
  const parsed = parseCSV(csvText).filter(r => r.some(c => c.trim()));
  const records = parsed.filter((r, i) => !(i === 0 && /^nama\s*$/i.test((r[0] || '').trim())));
  if (!records.length) return fail('Data CSV kosong.', 400);
  if (records.length > MAX_CSV_ROWS) {
    return fail(`Data CSV terlalu banyak baris (${records.length} > maks ${MAX_CSV_ROWS}). Pecah menjadi beberapa impor.`, 413);
  }

  const [routers, packages, customers] = await Promise.all([
    queryAll('SELECT id,lokasi_site FROM routers'),
    queryAll("SELECT id,nama_paket FROM packages WHERE COALESCE(tipe,'pppoe') <> 'hotspot'"),
    queryAll('SELECT id,nama_pelanggan,pppoe_username,whatsapp FROM customers'),
  ]);
  const pkgMap = new Map(packages.map(p => [String(p.nama_paket || '').toLocaleLowerCase(), Number(p.id)]));
  const routerMap = new Map(routers.map(r => [String(r.lokasi_site || '').toLocaleLowerCase(), Number(r.id)]));
  const usernames = new Set(customers.map(c => String(c.pppoe_username || '').toLowerCase()).filter(Boolean));
  const phones = new Map<string, string>();
  for (const c of customers) {
    const n = normalizePhone(String(c.whatsapp || ''));
    if (n) phones.set(n, String(c.nama_pelanggan || ''));
  }
  const errors: string[] = [];
  let created = 0, skipped = 0;
  for (const cols of records) {
    const get = (n: number) => String(cols[n] || '').trim();
    const [name, phone, address, pppoe, routerName, packageName] = [0,1,2,3,4,5].map(get);
    let status = get(6).toLowerCase();
    if (cols.length < 3) { skipped++; errors.push(`Baris lewati (kurang kolom): ${cols.join(',')}`); continue; }
    if (!name || !pppoe) { skipped++; errors.push(`Lewati: nama/pppoe kosong: ${pppoe}`); continue; }
    if (usernames.has(pppoe.toLowerCase())) { skipped++; errors.push(`Lewati (pppoe sudah ada): ${pppoe}`); continue; }
    const phoneNorm = normalizePhone(phone);
    if (phoneNorm && phones.has(phoneNorm)) { skipped++; errors.push(`Lewati (WA sudah terdaftar atas nama ${phones.get(phoneNorm)}): ${name}`); continue; }
    const packageId = pkgMap.get(packageName.toLocaleLowerCase());
    if (!packageId) { skipped++; errors.push(`Lewati (paket tidak dikenal): ${packageName} untuk ${name}`); continue; }
    // Router bernama tapi tidak dikenal: baris ditolak & dilaporkan,
    // bukan disimpan dengan router_id null diam-diam. Kolom router kosong
    // tetap boleh (pelanggan tanpa router, seperti registrasi manual).
    let routerId: number | null = null;
    if (routerName) {
      const found = routerMap.get(routerName.toLocaleLowerCase());
      if (!found) { skipped++; errors.push(`Lewati (router tidak dikenal): ${routerName} untuk ${name}`); continue; }
      routerId = found;
    }
    if (status !== 'aktif' && status !== 'isolir') status = 'aktif';
    try {
      await queryExec("INSERT INTO customers (nama_pelanggan,alamat,whatsapp,pppoe_username,router_id,package_id,status,status_koneksi,created_at) VALUES (?,?,?,?,?,?,?,'offline',?)", [name,address,phone,pppoe,routerId,packageId,status,nowJakarta()]);
      usernames.add(pppoe.toLowerCase());
      if (phoneNorm) phones.set(phoneNorm, name);
      created++;
    } catch (e: any) { skipped++; errors.push('Lewati: ' + (e?.message || String(e))); }
  }
  return json({
    success: true,
    message: `Impor selesai: ${created} ditambahkan, ${skipped} dilewati. PERINGATAN: secret PPPoE di MikroTik BELUM dibuat, buat manual per pelanggan/router dengan password sama dengan username PPPoE-nya, atau edit pelanggan di aplikasi agar secret dibuat otomatis dengan password sama dengan username.`,
    created, skipped, errors: errors.slice(0, 50),
  });
}
