import { getSetting, queryAll, queryExec, queryOne, txExecResult } from './db';
import { renderReceipt } from './receipt';
import { acquireLease, releaseLease } from './sync';
import { jakartaPlusMinutes, nowJakarta, timeJakartaHHMM, todayJakarta } from './time';

export function normalizeWaPhone(raw: string) {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d.length >= 9 && d.length <= 16 ? d : '';
}
export function waDefaultTemplate(key: string) {
  if (key === 'wa_tpl_tagihan') return 'Halo {nama}, tagihan internet GoBill periode {periode} sebesar {nominal} telah terbit (No: {nomor}). Mohon dibayar sebelum {jatuh_tempo}. Terima kasih.';
  if (key === 'wa_tpl_aktivasi') return 'Pelanggan yang terhormat,\nLayanan anda telah di Aktivasi\nNama : *{nama}*\nID : {ppp}\nSelamat menikmati layanan internet kami\nTerimakasih.\n_Pesan Otomatis Sistem_';
  return 'Terima kasih {nama}, pembayaran {nominal} untuk periode {periode} (No: {nomor}) telah kami terima pada {tanggal_lunas}. Petugas: {admin}.';
}
// Satu renderer template untuk semua jalur WA (massal, aktivasi, manual,
// kwitansi, tagihan). Mendukung {{nama}} dan {nama} dengan hasil sama,
// supaya template tersimpan tidak mengirim placeholder mentah di jalur mana
// pun (temuan T7).
export function renderTemplate(template: string, values: Record<string, any>): string {
  return String(template || '').replace(
    /\{\{\s*([a-z_]+)\s*\}\}|\{([a-z_]+)\}/gi,
    (_, doubleKey, singleKey) => String(values[String(doubleKey || singleKey).toLowerCase()] ?? ''),
  );
}

// Template tersimpan kosong -> pakai default, jangan antre/kirim pesan kosong.
export async function waTemplate(key: string): Promise<string> {
  const stored = await getSetting(key, '');
  return stored.trim() ? stored : waDefaultTemplate(key);
}

export async function renderWa(template: string, data: Record<string, any>) {
  const salamRaw = await getSetting('wa_salam_list', 'Halo\nHai\nAssalamualaikum');
  const salams = salamRaw.split(/[\n,]/).map(v => v.trim()).filter(Boolean);
  const values = { salam: salams[Math.floor(Math.random() * Math.max(1, salams.length))] || 'Halo', ...data };
  return renderTemplate(template, values);
}

// Antrekan WA dengan dedup_key unik (index uq_wa_queue_dedup) +
// ON CONFLICT DO NOTHING: konkuren/klik ganda tidak membuat antrean dobel
// untuk kunci yang sama. Mengembalikan true bila baris baru benar-benar masuk.
export async function enqueueWa(opts: {
  customerId: number; invoiceId?: number | null; tipe: string;
  target: string; pesan: string; dedupKey?: string | null;
}): Promise<boolean> {
  if (!opts.pesan.trim()) return false;
  // scheduled_at/created_at eksplisit Asia/Jakarta: default kolom
  // datetime('now','localtime') bergantung timezone server/DB.
  const now = nowJakarta();
  const res = await queryExec(
    "INSERT INTO wa_queue (customer_id, invoice_id, tipe, target, pesan, dedup_key, status, scheduled_at, created_at) VALUES (?,?,?,?,?,?,'pending',?,?) ON CONFLICT DO NOTHING",
    [opts.customerId || null, opts.invoiceId ?? null, opts.tipe, opts.target, opts.pesan, opts.dedupKey ?? null, now, now],
  );
  return res.changes > 0;
}

// Batalkan antrean tagihan pending untuk tagihan yang baru lunas, termasuk
// baris lama tanpa invoice_id (dicocokkan lewat nomor tagihan di pesan).
export async function cancelInvoiceWaQueue(invoiceId: number) {
  const inv = await queryOne('SELECT customer_id, nomor_tagihan FROM invoices WHERE id=?', [invoiceId]).catch(() => null);
  await queryExec(
    "UPDATE wa_queue SET status='cancelled', respon='Dibatalkan: tagihan sudah lunas.' WHERE status='pending' AND tipe='tagihan' AND invoice_id=?",
    [invoiceId],
  ).catch(() => {});
  if (inv) {
    await queryExec(
      "UPDATE wa_queue SET status='cancelled', respon='Dibatalkan: tagihan sudah lunas.' WHERE status='pending' AND tipe='tagihan' AND invoice_id IS NULL AND customer_id=? AND pesan LIKE ?",
      [inv.customer_id, `%${inv.nomor_tagihan}%`],
    ).catch(() => {});
  }
}

async function waBase() { return (await getSetting('wa_api_url','http://127.0.0.1:3000')).replace(/\/+$/,''); }
async function waHeaders() {
  const headers: Record<string,string> = { 'Content-Type':'application/json' };
  const token = await getSetting('wa_api_token','');
  if (token) headers.Authorization = 'Basic ' + Buffer.from(token).toString('base64');
  const device = await getSetting('wa_device_id','');
  if (device) headers['X-Device-Id'] = device;
  return headers;
}
async function gatewayFetch(method: string, path: string, body?: any, timeoutMs = 15000) {
  const base = await waBase();
  const headers = await waHeaders();
  const resp = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  const text = await resp.text();
  let json: any = {};
  try { json = JSON.parse(text); } catch { json = { message:text }; }
  return { status:resp.status, data:json, text };
}
function gowaData(out: any) { return out?.results && typeof out.results === 'object' ? out.results : out?.data && typeof out.data === 'object' ? out.data : out || {}; }
function waOk(status: number, data: any) {
  const code = String(data?.code || '').toUpperCase();
  return status >= 200 && status < 300 && ['200','SUCCESS','OK'].includes(code);
}
async function logWa(customerId: number, type: string, target: string, message: string, status: string, response: string) {
  try { await queryExec('INSERT INTO wa_logs (customer_id,tipe,target,pesan,status,respon,created_at) VALUES (?,?,?,?,?,?,?)', [customerId || null,type,target,message,status,response,nowJakarta()]); } catch (e) { console.error('[wa] log failure',e); }
}
export async function sendWaImage(customerId:number,type:string,phone:string,caption:string,imagePath:string) {
  const target=normalizeWaPhone(phone);
  if(!target){await logWa(customerId,type,phone,caption,'gagal','nomor tidak valid');return {ok:false,message:'Nomor WA tidak valid.'};}
  try {
    const file=await (await import('node:fs/promises')).readFile(imagePath);
    const form=new FormData();
    form.set('phone',target); form.set('caption',caption);
    form.set('image',new Blob([new Uint8Array(file)],{type:'image/png'}),imagePath.split('/').pop() || 'kwitansi.png');
    const headers:Record<string,string>={};
    const token=await getSetting('wa_api_token',''); if(token)headers.Authorization='Basic '+Buffer.from(token).toString('base64');
    const device=await getSetting('wa_device_id',''); if(device)headers['X-Device-Id']=device;
    const response=await fetch((await waBase())+'/send/image',{method:'POST',headers,body:form,signal:AbortSignal.timeout(30000)});
    const text=await response.text(); let data:any={}; try{data=JSON.parse(text);}catch{data={message:text};}
    const ok=waOk(response.status,data); const message=String(data?.message || text || `GOWA HTTP ${response.status}`);
    await logWa(customerId,type,target,caption,ok?'terkirim':'gagal',text);
    return {ok,message};
  } catch(e:any) {
    await logWa(customerId,type,target,caption,'gagal',e?.message || String(e));
    return {ok:false,message:e?.message || 'Gagal mengirim gambar ke gateway WA.'};
  }
}
export async function sendWa(customerId: number, type: string, phone: string, message: string) {
  const target = normalizeWaPhone(phone);
  if (!target) { await logWa(customerId,type,phone,message,'gagal','nomor tidak valid'); return { ok:false, message:'Nomor WA tidak valid.' }; }
  try {
    const res = await gatewayFetch('POST','/send/message',{ phone:target, message });
    const ok = waOk(res.status,res.data);
    const resultMessage = String(res.data?.message || res.text || `GOWA HTTP ${res.status}`);
    await logWa(customerId,type,target,message,ok?'terkirim':'gagal',res.text);
    return { ok, message:resultMessage };
  } catch (e: any) {
    await logWa(customerId,type,target,message,'gagal',e?.message || String(e));
    return { ok:false, message:e?.message || 'Gagal menghubungi gateway WA.' };
  }
}
export async function gowaStatus() {
  const device = await getSetting('wa_device_id','');
  const route = device ? `/devices/${encodeURIComponent(device)}/status` : '/app/status';
  try {
    const res = await gatewayFetch('GET',route,undefined,5000);
    if (res.status < 200 || res.status >= 300) return { ok:false, connected:false, message:`GOWA HTTP ${res.status}` };
    const data = gowaData(res.data);
    const connected = data.is_connected === true && data.is_logged_in === true;
    return { ok:connected, connected, message:connected?'Terhubung':'Belum terhubung', data };
  } catch (e: any) { return { ok:false, connected:false, message: e?.name === 'TimeoutError' || /aborted|timeout/i.test(e?.message || '') ? 'GOWA tidak dapat dihubungi (timeout). Periksa Base URL & gateway.' : e?.message || 'GOWA tidak dapat dihubungi.' }; }
}
export async function gowaQrLogin() {
  const device = await getSetting('wa_device_id','');
  const route = device ? `/devices/${encodeURIComponent(device)}/login` : '/app/qr';
  try {
    const res = await gatewayFetch('GET',route,undefined,8000);
    const code = String(res.data?.code || '').toUpperCase();
    if (res.status < 200 || res.status >= 300) {
      if (code.includes('ALREADY_LOGGED_IN')) {
        const status = await gowaStatus();
        if (status.connected) return { ok:true, already_logged_in:true };
      }
      return { ok:false, message:`GOWA HTTP ${res.status}: ${res.data?.message || ''}` };
    }
    const data = gowaData(res.data);
    return { ok:true, qr_link:data.qr_link || data.qrLink || data.qrcode || data.qrString || '', qr_duration:data.qr_duration, already_logged_in:!!data.is_logged_in };
  } catch (e: any) { return { ok:false, message:e?.message || 'Gagal menghubungi GOWA.' }; }
}

export async function sendInvoiceWhatsApp(invoice:any,admin:string,forcePaid=false) {
  const phone=normalizeWaPhone(String(invoice.whatsapp || ''));
  if(!phone)return {ok:false,message:'Nomor WA pelanggan kosong/tidak valid.'};
  const paid=forcePaid || ['paid','lunas'].includes(String(invoice.status));
  const kind=paid?'kwitansi':'tagihan';
  const templateKey=paid?'wa_tpl_kwitansi':'wa_tpl_tagihan';
  const amount='Rp '+new Intl.NumberFormat('id-ID').format(Number(invoice.total_tagihan || 0));
  const paidDate=String(invoice.tanggal_lunas || todayJakarta());
  const vars={nama:invoice.nama_pelanggan,periode:invoice.periode_bulan,nominal:amount,nomor:invoice.nomor_tagihan,jatuh_tempo:invoice.batas_bayar,tanggal_lunas:paidDate,admin};
  if(paid && (await getSetting('wa_kwitansi_image','1'))==='1') {
    try {
      const receipt=await renderReceipt({number:String(invoice.nomor_tagihan || 'x'),paidDate,customer:String(invoice.nama_pelanggan || ''),period:String(invoice.periode_bulan || ''),amount:Number(invoice.total_tagihan || 0),admin});
      const captionTpl=await waTemplate('wa_tpl_kwitansi');
      const caption=await renderWa(captionTpl,vars);
      const result=await sendWaImage(Number(invoice.customer_id || 0),kind,phone,caption,receipt.fullPath);
      if(result.ok)return {ok:true,message:`WA ${kind} gambar terkirim.`};
    } catch(e) {console.error('[wa receipt]',e);}
  }
  const template=await waTemplate(templateKey);
  const message=await renderWa(template,vars);
  return sendWa(Number(invoice.customer_id || 0),kind,phone,message);
}

/**
 * Antrekan WA tagihan (belum lunas) ke wa_queue — jalur yang sama dengan
 * tagihan massal. Gateway nonaktif tidak membatalkan antrean;
 * pesan terkirim oleh proses antrean setelah WA diaktifkan.
 * Mengembalikan status agar pemanggil bisa melaporkan antre/lewat/gagal.
 */
export async function queueInvoiceWhatsApp(invoice:any): Promise<{status:'antre'|'lewat'|'gagal', alasan?:string, phone?:string}> {
  const phone=normalizeWaPhone(String(invoice.whatsapp || ''));
  if(!phone) return {status:'lewat',alasan:'nomor WA kosong/tidak valid'};
  const template=await waTemplate('wa_tpl_tagihan');
  const amount='Rp '+new Intl.NumberFormat('id-ID').format(Number(invoice.total_tagihan || 0));
  const message=await renderWa(template,{nama:invoice.nama_pelanggan,periode:invoice.periode_bulan,nominal:amount,nomor:invoice.nomor_tagihan,jatuh_tempo:invoice.batas_bayar});
  if(!message.trim()) return {status:'lewat',alasan:'template WA kosong',phone};
  // Dedupe per tagihan per hari (Asia/Jakarta): klik ganda/bulk ulang hari
  // yang sama tidak mengantrekan dobel; kirim ulang hari berikutnya tetap bisa.
  const dedupKey=invoice.id ? `tagihan:${invoice.id}:${todayJakarta()}` : null;
  try{
    const inserted=await enqueueWa({customerId:Number(invoice.customer_id||0),invoiceId:invoice.id?Number(invoice.id):null,tipe:'tagihan',target:phone,pesan:message,dedupKey});
    if(!inserted) return {status:'lewat',alasan:'sudah diantrekan hari ini',phone};
    return {status:'antre',phone};
  }catch(e:any){ return {status:'gagal',alasan:e?.message||'gagal menulis antrean',phone}; }
}

let queueBusy = false;
export async function processWaQueue(force = false) {
  if (queueBusy) return { success:false,message:'Proses antrean WA sedang berjalan.',skipped:true,sent:0,failed:0,processed:0,cancelled:0 };
  queueBusy = true;
  // Lease DB menggantikan ketergantungan pada queueBusy in-memory saja:
  // instance lain tidak memproses antrean yang sama bersamaan (T8). Klaim
  // per baris (pending -> sending kondisional) tetap jadi pagar kedua.
  const leaseToken = await acquireLease('wa_queue', 30 * 60 * 1000).catch(() => null);
  if (!leaseToken) {
    queueBusy = false;
    return { success:false,message:'Proses antrean WA sedang berjalan di instance lain.',skipped:true,sent:0,failed:0,processed:0,cancelled:0 };
  }
  try {
    if ((await getSetting('wa_enabled','0')) !== '1') return { success:false,message:'WA gateway nonaktif.',skipped:true,sent:0,failed:0,processed:0,cancelled:0 };
    const jamKeMenit = (v: string, fallback: number) => {
      const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v || '').trim());
      return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
    };
    const startRaw = await getSetting('wa_jam_mulai','07:00'), endRaw = await getSetting('wa_jam_selesai','21:00');
    const start = jamKeMenit(startRaw, 7 * 60), end = jamKeMenit(endRaw, 21 * 60);
    const nowStr = timeJakartaHHMM();
    const now = jamKeMenit(nowStr, 0);
    // Jendela boleh lewat tengah malam (mis. 21:00-05:00). Mulai == selesai
    // berarti jendela kosong (perilaku lama), bukan 24 jam.
    const dalamJendela = start < end ? (now >= start && now < end)
      : start > end ? (now >= start || now < end) : false;
    if (!force && !dalamJendela) return { success:false,message:`Di luar jam kirim (${startRaw}-${endRaw}).`,skipped:true,sent:0,failed:0,processed:0,cancelled:0 };
    let max = Number(await getSetting('wa_max_per_run','20'));
    max = Number.isFinite(max) && max >= 1 ? Math.min(500, Math.trunc(max)) : 20;
    // Batas jadwal dihitung di aplikasi (Asia/Jakarta) dan dikirim sebagai
    // parameter; scheduled_at tersimpan dalam format string yang sama.
    const rows = await queryAll("SELECT * FROM wa_queue WHERE ((status='pending' AND (scheduled_at IS NULL OR scheduled_at<=?)) OR (status='sending' AND scheduled_at IS NOT NULL AND scheduled_at<=?)) ORDER BY id ASC LIMIT ?",[nowJakarta(),nowJakarta(),max]);
    let sent=0, failed=0, processed=0, cancelled=0;
    for (const row of rows) {
      const claimNow = nowJakarta();
      const claimed = await txExecResult([["UPDATE wa_queue SET status='sending',scheduled_at=? WHERE id=? AND ((status='pending' AND (scheduled_at IS NULL OR scheduled_at<=?)) OR (status='sending' AND scheduled_at<=?))",jakartaPlusMinutes(10),row.id,claimNow,claimNow]]);
      if (!claimed[0]) continue;
      processed++;
      // Validasi ulang sebelum kirim (T7): pesan antrean adalah snapshot.
      // Tagihan yang sudah lunas/dihapus tidak boleh menerima pesan tagihan;
      // nomor tujuan memakai nomor pelanggan terkini; tipe antrean lama yang
      // fiturnya sudah dihapus dibatalkan, tidak dikirim.
      let target = String(row.target || '');
      let cancelReason = '';
      const tipe = String(row.tipe || '');
      if (!['tagihan','aktivasi','kwitansi','manual','tes'].includes(tipe)) {
        cancelReason = 'Dibatalkan: jenis pesan ini sudah tidak didukung.';
      } else if (!String(row.pesan || '').trim()) {
        cancelReason = 'Dibatalkan: pesan kosong.';
      } else if (row.invoice_id) {
        const inv = await queryOne(
          'SELECT i.status, c.whatsapp FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id WHERE i.id=?',
          [row.invoice_id],
        );
        if (!inv) cancelReason = 'Dibatalkan: tagihan sudah dihapus.';
        else if (tipe === 'tagihan' && ['paid','lunas'].includes(String(inv.status))) {
          cancelReason = 'Dibatalkan: tagihan sudah lunas.';
        } else {
          const latest = normalizeWaPhone(String(inv.whatsapp || ''));
          if (latest) target = latest;
          else cancelReason = 'Dibatalkan: nomor WA pelanggan kosong/tidak valid.';
        }
      } else if (row.customer_id) {
        const customer = await queryOne('SELECT whatsapp FROM customers WHERE id=?', [row.customer_id]);
        if (!customer) cancelReason = 'Dibatalkan: pelanggan sudah dihapus.';
        else {
          const latest = normalizeWaPhone(String(customer.whatsapp || ''));
          if (latest) target = latest;
        }
      }
      if (cancelReason) {
        cancelled++;
        await queryExec("UPDATE wa_queue SET status='cancelled',respon=? WHERE id=? AND status='sending'",[cancelReason,row.id]);
        continue;
      }
      const result = await sendWa(Number(row.customer_id || 0),tipe,target,String(row.pesan || ''));
      const tries = Number(row.attempts || 0) + 1;
      if (result.ok) {
        sent++;
        await queryExec("UPDATE wa_queue SET status='sent',attempts=?,respon=?,sent_at=? WHERE id=? AND status='sending'",[tries,result.message,nowJakarta(),row.id]);
      } else if (tries < 3) {
        await queryExec("UPDATE wa_queue SET status='pending',attempts=?,respon=?,scheduled_at=? WHERE id=? AND status='sending'",[tries,result.message,jakartaPlusMinutes(15),row.id]);
      } else {
        failed++;
        await queryExec("UPDATE wa_queue SET status='failed',attempts=?,respon=? WHERE id=? AND status='sending'",[tries,result.message,row.id]);
      }
      const clampDetik = (v: number, fallback: number) => Number.isFinite(v) ? Math.max(0, Math.min(3600, v)) : fallback;
      const delay = clampDetik(Number(await getSetting('wa_delay_detik','15')), 15)
        + Math.floor(Math.random() * clampDetik(Number(await getSetting('wa_jitter_detik','10')), 10));
      if (delay > 0 && rows.indexOf(row) < rows.length-1) await new Promise(resolve => setTimeout(resolve,Math.min(delay,60)*1000));
    }
    return { success:true,message:`WA: ${sent} terkirim, ${failed} gagal permanen, ${cancelled} dibatalkan.`,sent,failed,processed,cancelled };
  } finally {
    await releaseLease('wa_queue', leaseToken);
    queueBusy=false;
  }
}
