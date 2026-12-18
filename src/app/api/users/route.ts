import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, requireSuperAdminUser } from '@/lib/api-helpers';
import {
  createUserProfile,
  listAllRecordsSimpleForAdmin,
  listMasterTablesForUser,
  listProfilesWithGrants,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';

const grantSchema = z.object({
  master_table_id: z.string().min(1),
  record_id: z.string().nullable().optional(),
});

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username minimal 3 karakter')
    .max(40, 'Username maksimal 40 karakter')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung'),
  email: z.string().trim().email('Format email tidak valid'),
  full_name: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(100),
  password: z.string().min(8, 'Password minimal 8 karakter').max(128),
  role: z.enum(['super_admin', 'editor', 'viewer']),
  access_scope: z.enum(['all', 'tables', 'custom']).default('all'),
  grants: z.array(grantSchema).optional().default([]),
});

export async function GET() {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  const [users, tables, records] = await Promise.all([
    listProfilesWithGrants(),
    listMasterTablesForUser(auth.user),
    listAllRecordsSimpleForAdmin(),
  ]);

  return NextResponse.json({ users, tables, records });
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Data user tidak valid.', 400);
  }

  try {
    const user = await createUserProfile(parsed.data);
    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      action: 'User Access',
      target: user.username,
      detail: `Tambah user "${user.username}" (role: ${user.role}, scope: ${user.access_scope})`,
      ip: getClientIp(req.headers),
    });
    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membuat user.';
    if (/UNIQUE|already/i.test(msg)) {
      return jsonError('Username atau email sudah terdaftar.', 409);
    }
    return jsonError(msg, 400);
  }
}
