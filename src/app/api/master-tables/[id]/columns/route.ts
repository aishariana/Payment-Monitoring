import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  jsonError,
  requireAuthenticatedUser,
  requireSuperAdminUser,
} from '@/lib/api-helpers';
import {
  canAccessTable,
  createColumn,
  getMasterTableById,
  listColumnsForTable,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';
import { COLUMN_TYPES } from '@/lib/types';

const createColSchema = z.object({
  label: z.string().trim().min(1, 'Label kolom wajib diisi').max(120),
  col_key: z.string().trim().max(80).optional(),
  col_type: z.enum(COLUMN_TYPES),
  is_visible: z.boolean().optional().default(true),
  show_in_gantt: z.boolean().optional().default(false),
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
  return NextResponse.json({ table, columns });
}

export async function POST(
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

  const parsed = createColSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Data kolom tidak valid.', 400);
  }

  try {
    const column = await createColumn({
      master_table_id: id,
      ...parsed.data,
    });
    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      master_table_name: table.name,
      action: 'Column Schema',
      target: column.label,
      detail: `Tambah kolom "${column.label}" (tipe: ${column.col_type}, gantt: ${column.show_in_gantt ? 'ya' : 'tidak'})`,
      ip: getClientIp(req.headers),
    });
    return NextResponse.json({ column }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menambah kolom.';
    return jsonError(msg, 400);
  }
}
