import { NextResponse } from 'next/server';
import { getCurrentUser } from './auth';
import type { UserProfile } from './types';

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function requireAuthenticatedUser(): Promise<
  { user: UserProfile; response?: undefined } | { user?: undefined; response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return { response: jsonError('Sesi tidak valid atau telah berakhir. Silakan login kembali.', 401) };
  }
  return { user };
}

export async function requireSuperAdminUser(): Promise<
  { user: UserProfile; response?: undefined } | { user?: undefined; response: NextResponse }
> {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth;
  if (auth.user.role !== 'super_admin') {
    return { response: jsonError('Akses ditolak. Fitur ini khusus Super Admin.', 403) };
  }
  return auth;
}

export function getAppConfig() {
  return {
    deadlineSoonDays: Math.max(1, Number(process.env.APP_DEADLINE_SOON_DAYS || '30')),
    reminderSoonDays: Math.max(1, Number(process.env.APP_REMINDER_SOON_DAYS || '14')),
    auditRetentionDays: Math.max(1, Number(process.env.APP_AUDIT_RETENTION_DAYS || '180')),
  };
}
