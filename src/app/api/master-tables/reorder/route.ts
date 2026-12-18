import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, requireSuperAdminUser } from '@/lib/api-helpers';
import { reorderMasterTables, writeAuditLog } from '@/lib/db';
import { getClientIp } from '@/lib/security';

const reorderSchema = z.object({
  orderedIds: z.array(z.string().min(1)).min(1),
});

export async function PUT(req: NextRequest) {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = reorderSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError('Daftar urutan Master Table tidak valid.', 400);
  }

  await reorderMasterTables(parsed.data.orderedIds);
  await writeAuditLog({
    username: auth.user.username,
    role: auth.user.role,
    action: 'Master Table',
    target: 'Urutan Master Table',
    detail: `Urutan ${parsed.data.orderedIds.length} Master Table diperbarui`,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}
