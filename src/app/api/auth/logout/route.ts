import { NextResponse } from 'next/server';
import { buildClearSessionCookieOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/db';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function POST() {
  if (isSupabaseConfigured()) {
    try {
      const sb = await createSupabaseServerClient();
      await sb.auth.signOut();
    } catch {
      // ignore signOut errors
    }
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(buildClearSessionCookieOptions());
  return res;
}
