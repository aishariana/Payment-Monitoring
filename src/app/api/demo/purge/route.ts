import { NextRequest, NextResponse } from 'next/server';
import { requireSuperAdminUser } from '@/lib/api-helpers';
import { purgeDemoData, writeAuditLog } from '@/lib/db';
import { getClientIp } from '@/lib/security';

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  const result = await purgeDemoData();
  await writeAuditLog({
    username: auth.user.username,
    role: auth.user.role,
    action: 'Master Table',
    target: 'Data Contoh',
    detail: `Bersihkan data contoh: ${result.deletedRecords} baris & ${result.deletedTables} tabel contoh dihapus`,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json(result);
}
