'use client';

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  KeyRound,
  Pencil,
  Plus,
  Power,
  Shield,
  Users,
} from 'lucide-react';
import type { AccessScope, MasterTable, UserProfile, UserRole } from '@/lib/types';
import { ModalDialog } from './ModalDialog';

interface SimpleRecord {
  id: string;
  master_table_id: string;
  title: string;
}

interface UsersApiResponse {
  users: UserProfile[];
  tables: MasterTable[];
  records: SimpleRecord[];
}

export function UsersAccessView() {
  const userFormId = useId();
  const resetFormId = useId();

  const [data, setData] = useState<UsersApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create / Edit User Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('editor');
  const [accessScope, setAccessScope] = useState<AccessScope>('all');
  const [selectedTableIds, setSelectedTableIds] = useState<Set<string>>(new Set());
  const [selectedRecordKeys, setSelectedRecordKeys] = useState<Set<string>>(new Set()); // `${tableId}::${recordId}`

  // Reset Password Modal state
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/users');
      if (!res.ok) return;
      const json = (await res.json()) as UsersApiResponse;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const recordsByTable = useMemo(() => {
    const map = new Map<string, SimpleRecord[]>();
    for (const r of data?.records ?? []) {
      const list = map.get(r.master_table_id) ?? [];
      list.push(r);
      map.set(r.master_table_id, list);
    }
    return map;
  }, [data?.records]);

  function openCreateModal() {
    setEditingUser(null);
    setUsername('');
    setFullName('');
    setEmail('');
    setPassword('');
    setRole('editor');
    setAccessScope('all');
    setSelectedTableIds(new Set());
    setSelectedRecordKeys(new Set());
    setModalError(null);
    setModalOpen(true);
  }

  function openEditModal(u: UserProfile) {
    setEditingUser(u);
    setUsername(u.username);
    setFullName(u.full_name);
    setEmail(u.email);
    setPassword('');
    setRole(u.role);
    setAccessScope(u.access_scope);

    const tSet = new Set<string>();
    const rSet = new Set<string>();
    for (const g of u.access_grants ?? []) {
      if (g.record_id === null) {
        tSet.add(g.master_table_id);
      } else {
        rSet.add(`${g.master_table_id}::${g.record_id}`);
      }
    }
    setSelectedTableIds(tSet);
    setSelectedRecordKeys(rSet);
    setModalError(null);
    setModalOpen(true);
  }

  function buildGrantsPayload(): Array<{ master_table_id: string; record_id: string | null }> {
    if (role === 'super_admin' || accessScope === 'all') return [];
    if (accessScope === 'tables') {
      return Array.from(selectedTableIds).map((tid) => ({
        master_table_id: tid,
        record_id: null,
      }));
    }
    const grants: Array<{ master_table_id: string; record_id: string | null }> = [];
    for (const key of selectedRecordKeys) {
      const [tid, rid] = key.split('::');
      if (tid && rid) grants.push({ master_table_id: tid, record_id: rid });
    }
    return grants;
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    setModalError(null);
    setBusy(true);
    try {
      const grants = buildGrantsPayload();
      if (editingUser) {
        const res = await fetch(`/api/users/${editingUser.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            full_name: fullName,
            email,
            role,
            access_scope: role === 'super_admin' ? 'all' : accessScope,
            grants,
          }),
        });
        const d = (await res.json()) as { error?: string };
        if (!res.ok) {
          setModalError(d.error || 'Gagal memperbarui user.');
          return;
        }
      } else {
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            full_name: fullName,
            email,
            password,
            role,
            access_scope: role === 'super_admin' ? 'all' : accessScope,
            grants,
          }),
        });
        const d = (await res.json()) as { error?: string };
        if (!res.ok) {
          setModalError(d.error || 'Gagal menambah user.');
          return;
        }
      }
      setModalOpen(false);
      await loadUsers();
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(u: UserProfile) {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !u.active }),
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(d.error || 'Gagal mengubah status user.');
        return;
      }
      await loadUsers();
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setModalError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_password: newPassword }),
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) {
        setModalError(d.error || 'Gagal mereset password.');
        return;
      }
      setResetTarget(null);
      setNewPassword('');
    } finally {
      setBusy(false);
    }
  }

  function formatScopeLabel(u: UserProfile) {
    if (u.role === 'super_admin' || u.access_scope === 'all') {
      return 'Semua Master Table';
    }
    const grants = u.access_grants ?? [];
    if (u.access_scope === 'tables') {
      return `${grants.filter((g) => g.record_id === null).length} Master Table`;
    }
    return `${grants.filter((g) => g.record_id !== null).length} Item Kustom`;
  }

  function roleBadge(r: UserRole) {
    if (r === 'super_admin') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
          <Shield className="h-3 w-3" />
          Super Admin
        </span>
      );
    }
    if (r === 'editor') {
      return (
        <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
          Editor
        </span>
      );
    }
    return (
      <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
        Viewer
      </span>
    );
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Users className="h-5 w-5 text-slate-700" />
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            User &amp; Access Management
          </h1>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" />
          Tambah User
        </button>
      </header>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700"
        >
          {error}
        </div>
      ) : null}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Username</th>
                <th className="px-4 py-3">Nama Lengkap</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Cakupan Akses</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !data ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Memuat daftar user...
                  </td>
                </tr>
              ) : (
                (data?.users ?? []).map((u) => (
                  <tr key={u.id} className={!u.active ? 'bg-slate-50/80 text-slate-400' : ''}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{u.username}</td>
                    <td className="px-4 py-3">{u.full_name}</td>
                    <td className="px-4 py-3 text-slate-500">{u.email}</td>
                    <td className="px-4 py-3">{roleBadge(u.role)}</td>
                    <td className="px-4 py-3 text-slate-700">{formatScopeLabel(u)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          u.active
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {u.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit Akses
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(u);
                            setNewPassword('');
                            setModalError(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <KeyRound className="h-3 w-3" />
                          Reset Password
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleActive(u)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                            u.active
                              ? 'border-red-200 bg-white text-red-600 hover:bg-red-50'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          <Power className="h-3 w-3" />
                          {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add / Edit User Modal */}
      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingUser ? `Edit Role & Akses — ${editingUser.username}` : 'Tambah User Baru'}
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              form={userFormId}
              disabled={busy}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {busy ? 'Menyimpan...' : editingUser ? 'Simpan Perubahan' : 'Buat User'}
            </button>
          </>
        }
      >
        <form id={userFormId} onSubmit={handleSaveUser} className="space-y-4">
          {modalError ? (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
            >
              {modalError}
            </div>
          ) : null}

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor={`${userFormId}-un`} className="block text-xs font-semibold text-slate-700">
                Username
              </label>
              <input
                id={`${userFormId}-un`}
                type="text"
                required
                disabled={Boolean(editingUser)}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="none"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="pm-input mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label htmlFor={`${userFormId}-fn`} className="block text-xs font-semibold text-slate-700">
                Nama Lengkap
              </label>
              <input
                id={`${userFormId}-fn`}
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="pm-input mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor={`${userFormId}-em`} className="block text-xs font-semibold text-slate-700">
                Email
              </label>
              <input
                id={`${userFormId}-em`}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="pm-input mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            {!editingUser ? (
              <div>
                <label htmlFor={`${userFormId}-pw`} className="block text-xs font-semibold text-slate-700">
                  Password Awal (min. 8 karakter)
                </label>
                <input
                  id={`${userFormId}-pw`}
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pm-input mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            ) : null}

            <div>
              <label htmlFor={`${userFormId}-role`} className="block text-xs font-semibold text-slate-700">
                Role
              </label>
              <select
                id={`${userFormId}-role`}
                value={role}
                onChange={(e) => {
                  const nextR = e.target.value as UserRole;
                  setRole(nextR);
                  if (nextR === 'super_admin') setAccessScope('all');
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="super_admin">Super Admin (Penuh 5 Menu)</option>
                <option value="editor">Editor (Master Table, Timeline, Edit &amp; Bayar)</option>
                <option value="viewer">Viewer (Read-Only &amp; Export)</option>
              </select>
            </div>

            {role !== 'super_admin' ? (
              <div>
                <label htmlFor={`${userFormId}-scope`} className="block text-xs font-semibold text-slate-700">
                  Cakupan Akses
                </label>
                <select
                  id={`${userFormId}-scope`}
                  value={accessScope}
                  onChange={(e) => setAccessScope(e.target.value as AccessScope)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="all">Semua Master Table</option>
                  <option value="tables">Pilih Master Table</option>
                  <option value="custom">Kustom per Item</option>
                </select>
              </div>
            ) : null}
          </div>

          {/* Scope = tables */}
          {role !== 'super_admin' && accessScope === 'tables' ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-xs font-semibold text-slate-700">Pilih Master Table yang Diizinkan</p>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {(data?.tables ?? []).map((t) => (
                  <label
                    key={t.id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={selectedTableIds.has(t.id)}
                      onChange={(e) => {
                        setSelectedTableIds((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(t.id);
                          else next.delete(t.id);
                          return next;
                        });
                      }}
                      className="h-4 w-4 rounded border-slate-300 text-slate-900"
                    />
                    <span className="truncate">{t.name}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          {/* Scope = custom (grouped per Master Table) */}
          {role !== 'super_admin' && accessScope === 'custom' ? (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-xs font-semibold text-slate-700">
                Pilih Item Spesifik (Dikelompokkan per Master Table)
              </p>
              {(data?.tables ?? []).map((t) => {
                const tableRecs = recordsByTable.get(t.id) ?? [];
                return (
                  <div key={t.id} className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <span className="text-xs font-semibold text-slate-900">{t.name}</span>
                      {tableRecs.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRecordKeys((prev) => {
                              const next = new Set(prev);
                              const allChecked = tableRecs.every((r) =>
                                next.has(`${t.id}::${r.id}`)
                              );
                              for (const r of tableRecs) {
                                if (allChecked) next.delete(`${t.id}::${r.id}`);
                                else next.add(`${t.id}::${r.id}`);
                              }
                              return next;
                            });
                          }}
                          className="text-[11px] font-medium text-sky-700 hover:underline"
                        >
                          Pilih / Hapus Semua
                        </button>
                      ) : null}
                    </div>

                    {tableRecs.length === 0 ? (
                      <p className="mt-2 text-[11px] text-slate-400">Belum ada data pada tabel ini.</p>
                    ) : (
                      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                        {tableRecs.map((r) => {
                          const key = `${t.id}::${r.id}`;
                          return (
                            <label
                              key={r.id}
                              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
                            >
                              <input
                                type="checkbox"
                                checked={selectedRecordKeys.has(key)}
                                onChange={(e) => {
                                  setSelectedRecordKeys((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(key);
                                    else next.delete(key);
                                    return next;
                                  });
                                }}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900"
                              />
                              <span className="truncate">{r.title}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}
        </form>
      </ModalDialog>

      {/* Reset Password Modal */}
      <ModalDialog
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset Password — ${resetTarget?.username ?? ''}`}
        subtitle="Seluruh sesi aktif pengguna ini akan langsung diputus."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              form={resetFormId}
              disabled={busy}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {busy ? 'Memproses...' : 'Reset Password'}
            </button>
          </>
        }
      >
        <form id={resetFormId} onSubmit={handleResetPassword} className="space-y-3">
          {modalError ? (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
            >
              {modalError}
            </div>
          ) : null}
          <div>
            <label htmlFor={`${resetFormId}-pw`} className="block text-xs font-semibold text-slate-700">
              Password Baru (min. 8 karakter)
            </label>
            <input
              id={`${resetFormId}-pw`}
              type="password"
              required
              autoFocus
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
