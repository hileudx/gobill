import { NextRequest } from 'next/server';
import { queryOne } from '@/lib/server/db';
import { json, requireCap, sanitizeOperatorMessage, serverError } from '@/lib/server/auth';
import { routerOS, rosTrap } from '@/lib/server/routeros';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'pppoe.view');
  if (u instanceof Response) return u;
  const id = Number(new URL(req.url).searchParams.get('router_id') || 0);
  const row = await queryOne('SELECT * FROM routers WHERE id=?', [id]);
  if (!row) return json({ success: false, message: 'Router tidak ditemukan.' });
  const client = routerOS(row, 5000);
  if (!await client.connect()) return json({ success: false, message: 'Gagal konek ke MikroTik.' });
  try {
    const rows = await client.comm('/ppp/secret/print');
    const error = rosTrap(rows);
    if (error) return json({ success: false, message: `Gagal ambil /ppp/secret: ${sanitizeOperatorMessage(error)}` });
    const secrets = rows.filter(r => r.name).map(r => ({
      name: String(r.name), service: String(r.service || ''), profile: String(r.profile || ''), remoteAddress: String(r['remote-address'] || ''),
    })).sort((a, b) => a.name.localeCompare(b.name));
    return json({ success: true, secrets });
  } catch (e: any) {
    const msg = String(e?.message || '');
    if (/^(Timeout|Koneksi MikroTik|MikroTik tidak terhubung|Respons MikroTik)/.test(msg))
      return json({ success: false, message: `Gagal ambil /ppp/secret: ${sanitizeOperatorMessage(msg)}` });
    return serverError('[ppp_secrets]', e, 'Gagal ambil /ppp/secret.');
  } finally { client.disconnect(); }
}
