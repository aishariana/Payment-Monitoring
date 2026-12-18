import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import {
  getInternalProfileById,
  getUserAccessGrants,
  mapProfile,
} from './db/sqlite';
import * as supabaseDb from './db/supabase';
import { createSupabaseServerClient, isSupabaseConfigured } from './supabase/server';
import type { UserProfile } from './types';

export const SESSION_COOKIE_NAME = 'pm_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface SessionPayload {
  uid: string;
  sv: number;
  exp: number;
}

function getSessionSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'local-dev-payment-monitoring-secret-key-change-in-prod'
  );
}

export function createSessionToken(userId: string, sessionVersion: number): string {
  const payload: SessionPayload = {
    uid: userId,
    sv: sessionVersion,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || typeof parsed.sv !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function resolveSessionUserFromToken(token: string | undefined | null): UserProfile | null {
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const profile = getInternalProfileById(payload.uid);
  if (!profile) return null;
  if (profile.active !== 1) return null;
  if (profile.session_version !== payload.sv) return null;

  const grants = getUserAccessGrants(profile.id);
  return mapProfile(profile, grants);
}

export async function getCurrentUser(): Promise<UserProfile | null> {
  if (isSupabaseConfigured()) {
    try {
      const sb = await createSupabaseServerClient();
      const { data: authData, error } = await sb.auth.getUser();
      if (error || !authData.user) return null;
      const profile = await supabaseDb.getProfileById(authData.user.id);
      if (!profile || !profile.active) return null;
      return profile;
    } catch {
      return null;
    }
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return resolveSessionUserFromToken(token);
}

export function buildSessionCookieOptions(token: string) {
  return {
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

export function buildClearSessionCookieOptions() {
  return {
    name: SESSION_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  };
}
