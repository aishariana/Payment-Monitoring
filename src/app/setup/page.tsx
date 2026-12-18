import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/AuthShell';
import { countProfiles } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function SetupPage() {
  if ((await countProfiles()) > 0) {
    redirect('/login');
  }
  return <AuthShell mode="setup" />;
}
