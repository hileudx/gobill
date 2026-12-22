// @ts-nocheck
export function rupiah(n: any) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
}
export function waNormalizePhone(raw: any) {
  let d = String(raw || '').replace(/\D+/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  if (d.length < 9 || d.length > 16) return '';
  return d;
}
export function nowLocal() {
  const d = new Date(); const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function todayLocal() {
  const d = new Date(); const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function monthLocal() {
  const d = new Date(); const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
