import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  jsonError,
  requireAuthenticatedUser,
  requireSuperAdminUser,
} from '@/lib/api-helpers';
import {
  createMasterTable,
  listMasterTablesForUser,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';

const createTableSchema = z.object({
  name: z.string().trim().min(1, 'Nama Master Table wajib diisi').max(120),
  description: z.string().max(400).optional().default(''),
  primary_col_label: z.string().max(100).optional().default(''),
  template: z.enum(['empty', 'hotel_invoice', 'contract_vendor', 'work_plan', 'duplicate']).default('empty'),
  source_table_id: z.string().nullable().optional(),
  is_default: z.boolean().optional().default(false),
});

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;

  const tables = await listMasterTablesForUser(auth.user);
  const defaultTable = tables.find((t) => t.is_default) ?? tables[0] ?? null;
  return NextResponse.json({ tables, defaultTableId: defaultTable?.id ?? null });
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

  const parsed = createTableSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Data tidak valid.', 400);
  }

  try {
    const result = await createMasterTable(parsed.data);
    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      master_table_name: result.table.name,
      action: 'Master Table',
      target: result.table.name,
      detail: `Buat Master Table baru (template: ${parsed.data.template}, kolom utama: "${result.table.primary_col_label}", ${result.columns.length} kolom)`,
      ip: getClientIp(req.headers),
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membuat Master Table.';
    return jsonError(msg, 400);
  }
}
