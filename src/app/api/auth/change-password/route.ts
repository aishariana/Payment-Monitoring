import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, requireAuthenticatedUser } from '@/lib/api-helpers';
import { buildSessionCookieOptions, createSessionToken } from '@/lib/auth';
import {
  getProfileById,
  isSupabaseConfigured,
  resetProfilePassword,
  writeAuditLog,
} from '@/lib/db';
import { getInternalProfileById } from '@/lib/db/sqlite';
import { getClientIp, verifyPassword } from '@/lib/security';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const changePwdSchema = z.object({
  current_password: z.string().min(1, 'Password saat ini wajib diisi'),
  new_password: z.string().min(8, 'Password baru minimal 8 karakter').max(128),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = changePwdSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Data tidak valid.', 400);
  }

  if (isSupabaseConfigured()) {
    const sb = await createSupabaseServerClient();
    const { error: checkErr } = await sb.auth.signInWithPassword({
      email: auth.user.email,
      password: parsed.data.current_password,
    });
    if (checkErr) {
      return jsonError('Password saat ini tidak sesuai.', 400);
    }

    await resetProfilePassword(auth.user.id, parsed.data.new_password);
    // Re-sign in the current browser session with the new password
    await sb.auth.signInWithPassword({
      email: auth.user.email,
      password: parsed.data.new_password,
    });

    await writeAuditLog({
      username: auth.user.username,
      role: auth.user.role,
      action: 'User Access',
      target: auth.user.username,
      detail: 'Pengguna mengganti password sendiri (sesi lain diputus)',
      ip: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true });
  }

  const internal = getInternalProfileById(auth.user.id);
  if (!internal || !verifyPassword(parsed.data.current_password, internal.password_hash)) {
    return jsonError('Password saat ini tidak sesuai.', 400);
  }

  await resetProfilePassword(auth.user.id, parsed.data.new_password);
  const updated = await getProfileById(auth.user.id);
  const freshToken = createSessionToken(auth.user.id, updated?.session_version ?? 1);

  await writeAuditLog({
    username: auth.user.username,
    role: auth.user.role,
    action: 'User Access',
    target: auth.user.username,
    detail: 'Pengguna mengganti password sendiri (sesi lain diputus)',
    ip: getClientIp(req.headers),
  });

  const res = NextResponse.json({ ok: true });
  res.cookies.set(buildSessionCookieOptions(freshToken));
  return res;
}
