import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError } from '@/lib/api-helpers';
import { buildSessionCookieOptions, createSessionToken } from '@/lib/auth';
import {
  countProfiles,
  createUserProfile,
  getProfileById,
  isSupabaseConfigured,
  recordLastLogin,
  writeAuditLog,
} from '@/lib/db';
import { getClientIp } from '@/lib/security';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const setupSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username minimal 3 karakter')
    .max(40, 'Username maksimal 40 karakter')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung'),
  email: z.string().trim().email('Format email tidak valid'),
  full_name: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(100),
  password: z.string().min(8, 'Password minimal 8 karakter').max(128),
});

export async function POST(req: NextRequest) {
  if ((await countProfiles()) > 0) {
    return jsonError('First-Time Setup telah selesai dan dinonaktifkan secara permanen.', 403);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = setupSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Data tidak valid.', 400);
  }

  try {
    const profile = await createUserProfile({
      username: parsed.data.username,
      email: parsed.data.email,
      full_name: parsed.data.full_name,
      password: parsed.data.password,
      role: 'super_admin',
      access_scope: 'all',
    });

    await recordLastLogin(profile.id);

    await writeAuditLog({
      username: profile.username,
      role: profile.role,
      action: 'User Access',
      target: profile.username,
      detail: 'First-Time Setup: Akun Super Admin pertama dibuat',
      ip: getClientIp(req.headers),
    });

    if (isSupabaseConfigured()) {
      const sb = await createSupabaseServerClient();
      await sb.auth.signInWithPassword({
        email: profile.email,
        password: parsed.data.password,
      });
      return NextResponse.json({ user: profile }, { status: 201 });
    }

    const internal = await getProfileById(profile.id);
    const token = createSessionToken(profile.id, internal?.session_version ?? 1);
    const res = NextResponse.json({ user: profile }, { status: 201 });
    res.cookies.set(buildSessionCookieOptions(token));
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membuat akun Super Admin.';
    return jsonError(msg, 400);
  }
}
