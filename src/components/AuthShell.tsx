'use client';

import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, User } from 'lucide-react';

interface AuthShellProps {
  mode: 'login' | 'setup';
}

export function AuthShell({ mode }: AuthShellProps) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetup = mode === 'setup';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = isSetup ? '/api/auth/setup' : '/api/auth/login';
      const payload = isSetup
        ? { username, email, full_name: fullName, password }
        : { username, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Terjadi kesalahan. Silakan coba lagi.');
        setLoading(false);
        return;
      }
      window.location.assign('/');
    } catch {
      setError('Gagal terhubung ke server.');
      setLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen w-full overflow-hidden">
      {/* Full-bleed resort/hotel background */}
      <div
        className="absolute inset-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: "url('/img/login-hotel-bg.jpg')" }}
        aria-hidden="true"
      />
      {/* Gentle gradient overlay for readability & calm hospitality aesthetic */}
      <div
        className="absolute inset-0 bg-gradient-to-br from-slate-950/65 via-slate-900/45 to-sky-950/55"
        aria-hidden="true"
      />

      <main className="relative z-10 mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid w-full items-center gap-10 lg:grid-cols-12">
          {/* Desktop Left Hero (concise InJourney Hospitality intro) */}
          <section className="hidden text-white lg:col-span-6 lg:block">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-medium tracking-wide text-white/95 backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              InJourney Hospitality · Internal Platform
            </div>
            <h1 className="mt-5 text-4xl font-bold tracking-tight text-white xl:text-5xl">
              Payment Monitoring
            </h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-slate-100/90">
              Platform perencanaan &amp; pemantauan multi-tabel untuk tagihan hotel, due date invoice, status pembayaran, dan timeline kerja secara terpusat.
            </p>
            <div className="mt-8 flex items-center gap-2">
              <span className="h-1.5 w-10 rounded-full bg-[#ef4444]" />
              <span className="h-1.5 w-10 rounded-full bg-[#f59e0b]" />
              <span className="h-1.5 w-10 rounded-full bg-[#84cc16]" />
              <span className="h-1.5 w-10 rounded-full bg-[#06b6d4]" />
            </div>
          </section>

          {/* Elevated White Glass Card (Centered on mobile, Right on desktop) */}
          <section className="mx-auto w-full max-w-md lg:col-span-6 lg:mx-0 lg:ml-auto">
            <div className="overflow-hidden rounded-2xl border border-white/70 bg-white/95 shadow-2xl backdrop-blur-md">
              {/* 4-color InJourney top accent bar */}
              <div className="injourney-accent-bar" aria-hidden="true">
                <div className="bg-[#ef4444]" />
                <div className="bg-[#f59e0b]" />
                <div className="bg-[#84cc16]" />
                <div className="bg-[#06b6d4]" />
              </div>

              <div className="px-7 py-8 sm:px-9">
                {/* Centered InJourney Hospitality Logo */}
                <div className="flex flex-col items-center text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/img/logo-injourney-hospitality.png"
                    alt="InJourney Hospitality"
                    className="h-14 w-auto object-contain"
                  />
                  <h2 className="mt-4 text-xl font-semibold tracking-tight text-slate-900">
                    {isSetup ? 'Setup Akun Super Admin' : 'Masuk ke Payment Monitoring'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {isSetup
                      ? 'Buat akun Super Admin pertama untuk mengaktifkan sistem.'
                      : 'Gunakan username dan password akun Anda.'}
                  </p>
                </div>

                {error ? (
                  <div
                    role="alert"
                    className="mt-5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                  >
                    {error}
                  </div>
                ) : null}

                <form method="post" onSubmit={handleSubmit} className="mt-6 space-y-4">
                  <div>
                    <label
                      htmlFor="auth-username"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Username
                    </label>
                    <div className="relative mt-1.5">
                      <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="auth-username"
                        name="username"
                        type="text"
                        required
                        autoComplete="username"
                        spellCheck={false}
                        autoCorrect="off"
                        autoCapitalize="none"
                        enterKeyHint="next"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder={isSetup ? 'mis. admin' : 'Masukkan username'}
                        className="pm-input w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                      />
                    </div>
                  </div>

                  {isSetup ? (
                    <>
                      <div>
                        <label
                          htmlFor="auth-fullname"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Nama Lengkap
                        </label>
                        <input
                          id="auth-fullname"
                          name="full_name"
                          type="text"
                          required
                          autoComplete="name"
                          enterKeyHint="next"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Nama lengkap admin"
                          className="pm-input mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="auth-email"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Email
                        </label>
                        <input
                          id="auth-email"
                          name="email"
                          type="email"
                          required
                          autoComplete="email"
                          spellCheck={false}
                          enterKeyHint="next"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="admin@injourneyhospitality.com"
                          className="pm-input mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                        />
                      </div>
                    </>
                  ) : null}

                  <div>
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Password
                    </label>
                    <div className="relative mt-1.5">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="auth-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={isSetup ? 8 : 1}
                        autoComplete={isSetup ? 'new-password' : 'current-password'}
                        enterKeyHint="done"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isSetup ? 'Minimal 8 karakter' : 'Masukkan password'}
                        className="pm-input w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                        className="absolute right-2.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isSetup ? <ShieldCheck className="h-4 w-4" /> : null}
                    {loading
                      ? 'Memproses...'
                      : isSetup
                        ? 'Buat Super Admin & Masuk'
                        : 'Sign In'}
                  </button>
                </form>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
