import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, requireSuperAdminUser } from '@/lib/api-helpers';
import {
  getProfileById,
  updateProfileAccess,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';

const grantSchema = z.object({
  master_table_id: z.string().min(1),
  record_id: z.string().nullable().optional(),
});

const patchUserSchema = z.object({
  full_name: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().optional(),
  role: z.enum(['super_admin', 'editor', 'viewer']).optional(),
  access_scope: z.enum(['all', 'tables', 'custom']).optional(),
  active: z.boolean().optional(),
  grants: z.array(grantSchema).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const prev = await getProfileById(id);
  if (!prev) return jsonError('User tidak ditemukan.', 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = patchUserSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Data user tidak valid.', 400);
  }

  try {
    const updated = await updateProfileAccess(id, parsed.data);
    const changes: string[] = [];
    if (prev.role !== updated.role) changes.push(`role: ${prev.role} -> ${updated.role}`);
    if (prev.access_scope !== updated.access_scope) {
      changes.push(`scope: ${prev.access_scope} -> ${updated.access_scope}`);
    }
    if (prev.active !== updated.active) {
      changes.push(updated.active ? 'diaktifkan' : 'dinonaktifkan (sesi diputus)');
    }
    if (parsed.data.grants !== undefined) {
      changes.push(`${parsed.data.grants.length} cakupan akses`);
    }

    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      action: 'User Access',
      target: updated.username,
      detail: changes.length > 0 ? `Ubah akses "${updated.username}" (${changes.join(', ')})` : `Perbarui profil "${updated.username}"`,
      ip: getClientIp(req.headers),
    });

    return NextResponse.json({ user: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memperbarui user.';
    if (/UNIQUE|already/i.test(msg)) {
      return jsonError('Email sudah digunakan akun lain.', 409);
    }
    return jsonError(msg, 400);
  }
}
