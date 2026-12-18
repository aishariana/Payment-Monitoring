import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, requireSuperAdminUser } from '@/lib/api-helpers';
import {
  deleteMasterTable,
  getMasterTableById,
  updateMasterTable,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';

const patchTableSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(400).optional(),
  primary_col_label: z.string().max(100).optional(),
  is_default: z.boolean().optional(),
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

  const parsed = patchTableSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Data tidak valid.', 400);
  }

  try {
    const prev = await getMasterTableById(id);
    if (!prev) return jsonError('Master Table tidak ditemukan.', 404);
    const updated = await updateMasterTable(id, parsed.data);

    const changes: string[] = [];
    if (parsed.data.name && parsed.data.name !== prev.name) {
      changes.push(`nama: "${prev.name}" -> "${updated.name}"`);
    }
    if (
      parsed.data.primary_col_label !== undefined &&
      updated.primary_col_label !== prev.primary_col_label
    ) {
      changes.push(`kolom utama: "${prev.primary_col_label}" -> "${updated.primary_col_label}"`);
    }
    if (parsed.data.is_default && !prev.is_default) {
      changes.push('ditetapkan sebagai default');
    }

    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      master_table_name: updated.name,
      action: 'Master Table',
      target: updated.name,
      detail: changes.length > 0 ? `Ubah Master Table (${changes.join(', ')})` : 'Perbarui metadata Master Table',
      ip: getClientIp(req.headers),
    });

    return NextResponse.json({ table: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memperbarui Master Table.';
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
    const existing = await getMasterTableById(id);
    if (!existing) return jsonError('Master Table tidak ditemukan.', 404);
    await deleteMasterTable(id);

    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      master_table_name: existing.name,
      action: 'Master Table',
      target: existing.name,
      detail: `Hapus Master Table "${existing.name}"`,
      ip: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menghapus Master Table.';
    return jsonError(msg, 400);
  }
}
