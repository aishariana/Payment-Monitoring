import { NextRequest, NextResponse } from 'next/server';
import { getAppConfig, jsonError } from '@/lib/api-helpers';
import { getCurrentUser } from '@/lib/auth';
import { purgeOldAuditLogs } from '@/lib/db';

async function handleMaintenance(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization');

  let authorized = false;
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    authorized = true;
  } else {
    const user = await getCurrentUser();
    if (user?.role === 'super_admin') {
      authorized = true;
    }
  }

  if (!authorized) {
    return jsonError('Unauthorized cron request.', 401);
  }

  const config = getAppConfig();
  const purged = await purgeOldAuditLogs(config.auditRetentionDays);

  return NextResponse.json({
    ok: true,
    purgedAuditLogs: purged,
    retentionDays: config.auditRetentionDays,
  });
}

export async function GET(req: NextRequest) {
  return handleMaintenance(req);
}

export async function POST(req: NextRequest) {
  return handleMaintenance(req);
}
