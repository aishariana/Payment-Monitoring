import { NextRequest, NextResponse } from 'next/server';
import { getAppConfig, requireSuperAdminUser } from '@/lib/api-helpers';
import { purgeOldAuditLogs, queryAuditLogs } from '@/lib/db';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  const config = getAppConfig();
  await purgeOldAuditLogs(config.auditRetentionDays);

  const { searchParams } = new URL(req.url);
  const result = await queryAuditLogs({
    master_table_name: searchParams.get('master_table_name') ?? undefined,
    action: searchParams.get('action') ?? undefined,
    username: searchParams.get('username') ?? undefined,
    date_from: searchParams.get('date_from') ?? undefined,
    date_to: searchParams.get('date_to') ?? undefined,
    page: Number(searchParams.get('page') || '1'),
    page_size: Number(searchParams.get('page_size') || '25'),
  });

  return NextResponse.json({
    items: result.items,
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    filterOptions: {
      masterTables: result.masterTables,
      actions: result.actions,
    },
    retentionDays: config.auditRetentionDays,
  });
}
