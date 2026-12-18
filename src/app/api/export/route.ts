import { NextRequest, NextResponse } from 'next/server';
import { jsonError, requireAuthenticatedUser } from '@/lib/api-helpers';
import {
  canAccessTable,
  getMasterTableById,
  listColumnsForTable,
  listMasterTablesForUser,
  listRecordsForTable,
  writeAuditLog,
} from '@/lib/db';
import { generateCsvWithBom, generateExcelWorkbook } from '@/lib/excel';
import { getClientIp, normalizeSlug } from '@/lib/security';

export async function GET(req: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;

  const { searchParams } = new URL(req.url);
  const format = searchParams.get('format') === 'csv' ? 'csv' : 'xlsx';
  const scope = searchParams.get('scope') === 'all' ? 'all' : 'active';
  const tableId = searchParams.get('tableId');

  const accessibleTables = await listMasterTablesForUser(auth.user);
  if (accessibleTables.length === 0) {
    return jsonError('Tidak ada Master Table yang dapat diakses untuk diekspor.', 404);
  }

  let targetTables = accessibleTables;
  if (format === 'csv' || scope === 'active') {
    if (tableId) {
      if (!(await canAccessTable(auth.user, tableId))) {
        return jsonError('Anda tidak memiliki akses ke Master Table ini.', 403);
      }
      const found = await getMasterTableById(tableId);
      if (!found) return jsonError('Master Table tidak ditemukan.', 404);
      targetTables = [found];
    } else {
      const def = accessibleTables.find((t) => t.is_default) ?? accessibleTables[0];
      targetTables = [def];
    }
  }

  const bundles = await Promise.all(
    targetTables.map(async (table) => ({
      table,
      columns: await listColumnsForTable(table.id),
      records: await listRecordsForTable(auth.user, table.id),
    }))
  );

  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === 'csv') {
    const bundle = bundles[0];
    const csv = generateCsvWithBom(bundle);
    const filename = `${normalizeSlug(bundle.table.name)}_${dateStamp}.csv`;

    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      master_table_name: bundle.table.name,
      action: 'Export',
      target: filename,
      detail: `Export CSV (${bundle.records.length} baris)`,
      ip: getClientIp(req.headers),
    });

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  }

  const buffer = await generateExcelWorkbook(bundles);
  const filename =
    scope === 'all'
      ? `payment_monitoring_semua_tabel_${dateStamp}.xlsx`
      : `${normalizeSlug(bundles[0].table.name)}_${dateStamp}.xlsx`;

  const totalRows = bundles.reduce((acc, b) => acc + b.records.length, 0);

  await writeAuditLog({
    username: auth.user.username,
    role: auth.user.role,
    master_table_name: scope === 'all' ? 'Semua Master Table' : bundles[0].table.name,
    action: 'Export',
    target: filename,
    detail: `Export Excel .xlsx (${bundles.length} sheet, ${totalRows} baris)`,
    ip: getClientIp(req.headers),
  });

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
