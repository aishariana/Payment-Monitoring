import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/AuthShell';
import { getCurrentUser } from '@/lib/auth';
import { countProfiles } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if ((await countProfiles()) === 0) {
    redirect('/setup');
  }
  const user = await getCurrentUser();
  if (user) {
    redirect('/');
  }
  return <AuthShell mode="login" />;
}
