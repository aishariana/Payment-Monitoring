import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, requireSuperAdminUser } from '@/lib/api-helpers';
import {
  deleteColumn,
  getColumnById,
  getMasterTableById,
  updateColumn,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';
import { COLUMN_TYPES } from '@/lib/types';

const patchColSchema = z.object({
  label: z.string().trim().min(1, 'Label kolom wajib diisi').max(120).optional(),
  col_type: z.enum(COLUMN_TYPES).optional(),
  is_visible: z.boolean().optional(),
  show_in_gantt: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = patchColSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Data kolom tidak valid.', 400);
  }

  try {
    const prev = await getColumnById(id);
    if (!prev) return jsonError('Kolom tidak ditemukan.', 404);
    const table = await getMasterTableById(prev.master_table_id);
    const updated = await updateColumn(id, parsed.data);

    const changes: string[] = [];
    if (prev.label !== updated.label) changes.push(`label: "${prev.label}" -> "${updated.label}"`);
    if (prev.col_type !== updated.col_type) changes.push(`tipe: ${prev.col_type} -> ${updated.col_type}`);
    if (prev.is_visible !== updated.is_visible) changes.push(`tampil: ${updated.is_visible ? 'ya' : 'tidak'}`);
    if (prev.show_in_gantt !== updated.show_in_gantt) changes.push(`timeline: ${updated.show_in_gantt ? 'ya' : 'tidak'}`);

    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      master_table_name: table?.name ?? '',
      action: 'Column Schema',
      target: updated.label,
      detail: changes.length > 0 ? `Ubah kolom (${changes.join(', ')})` : `Perbarui kolom "${updated.label}"`,
      ip: getClientIp(req.headers),
    });

    return NextResponse.json({ column: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memperbarui kolom.';
    return jsonError(msg, 400);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  try {
    const existing = await getColumnById(id);
    if (!existing) return jsonError('Kolom tidak ditemukan.', 404);
    const table = await getMasterTableById(existing.master_table_id);
    await deleteColumn(id);

    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      master_table_name: table?.name ?? '',
      action: 'Column Schema',
      target: existing.label,
      detail: `Hapus kolom "${existing.label}" (${existing.col_type})`,
      ip: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menghapus kolom.';
    return jsonError(msg, 400);
  }
}
