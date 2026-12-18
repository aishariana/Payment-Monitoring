'use client';

import React, { useCallback, useEffect, useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CalendarClock,
  ClipboardList,
  FolderKanban,
  KeyRound,
  LogOut,
  Menu,
  SlidersHorizontal,
  Table2,
  Users,
  X,
} from 'lucide-react';
import type { MasterTable, RecordItem, TableColumn, UserProfile } from '@/lib/types';
import { MasterTableView } from './MasterTableView';
import { TimelineView } from './TimelineView';
import { EditColumnsView } from './EditColumnsView';
import { AuditLogsView } from './AuditLogsView';
import { UsersAccessView } from './UsersAccessView';
import { ManageMasterTablesModal } from './ManageMasterTablesModal';
import { ModalDialog } from './ModalDialog';

type MenuKey = 'master_table' | 'timeline' | 'edit_columns' | 'audit_logs' | 'users';

interface DashboardAppProps {
  initialUser: UserProfile;
  initialTables: MasterTable[];
  initialDefaultTableId: string | null;
  deadlineSoonDays: number;
}

export function DashboardApp({
  initialUser,
  initialTables,
  initialDefaultTableId,
  deadlineSoonDays,
}: DashboardAppProps) {
  const router = useRouter();
  const pwdFormId = useId();

  const [user] = useState<UserProfile>(initialUser);
  const [tables, setTables] = useState<MasterTable[]>(initialTables);
  const [activeTableId, setActiveTableId] = useState<string | null>(
    initialDefaultTableId ?? initialTables[0]?.id ?? null
  );
  const [activeMenu, setActiveMenu] = useState<MenuKey>('master_table');

  const [columns, setColumns] = useState<TableColumn[]>([]);
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [loadingTableData, setLoadingTableData] = useState(false);

  const [manageTablesOpen, setManageTablesOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Change Password modal
  const [pwdOpen, setPwdOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);

  const isSuperAdmin = user.role === 'super_admin';
  const activeTable = tables.find((t) => t.id === activeTableId) ?? tables[0] ?? null;

  const refreshTables = useCallback(
    async (preferredTableId?: string) => {
      const res = await fetch('/api/master-tables');
      if (res.status === 401) {
        router.push('/login');
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        tables: MasterTable[];
        defaultTableId: string | null;
      };
      setTables(data.tables);
      if (preferredTableId && data.tables.some((t) => t.id === preferredTableId)) {
        setActiveTableId(preferredTableId);
      } else if (
        !activeTableId ||
        !data.tables.some((t) => t.id === activeTableId)
      ) {
        setActiveTableId(data.defaultTableId ?? data.tables[0]?.id ?? null);
      }
    },
    [activeTableId, router]
  );

  const refreshActiveTableData = useCallback(
    async (tableId: string | null) => {
      if (!tableId) {
        setColumns([]);
        setRecords([]);
        return;
      }
      setLoadingTableData(true);
      try {
        const res = await fetch(`/api/master-tables/${tableId}/records`);
        if (res.status === 401) {
          router.push('/login');
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          columns: TableColumn[];
          records: RecordItem[];
        };
        setColumns(data.columns ?? []);
        setRecords(data.records ?? []);
      } finally {
        setLoadingTableData(false);
      }
    },
    [router]
  );

  useEffect(() => {
    refreshActiveTableData(activeTable?.id ?? null);
  }, [activeTable?.id, refreshActiveTableData]);

  const handleFullDataRefresh = useCallback(async () => {
    await Promise.all([
      refreshTables(activeTable?.id),
      refreshActiveTableData(activeTable?.id ?? null),
    ]);
  }, [activeTable?.id, refreshActiveTableData, refreshTables]);

  async function handleSignOut() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.assign('/login');
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwdError(null);
    setPwdSuccess(null);
    setPwdBusy(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) {
        setPwdError(d.error || 'Gagal mengganti password.');
        return;
      }
      setPwdSuccess('Password berhasil diperbarui.');
      setCurrentPassword('');
      setNewPassword('');
    } finally {
      setPwdBusy(false);
    }
  }

  const menuItems: Array<{
    key: MenuKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
  }> = [
    { key: 'master_table', label: 'Master Table', icon: Table2 },
    { key: 'timeline', label: 'Timeline', icon: CalendarClock },
    { key: 'edit_columns', label: 'Edit Column Table', icon: SlidersHorizontal, adminOnly: true },
    { key: 'audit_logs', label: 'Log Aktivitas', icon: ClipboardList, adminOnly: true },
    { key: 'users', label: 'User & Access Management', icon: Users, adminOnly: true },
  ];

  const visibleMenuItems = menuItems.filter((item) => !item.adminOnly || isSuperAdmin);

  const roleLabel =
    user.role === 'super_admin'
      ? 'Super Admin'
      : user.role === 'editor'
        ? 'Editor'
        : 'Viewer';

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      {/* Brand Logo directly blended on clean white sidebar — no box/plaque */}
      <div className="flex items-center justify-between px-5 pb-4 pt-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/img/logo-injourney-hospitality.png"
          alt="InJourney Hospitality"
          className="h-11 w-auto object-contain"
        />
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Tutup navigasi"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Navigation Sections */}
      <div className="flex-1 space-y-6 overflow-y-auto px-3 py-2">
        {/* Multi-Master Table Switcher */}
        <div>
          <div className="flex items-center justify-between px-2.5 pb-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Master Table
            </span>
          </div>

          <div className="space-y-0.5">
            {tables.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-slate-400">
                Belum ada tabel ber-akses.
              </p>
            ) : (
              tables.map((t) => {
                const isSelected = activeTable?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setActiveTableId(t.id);
                      if (activeMenu === 'audit_logs' || activeMenu === 'users') {
                        setActiveMenu('master_table');
                      }
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                      isSelected
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="truncate">{t.name}</span>
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {t.record_count ?? 0}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {isSuperAdmin ? (
            <button
              type="button"
              onClick={() => {
                setManageTablesOpen(true);
                setMobileMenuOpen(false);
              }}
              className="mt-2 flex w-full items-center gap-2 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-slate-500 hover:bg-slate-50 hover:text-slate-900"
            >
              <FolderKanban className="h-3.5 w-3.5" />
              + Kelola Master Table
            </button>
          ) : null}
        </div>

        {/* 5 Main Menus */}
        <nav aria-label="Menu Utama">
          <div className="px-2.5 pb-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Menu Utama
            </span>
          </div>
          <ul className="space-y-0.5">
            {visibleMenuItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeMenu === item.key;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMenu(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-slate-900' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      {/* Bottom Profile Menu (Change Password & Sign Out) */}
      <div className="border-t border-slate-200 p-3">
        <div className="rounded-xl bg-slate-50 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900">
                {user.full_name || user.username}
              </p>
              <p className="truncate text-[11px] text-slate-500">
                @{user.username} · {roleLabel}
              </p>
            </div>
          </div>
          <div className="mt-2.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPwdError(null);
                setPwdSuccess(null);
                setCurrentPassword('');
                setNewPassword('');
                setPwdOpen(true);
              }}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
            >
              <KeyRound className="h-3 w-3" />
              Password
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50"
            >
              <LogOut className="h-3 w-3" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f8fafc]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 border-r border-slate-200 bg-white shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Buka navigasi"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700"
          >
            <Menu className="h-4 w-4" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/img/logo-injourney-hospitality.png"
            alt="InJourney Hospitality"
            className="h-8 w-auto object-contain"
          />
          <div className="w-9" />
        </div>

        <main className="mx-auto w-full max-w-[1680px] flex-1 px-4 py-5 sm:px-6 lg:px-7">
          {activeMenu === 'master_table' ? (
            activeTable ? (
              <MasterTableView
                user={user}
                table={activeTable}
                columns={columns}
                records={records}
                deadlineSoonDays={deadlineSoonDays}
                loading={loadingTableData}
                onRefresh={handleFullDataRefresh}
              />
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                Anda belum memiliki cakupan akses ke Master Table mana pun. Hubungi Super Admin.
              </div>
            )
          ) : activeMenu === 'timeline' ? (
            <TimelineView
              user={user}
              activeTable={activeTable}
              deadlineSoonDays={deadlineSoonDays}
              onDataMutated={handleFullDataRefresh}
            />
          ) : activeMenu === 'edit_columns' && isSuperAdmin ? (
            activeTable ? (
              <EditColumnsView
                table={activeTable}
                columns={columns}
                onChanged={handleFullDataRefresh}
              />
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                Pilih Master Table terlebih dahulu.
              </div>
            )
          ) : activeMenu === 'audit_logs' && isSuperAdmin ? (
            <AuditLogsView />
          ) : activeMenu === 'users' && isSuperAdmin ? (
            <UsersAccessView />
          ) : null}
        </main>
      </div>

      {/* Manage Master Tables Modal (Super Admin) */}
      {isSuperAdmin ? (
        <ManageMasterTablesModal
          open={manageTablesOpen}
          onClose={() => setManageTablesOpen(false)}
          tables={tables}
          onChanged={async (selectId) => {
            await refreshTables(selectId);
            await refreshActiveTableData(selectId ?? activeTable?.id ?? null);
          }}
        />
      ) : null}

      {/* Change Password Modal */}
      <ModalDialog
        open={pwdOpen}
        onClose={() => setPwdOpen(false)}
        title="Ganti Password"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setPwdOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Tutup
            </button>
            <button
              type="submit"
              form={pwdFormId}
              disabled={pwdBusy}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {pwdBusy ? 'Menyimpan...' : 'Simpan Password'}
            </button>
          </>
        }
      >
        <form id={pwdFormId} onSubmit={handleChangePassword} className="space-y-3.5">
          {pwdError ? (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
            >
              {pwdError}
            </div>
          ) : null}
          {pwdSuccess ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              {pwdSuccess}
            </div>
          ) : null}
          <div>
            <label htmlFor={`${pwdFormId}-cur`} className="block text-xs font-semibold text-slate-700">
              Password Saat Ini
            </label>
            <input
              id={`${pwdFormId}-cur`}
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`${pwdFormId}-new`} className="block text-xs font-semibold text-slate-700">
              Password Baru (min. 8 karakter)
            </label>
            <input
              id={`${pwdFormId}-new`}
              type="password"
              required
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
