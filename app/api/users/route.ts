import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireCap, validRoles, parsePermissions, permissionDefs } from '@/lib/server/auth';

function canManageRole(actor: any, targetRole: string) {
  if (actor?.role === 'super_admin') return true;
  return targetRole !== 'super_admin';
}
async function superAdminCount() {
  const r = await queryOne("SELECT COUNT(*) as c FROM users WHERE role='super_admin'");
  return Number(r?.c || 0);
}
function normalizePermsInput(body: any, role: string) {
  // Accept permissions as array of keys, or string, or missing -> default
  const v = body?.permissions;
  if (v === undefined || v === null || v === '') return JSON.stringify(Object.keys(parsePermissions(role, '')));
  if (Array.isArray(v)) {
    const allowed = new Set(permissionDefs().map(p => p.key));
    const filtered = v.filter((k: any) => typeof k === 'string' && allowed.has(k));
    return JSON.stringify(filtered);
  }
  if (typeof v === 'string') return v;
  return JSON.stringify([]);
}

export async function POST(req: NextRequest) {
  const me = await requireCap(req, 'users.manage');
  if (me instanceof Response) return me;
  const b = await req.json().catch(() => ({} as any));
  const id = Number(b.id || 0);
  const username = String(b.username || '').trim();
  const name = String(b.name || '').trim();
  let role = String(b.role || '').trim();
  const password = String(b.password || '');
  const permsJSON = normalizePermsInput(b, role || 'admin');

  try {
    if (id) {
      const old = await queryOne('SELECT username, role FROM users WHERE id=?', [id]);
      if (!old) return fail('User tidak ditemukan.', 404);
      const oldRole = String(old.role || '');
      if (!name || !username) return fail('Nama dan username wajib diisi.', 400);
      if (username.length < 3) return fail('Username minimal 3 karakter.', 400);
      if (!role) role = oldRole;
      if (!validRoles().has(role)) return fail('Role tidak valid.', 400);
      if (!canManageRole(me, oldRole) || !canManageRole(me, role)) return fail('Hanya Super Admin yang dapat mengelola akun Super Admin.', 403);
      if (oldRole === 'super_admin' && role !== 'super_admin') {
        if (await superAdminCount() <= 1) return fail('Super Admin terakhir tidak dapat diturunkan.', 400);
      }
      if (password && password.length < 6) return fail('Password minimal 6 karakter.', 400);
      if (password) {
        const actorRow = await queryOne('SELECT password FROM users WHERE id=?', [(me as any).id]);
        if (!actorRow) return fail('Gagal memverifikasi password Anda.', 500);
        const okPw = await bcrypt.compare(String(b.current_password || ''), String(actorRow.password || ''));
        if (!okPw) return fail('Password Anda saat ini tidak sesuai.', 400);
      }
      const exist = await queryOne('SELECT id FROM users WHERE username=? AND id<>?', [username, id]);
      if (exist) return fail('Username sudah digunakan.', 400);
      if (password) {
        const hash = await bcrypt.hash(password, 10);
        await queryExec("UPDATE users SET username=?,name=?,role=?,password=?,permissions=?,session_version=COALESCE(session_version,0)+1 WHERE id=?", [username, name, role, hash, permsJSON, id]);
      } else {
        await queryExec("UPDATE users SET username=?,name=?,role=?,permissions=? WHERE id=?", [username, name, role, permsJSON, id]);
      }
      return ok(`User ${username} berhasil diubah.`);
    }

    if (!name || !username || !password) return fail('Nama, username, dan password wajib diisi.', 400);
    if (username.length < 3) return fail('Username minimal 3 karakter.', 400);
    if (password.length < 6) return fail('Password minimal 6 karakter.', 400);
    if (!role || !validRoles().has(role)) return fail('Role tidak valid.', 400);
    if (!canManageRole(me, role)) return fail('Hanya Super Admin yang dapat membuat akun Super Admin.', 403);
    const exist = await queryOne('SELECT id FROM users WHERE username=?', [username]);
    if (exist) return fail('Username sudah digunakan.', 400);
    const hash = await bcrypt.hash(password, 10);
    await queryExec('INSERT INTO users (username,password,name,role,permissions) VALUES (?,?,?,?,?)', [username, hash, name, role, permsJSON]);
    return ok(`User ${username} berhasil ditambahkan.`);
  } catch (e) {
    console.error('users POST', e);
    return fail('Gagal menyimpan user.', 500);
  }
}
