import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, requireAuthenticatedUser } from '@/lib/api-helpers';
import { detectPaymentColumns } from '@/lib/calculations';
import {
  canAccessTable,
  canCreateRecords,
  createRecord,
  getMasterTableById,
  listColumnsForTable,
  listRecordsForTable,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';

const createRecordSchema = z.object({
  title: z.string().trim().min(1, 'Nilai kolom utama wajib diisi').max(250),
  row_highlight: z.enum(['', 'orange', 'blue']).optional().default(''),
  is_closed: z.boolean().optional().default(false),
  closed_date: z.string().nullable().optional(),
  closed_note: z.string().max(500).optional().default(''),
  values: z
    .record(
      z.string(),
      z.object({
        value_text: z.string().nullable().optional(),
        is_closed: z.boolean().optional(),
      })
    )
    .optional()
    .default({}),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  if (!(await canAccessTable(auth.user, id))) {
    return jsonError('Anda tidak memiliki akses ke Master Table ini.', 403);
  }

  const table = await getMasterTableById(id);
  if (!table) return jsonError('Master Table tidak ditemukan.', 404);

  const columns = await listColumnsForTable(id);
  const records = await listRecordsForTable(auth.user, id);

  return NextResponse.json({ table, columns, records });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  if (!(await canCreateRecords(auth.user, id))) {
    return jsonError('Akses ditolak. Anda tidak memiliki izin menambah data pada tabel ini.', 403);
  }

  const table = await getMasterTableById(id);
  if (!table) return jsonError('Master Table tidak ditemukan.', 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = createRecordSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Data tidak valid.', 400);
  }

  try {
    const record = await createRecord({
      master_table_id: id,
      ...parsed.data,
    });

    const columns = await listColumnsForTable(id);
    const refs = detectPaymentColumns(columns);
    const statusText = refs.statusCol ? record.values[refs.statusCol.id]?.value_text : null;
    const bankText = refs.bankCol ? record.values[refs.bankCol.id]?.value_text : null;
    const extra = statusText
      ? ` (${statusText}${bankText ? ` · ${bankText}` : ''})`
      : '';

    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      master_table_name: table.name,
      action: 'Tambah Data',
      target: record.title,
      detail: `Tambah data "${record.title}"${extra}`,
      ip: getClientIp(req.headers),
    });

    return NextResponse.json({ record }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menambah data.';
    return jsonError(msg, 400);
  }
}
