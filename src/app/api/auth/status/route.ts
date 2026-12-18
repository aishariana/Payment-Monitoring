import { NextResponse } from 'next/server';
import { getAppConfig } from '@/lib/api-helpers';
import { getCurrentUser } from '@/lib/auth';
import { countProfiles } from '@/lib/db';

export async function GET() {
  const needsSetup = (await countProfiles()) === 0;
  const user = needsSetup ? null : await getCurrentUser();
  return NextResponse.json({
    needsSetup,
    user,
    config: getAppConfig(),
  });
}
