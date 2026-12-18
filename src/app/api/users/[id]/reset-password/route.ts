import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, requireSuperAdminUser } from '@/lib/api-helpers';
import {
  getProfileById,
  resetProfilePassword,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';

const resetPwdSchema = z.object({
  new_password: z.string().min(8, 'Password baru minimal 8 karakter').max(128),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const target = await getProfileById(id);
  if (!target) return jsonError('User tidak ditemukan.', 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = resetPwdSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Password baru tidak valid.', 400);
  }

  await resetProfilePassword(id, parsed.data.new_password);
  await writeAuditLog({
    username: auth.user.username,
    role: auth.user.role,
    action: 'User Access',
    target: target.username,
    detail: `Reset password "${target.username}" (seluruh sesi aktif diputus)`,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}
