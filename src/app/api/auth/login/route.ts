import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError } from '@/lib/api-helpers';
import { buildSessionCookieOptions, createSessionToken } from '@/lib/auth';
import {
  checkLoginLockout,
  clearLoginAttempts,
  countProfiles,
  getProfileByUsername,
  isSupabaseConfigured,
  recordLastLogin,
  registerFailedLogin,
  writeAuditLog,
} from '@/lib/db';
import { getInternalProfileByUsername } from '@/lib/db/sqlite';
import { getClientIp, verifyPassword } from '@/lib/security';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi'),
  password: z.string().min(1, 'Password wajib diisi'),
});

export async function POST(req: NextRequest) {
  if ((await countProfiles()) === 0) {
    return jsonError('Belum ada akun admin. Silakan selesaikan First-Time Setup di /setup.', 403);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError('Payload JSON tidak valid.', 400);
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Username dan password wajib diisi.', 400);
  }

  const { username, password } = parsed.data;
  const ip = getClientIp(req.headers);

  const lockout = await checkLoginLockout(username);
  if (lockout.locked) {
    await writeAuditLog({
      username,
      role: 'unknown',
      action: 'Login Failed',
      target: username,
      detail: `Akun terkunci sementara (${lockout.remainingMinutes} menit tersisa)`,
      ip,
    });
    return jsonError(
      `Terlalu banyak percobaan login gagal. Coba lagi dalam ${lockout.remainingMinutes} menit.`,
      429
    );
  }

  if (isSupabaseConfigured()) {
    const profile = await getProfileByUsername(username);
    if (!profile) {
      const attempt = await registerFailedLogin(username);
      await writeAuditLog({
        username,
        role: 'unknown',
        action: 'Login Failed',
        target: username,
        detail: attempt.locked
          ? `Kredensial salah (gagal ${attempt.failCount}x — dikunci 15 menit)`
          : `Kredensial salah (gagal ${attempt.failCount}/5)`,
        ip,
      });
      if (attempt.locked) {
        return jsonError(
          'Terlalu banyak percobaan login gagal (5x). Akun dikunci selama 15 menit.',
          429
        );
      }
      return jsonError('Username atau password salah.', 401);
    }

    if (!profile.active) {
      await writeAuditLog({
        username: profile.username,
        role: profile.role,
        action: 'Login Failed',
        target: profile.username,
        detail: 'Percobaan login pada akun nonaktif',
        ip,
      });
      return jsonError('Akun Anda sedang dinonaktifkan. Hubungi Super Admin.', 403);
    }

    const sb = await createSupabaseServerClient();
    const { error: signInErr } = await sb.auth.signInWithPassword({
      email: profile.email,
      password,
    });

    if (signInErr) {
      const attempt = await registerFailedLogin(username);
      await writeAuditLog({
        username: profile.username,
        role: profile.role,
        action: 'Login Failed',
        target: profile.username,
        detail: attempt.locked
          ? `Kredensial salah (gagal ${attempt.failCount}x — dikunci 15 menit)`
          : `Kredensial salah (gagal ${attempt.failCount}/5)`,
        ip,
      });
      if (attempt.locked) {
        return jsonError(
          'Terlalu banyak percobaan login gagal (5x). Akun dikunci selama 15 menit.',
          429
        );
      }
      return jsonError('Username atau password salah.', 401);
    }

    await clearLoginAttempts(username);
    await recordLastLogin(profile.id);
    await writeAuditLog({
      username: profile.username,
      role: profile.role,
      action: 'Login',
      target: profile.username,
      detail: 'Login berhasil',
      ip,
    });

    return NextResponse.json({ user: profile });
  }

  // Local SQLite fallback mode
  const profileRow = getInternalProfileByUsername(username);
  const valid = profileRow ? verifyPassword(password, profileRow.password_hash) : false;

  if (!profileRow || !valid) {
    const attempt = await registerFailedLogin(username);
    await writeAuditLog({
      username,
      role: profileRow?.role ?? 'unknown',
      action: 'Login Failed',
      target: username,
      detail: attempt.locked
        ? `Kredensial salah (gagal ${attempt.failCount}x — dikunci 15 menit)`
        : `Kredensial salah (gagal ${attempt.failCount}/5)`,
      ip,
    });
    if (attempt.locked) {
      return jsonError(
        'Terlalu banyak percobaan login gagal (5x). Akun dikunci selama 15 menit.',
        429
      );
    }
    return jsonError('Username atau password salah.', 401);
  }

  if (profileRow.active !== 1) {
    await writeAuditLog({
      username: profileRow.username,
      role: profileRow.role,
      action: 'Login Failed',
      target: profileRow.username,
      detail: 'Percobaan login pada akun nonaktif',
      ip,
    });
    return jsonError('Akun Anda sedang dinonaktifkan. Hubungi Super Admin.', 403);
  }

  await clearLoginAttempts(username);
  await recordLastLogin(profileRow.id);

  const token = createSessionToken(profileRow.id, profileRow.session_version);
  const user = await getProfileByUsername(profileRow.username);

  await writeAuditLog({
    username: profileRow.username,
    role: profileRow.role,
    action: 'Login',
    target: profileRow.username,
    detail: 'Login berhasil',
    ip,
  });

  const res = NextResponse.json({ user });
  res.cookies.set(buildSessionCookieOptions(token));
  return res;
}
