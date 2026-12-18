import { NextRequest, NextResponse } from 'next/server';
import { getAppConfig, jsonError, requireAuthenticatedUser } from '@/lib/api-helpers';
import {
  canAccessTable,
  getMasterTableById,
  listColumnsForTable,
  listMasterTablesForUser,
  listRecordsForTable,
} from '@/lib/db';

export async function GET(req: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;

  const { searchParams } = new URL(req.url);
  const scope = searchParams.get('scope') === 'all' ? 'all' : 'active';
  const tableId = searchParams.get('tableId');

  const accessibleTables = await listMasterTablesForUser(auth.user);
  let targetTables = accessibleTables;

  if (scope === 'active') {
    if (tableId) {
      if (!(await canAccessTable(auth.user, tableId))) {
        return jsonError('Anda tidak memiliki akses ke Master Table ini.', 403);
      }
      const t = await getMasterTableById(tableId);
      targetTables = t ? [t] : [];
    } else {
      const def = accessibleTables.find((t) => t.is_default) ?? accessibleTables[0];
      targetTables = def ? [def] : [];
    }
  }

  const bundles = await Promise.all(
    targetTables.map(async (table) => ({
      table,
      columns: await listColumnsForTable(table.id),
      records: await listRecordsForTable(auth.user, table.id),
    }))
  );

  return NextResponse.json({
    scope,
    bundles,
    config: getAppConfig(),
  });
}
