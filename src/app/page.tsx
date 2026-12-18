import { redirect } from 'next/navigation';
import { DashboardApp } from '@/components/DashboardApp';
import { getAppConfig } from '@/lib/api-helpers';
import { getCurrentUser } from '@/lib/auth';
import { countProfiles, listMasterTablesForUser } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  if ((await countProfiles()) === 0) {
    redirect('/setup');
  }

  const user = await getCurrentUser();
  if (!user) {
    redirect('/login');
  }

  const tables = await listMasterTablesForUser(user);
  const defaultTable = tables.find((t) => t.is_default) ?? tables[0] ?? null;
  const config = getAppConfig();

  return (
    <DashboardApp
      initialUser={user}
      initialTables={tables}
      initialDefaultTableId={defaultTable?.id ?? null}
      deadlineSoonDays={config.deadlineSoonDays}
    />
  );
}
