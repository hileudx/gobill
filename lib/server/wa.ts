import { getSetting, queryAll, queryExec, queryOne, txExecResult } from './db';
import { renderReceipt } from './receipt';

export function normalizeWaPhone(raw: string) {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d.length >= 9 && d.length <= 16 ? d : '';
}
export function waDefaultTemplate(key: string) {
  if (key === 'wa_tpl_tagihan') return 'Halo {nama}, tagihan internet GoBill periode {periode} sebesar {nominal} telah terbit (No: {nomor}). Mohon dibayar sebelum {jatuh_tempo}. Terima kasih.';
  if (key === 'wa_tpl_aktivasi') return 'Pelanggan yang terhormat,\nLayanan anda telah di Aktivasi\nNama : *{nama}*\nID : {ppp}\nSelamat menikmati layanan internet kami\nTerimakasih.\n_Pesan Otomatis Sistem_';
  if (key === 'wa_tpl_reminder') return '⚠️ *PENTING — HARI TERAKHIR* ⚠️\nHalo {nama}, pembayaran internet GoBill periode {periode} sebesar *{nominal}* (No: {nomor}) berbatas *{jatuh_tempo}*.\n\nAgar layanan internet Anda tidak terkena ISOLIR, mohon selesaikan pembayaran *HARI INI*.\n\nJika sudah dibayar, abaikan pesan ini. Terima kasih.\n_Pesan Otomatis Sistem_';
  return 'Terima kasih {nama}, pembayaran {nominal} untuk periode {periode} (No: {nomor}) telah kami terima pada {tanggal_lunas}. Petugas: {admin}.';
}
export async function renderWa(template: string, data: Record<string, any>) {
  const salamRaw = await getSetting('wa_salam_list', 'Halo\nHai\nAssalamualaikum');
  const salams = salamRaw.split(/[\n,]/).map(v => v.trim()).filter(Boolean);
  const values = { salam: salams[Math.floor(Math.random() * Math.max(1, salams.length))] || 'Halo', ...data };
  return template.replace(/\{([a-z_]+)\}/gi, (_, key) => String(values[key] ?? ''));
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
  try { await queryExec('INSERT INTO wa_logs (customer_id,tipe,target,pesan,status,respon) VALUES (?,?,?,?,?,?)', [customerId || null,type,target,message,status,response]); } catch (e) { console.error('[wa] log failure',e); }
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

export async function queueReminder(days: number, period: string) {
  // Tanggal target Asia/Jakarta — HARUS sama dengan pratinjau
  // /api/reminder/data, bukan localtime server (bisa UTC), supaya yang
  // diantrekan persis yang terlihat operator. Rentang string tanggal
  // berlaku untuk SQLite maupun Postgres.
  const todayJakarta = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const target = new Date(todayJakarta + 'T00:00:00Z');
  target.setUTCDate(target.getUTCDate() + days);
  const targetStr = target.toISOString().slice(0, 10);
  const next = new Date(target); next.setUTCDate(next.getUTCDate() + 1);
  const rows = await queryAll("SELECT i.id,i.nomor_tagihan,i.total_tagihan,i.batas_bayar,i.periode_bulan,c.id AS cid,c.nama_pelanggan AS cname,c.whatsapp FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.status NOT IN ('paid','lunas') AND i.batas_bayar >= ? AND i.batas_bayar < ? ORDER BY c.nama_pelanggan", [targetStr, next.toISOString().slice(0, 10)]);
  let queued=0, dup=0, noWa=0;
  for (const row of rows) {
    if (period && String(row.periode_bulan) !== period) continue;
    const phone = normalizeWaPhone(String(row.whatsapp || ''));
    if (!phone) { noWa++; continue; }
    const existing = await queryOne("SELECT id FROM wa_queue WHERE status='pending' AND customer_id=? AND pesan LIKE ? LIMIT 1", [row.cid,`%${row.nomor_tagihan}%`]);
    if (existing) { dup++; continue; }
    let tpl = await getSetting('wa_tpl_reminder','');
    if (!tpl) tpl = waDefaultTemplate('wa_tpl_reminder');
    const amount = 'Rp ' + new Intl.NumberFormat('id-ID').format(Number(row.total_tagihan || 0));
    const message = await renderWa(tpl,{nama:row.cname,periode:row.periode_bulan,nominal:amount,nomor:row.nomor_tagihan,jatuh_tempo:row.batas_bayar});
    await queryExec("INSERT INTO wa_queue (customer_id,tipe,target,pesan,status) VALUES (?,?,?,?, 'pending')", [row.cid,'reminder',phone,message]);
    queued++;
  }
  const label = days === 0 ? 'hari ini' : days === 1 ? 'besok' : `H-${days}`;
  let message = `Reminder ${label}: ${queued} antrean baru, ${dup} duplikat, ${noWa} tanpa WA.`;
  if ((await getSetting('wa_enabled','0')) !== '1') message += ' Catatan: gateway WhatsApp NONAKTIF, pesan baru terkirim setelah WA diaktifkan kembali.';
  return { message, queued, skipDup:dup, skipNoWa:noWa };
}

export async function sendInvoiceWhatsApp(invoice:any,admin:string,forcePaid=false) {
  const phone=normalizeWaPhone(String(invoice.whatsapp || ''));
  if(!phone)return {ok:false,message:'Nomor WA pelanggan kosong/tidak valid.'};
  const paid=forcePaid || ['paid','lunas'].includes(String(invoice.status));
  const kind=paid?'kwitansi':'tagihan';
  const templateKey=paid?'wa_tpl_kwitansi':'wa_tpl_tagihan';
  const amount='Rp '+new Intl.NumberFormat('id-ID').format(Number(invoice.total_tagihan || 0));
  const paidDate=String(invoice.tanggal_lunas || new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Jakarta'}));
  const vars={nama:invoice.nama_pelanggan,periode:invoice.periode_bulan,nominal:amount,nomor:invoice.nomor_tagihan,jatuh_tempo:invoice.batas_bayar,tanggal_lunas:paidDate,admin};
  if(paid && (await getSetting('wa_kwitansi_image','1'))==='1') {
    try {
      const receipt=await renderReceipt({number:String(invoice.nomor_tagihan || 'x'),paidDate,customer:String(invoice.nama_pelanggan || ''),period:String(invoice.periode_bulan || ''),amount:Number(invoice.total_tagihan || 0),admin});
      let captionTpl=await getSetting('wa_tpl_kwitansi',''); if(!captionTpl)captionTpl=waDefaultTemplate('wa_tpl_kwitansi');
      const caption=await renderWa(captionTpl,vars);
      const result=await sendWaImage(Number(invoice.customer_id || 0),kind,phone,caption,receipt.fullPath);
      if(result.ok)return {ok:true,message:`WA ${kind} gambar terkirim.`};
    } catch(e) {console.error('[wa receipt]',e);}
  }
  let template=await getSetting(templateKey,''); if(!template)template=waDefaultTemplate(templateKey);
  const message=await renderWa(template,vars);
  return sendWa(Number(invoice.customer_id || 0),kind,phone,message);
}

/**
 * Antrekan WA tagihan (belum lunas) ke wa_queue — jalur yang sama dengan
 * tagihan massal/reminder. Gateway nonaktif tidak membatalkan antrean;
 * pesan terkirim oleh proses antrean setelah WA diaktifkan.
 * Mengembalikan status agar pemanggil bisa melaporkan antre/lewat/gagal.
 */
export async function queueInvoiceWhatsApp(invoice:any): Promise<{status:'antre'|'lewat'|'gagal', alasan?:string, phone?:string}> {
  const phone=normalizeWaPhone(String(invoice.whatsapp || ''));
  if(!phone) return {status:'lewat',alasan:'nomor WA kosong/tidak valid'};
  const dup=await queryOne("SELECT id FROM wa_queue WHERE status='pending' AND customer_id=? AND pesan LIKE ? LIMIT 1",[invoice.customer_id,`%${invoice.nomor_tagihan}%`]);
  if(dup) return {status:'lewat',alasan:'sudah ada di antrean WA',phone};
  let template=await getSetting('wa_tpl_tagihan',''); if(!template) template=waDefaultTemplate('wa_tpl_tagihan');
  const amount='Rp '+new Intl.NumberFormat('id-ID').format(Number(invoice.total_tagihan || 0));
  const message=await renderWa(template,{nama:invoice.nama_pelanggan,periode:invoice.periode_bulan,nominal:amount,nomor:invoice.nomor_tagihan,jatuh_tempo:invoice.batas_bayar});
  try{
    await queryExec("INSERT INTO wa_queue (customer_id,tipe,target,pesan,status) VALUES (?,?,?,?, 'pending')",[invoice.customer_id,'tagihan',phone,message]);
    return {status:'antre',phone};
  }catch(e:any){ return {status:'gagal',alasan:e?.message||'gagal menulis antrean',phone}; }
}

let queueBusy = false;
export async function processWaQueue(force = false) {
  if (queueBusy) return { success:false,message:'Proses antrean WA sedang berjalan.',skipped:true,sent:0,failed:0,processed:0 };
  queueBusy = true;
  try {
    if ((await getSetting('wa_enabled','0')) !== '1') return { success:false,message:'WA gateway nonaktif.',skipped:true,sent:0,failed:0,processed:0 };
    const start = await getSetting('wa_jam_mulai','07:00'), end = await getSetting('wa_jam_selesai','21:00');
    const now = new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'});
    if (!force && !(now >= start && now < end)) return { success:false,message:`Di luar jam kirim (${start}-${end}).`,skipped:true,sent:0,failed:0,processed:0 };
    let max = Number(await getSetting('wa_max_per_run','20')); if (!max || max < 1) max=20;
    const rows = await queryAll("SELECT * FROM wa_queue WHERE ((status='pending' AND (scheduled_at IS NULL OR scheduled_at<=datetime('now','localtime'))) OR (status='sending' AND scheduled_at IS NOT NULL AND scheduled_at<=datetime('now','localtime'))) ORDER BY id ASC LIMIT ?",[max]);
    let sent=0, failed=0, processed=0;
    for (const row of rows) {
      const claimed = await txExecResult([["UPDATE wa_queue SET status='sending',scheduled_at=datetime('now','localtime','+10 minutes') WHERE id=? AND ((status='pending' AND (scheduled_at IS NULL OR scheduled_at<=datetime('now','localtime'))) OR (status='sending' AND scheduled_at<=datetime('now','localtime'))) ",row.id]]);
      if (!claimed[0]) continue;
      processed++;
      const result = await sendWa(Number(row.customer_id || 0),String(row.tipe || ''),String(row.target || ''),String(row.pesan || ''));
      const tries = Number(row.attempts || 0) + 1;
      if (result.ok) {
        sent++;
        await queryExec("UPDATE wa_queue SET status='sent',attempts=?,respon=?,sent_at=datetime('now','localtime') WHERE id=? AND status='sending'",[tries,result.message,row.id]);
      } else if (tries < 3) {
        await queryExec("UPDATE wa_queue SET status='pending',attempts=?,respon=?,scheduled_at=datetime('now','localtime','+15 minutes') WHERE id=? AND status='sending'",[tries,result.message,row.id]);
      } else {
        failed++;
        await queryExec("UPDATE wa_queue SET status='failed',attempts=?,respon=? WHERE id=? AND status='sending'",[tries,result.message,row.id]);
      }
      const delay = Number(await getSetting('wa_delay_detik','15')) + Math.floor(Math.random() * Math.max(0,Number(await getSetting('wa_jitter_detik','10'))));
      if (delay > 0 && rows.indexOf(row) < rows.length-1) await new Promise(resolve => setTimeout(resolve,Math.min(delay,60)*1000));
    }
    return { success:true,message:`WA: ${sent} terkirim, ${failed} gagal permanen.`,sent,failed,processed };
  } finally { queueBusy=false; }
}
