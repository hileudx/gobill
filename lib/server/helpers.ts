// @ts-nocheck
import { getSetting } from './db';

export function rupiah(n) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
}

export function waNormalizePhone(raw) {
  let d = String(raw || '').replace(/\D+/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  if (d.length < 9 || d.length > 16) return '';
  return d;
}

export async function waRandomSalam() {
  const raw = String(await getSetting('wa_salam_list', 'Halo\nHai\nAssalamualaikum') || '');
  const list = raw.split(/[\n,]/).map(s => s.trim()).filter(Boolean);
  const arr = list.length ? list : ['Halo'];
  return arr[Math.floor(Math.random() * arr.length)];
}

export async function waRender(template, data) {
  const d = { ...data };
  if (!d.salam) d.salam = await waRandomSalam();
  let out = String(template || '');
  for (const [k, v] of Object.entries(d)) {
    out = out.replaceAll('{' + k + '}', String(v ?? ''));
  }
  return out;
}

export function waDefaultTpl(key) {
  if (key === 'wa_tpl_tagihan') {
    return 'Halo {nama}, tagihan internet GoBill periode {periode} sebesar {nominal} telah terbit (No: {nomor}). Mohon dibayar sebelum {jatuh_tempo}. Terima kasih.';
  }
  if (key === 'wa_tpl_aktivasi') {
    return "Pelanggan yang terhormat,\nLayanan anda telah di Aktivasi\nNama : *{nama}*\nID : {ppp}\nSelamat menikmati layanan internet kami\nTerimakasih.\n_Pesan Otomatis Sistem_";
  }
  if (key === 'wa_tpl_reminder') {
    return "⚠️ *PENTING — HARI TERAKHIR* ⚠️\nHalo {nama}, pembayaran internet GoBill periode {periode} sebesar *{nominal}* (No: {nomor}) berbatas *{jatuh_tempo}*.\n\nAgar layanan internet Anda tidak terkena ISOLIR, mohon selesaikan pembayaran *HARI INI*.\n\nJika sudah dibayar, abaikan pesan ini. Terima kasih.\n_Pesan Otomatis Sistem_";
  }
  return 'Terima kasih {nama}, pembayaran {nominal} untuk periode {periode} (No: {nomor}) telah kami terima pada {tanggal_lunas}. Petugas: {admin}.';
}

export function nowLocal() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function todayLocal() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}

export function monthLocal() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}`;
}

