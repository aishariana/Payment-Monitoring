import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, requireSuperAdminUser } from '@/lib/api-helpers';
import {
  getMasterTableById,
  reorderColumns,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';

const reorderColsSchema = z.object({
  orderedIds: z.array(z.string().min(1)).min(1),
});

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const table = await getMasterTableById(id);
  if (!table) return jsonError('Master Table tidak ditemukan.', 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = reorderColsSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError('Daftar urutan kolom tidak valid.', 400);
  }

  await reorderColumns(id, parsed.data.orderedIds);
  await writeAuditLog({
    username: auth.user.username,
    role: auth.user.role,
    master_table_name: table.name,
    action: 'Column Schema',
    target: table.name,
    detail: `Urutan ${parsed.data.orderedIds.length} kolom diperbarui`,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}
