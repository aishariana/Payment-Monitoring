import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  jsonError,
  requireAuthenticatedUser,
  requireSuperAdminUser,
} from '@/lib/api-helpers';
import { detectPaymentColumns } from '@/lib/calculations';
import {
  canEditRecord,
  deleteRecord,
  getMasterTableById,
  getRecordById,
  listColumnsForTable,
  updateRecord,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';

const patchRecordSchema = z.object({
  title: z.string().trim().min(1, 'Nilai kolom utama tidak boleh kosong').max(250).optional(),
  row_highlight: z.enum(['', 'orange', 'blue']).optional(),
  is_closed: z.boolean().optional(),
  closed_date: z.string().nullable().optional(),
  closed_note: z.string().max(500).optional(),
  values: z
    .record(
      z.string(),
      z.object({
        value_text: z.string().nullable().optional(),
        is_closed: z.boolean().optional(),
      })
    )
    .optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const existing = await getRecordById(id);
  if (!existing) return jsonError('Data tidak ditemukan.', 404);

  if (!(await canEditRecord(auth.user, existing.master_table_id, existing.id))) {
    return jsonError('Akses ditolak. Anda tidak memiliki izin mengubah data ini.', 403);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = patchRecordSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Data tidak valid.', 400);
  }

  try {
    const table = await getMasterTableById(existing.master_table_id);
    const columns = await listColumnsForTable(existing.master_table_id);
    const updated = await updateRecord(id, parsed.data);

    const notes: string[] = [];
    const refs = detectPaymentColumns(columns);
    if (refs.statusCol) {
      const prevStatus = existing.values[refs.statusCol.id]?.value_text ?? '';
      const nextStatus = updated.values[refs.statusCol.id]?.value_text ?? '';
      const nextBank = refs.bankCol ? updated.values[refs.bankCol.id]?.value_text ?? '' : '';
      const prevBank = refs.bankCol ? existing.values[refs.bankCol.id]?.value_text ?? '' : '';
      if (prevStatus !== nextStatus || prevBank !== nextBank) {
        notes.push(
          `Pembayaran: ${nextStatus || '—'}${nextBank ? ` (${nextBank})` : ''}`
        );
      }
    }

    if (existing.is_closed !== updated.is_closed) {
      notes.push(updated.is_closed ? 'Close All Project' : 'Reopen Project');
    }

    for (const col of columns) {
      const prevColClosed = Boolean(existing.values[col.id]?.is_closed);
      const nextColClosed = Boolean(updated.values[col.id]?.is_closed);
      if (prevColClosed !== nextColClosed) {
        notes.push(
          `Kolom "${col.label}": ${nextColClosed ? 'Close Project' : 'Reopen'}`
        );
      }
    }

    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      master_table_name: table?.name ?? '',
      action: 'Edit Data',
      target: updated.title,
      detail: notes.length > 0 ? notes.join(' · ') : `Perbarui data "${updated.title}"`,
      ip: getClientIp(req.headers),
    });

    return NextResponse.json({ record: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memperbarui data.';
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
  const existing = await getRecordById(id);
  if (!existing) return jsonError('Data tidak ditemukan.', 404);

  const table = await getMasterTableById(existing.master_table_id);
  await deleteRecord(id);

  await writeAuditLog({
    username: auth.user.username,
    role: auth.user.role,
    master_table_name: table?.name ?? '',
    action: 'Hapus Data',
    target: existing.title,
    detail: `Hapus data "${existing.title}"`,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}
