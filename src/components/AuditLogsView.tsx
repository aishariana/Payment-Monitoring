'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardList, RotateCcw } from 'lucide-react';
import type { AuditLog } from '@/lib/types';

interface AuditLogsResponse {
  items: AuditLog[];
  total: number;
  page: number;
  pageSize: number;
  filterOptions: {
    masterTables: string[];
    actions: string[];
  };
  retentionDays: number;
}

export function AuditLogsView() {
  const [masterTable, setMasterTable] = useState('');
  const [action, setAction] = useState('');
  const [username, setUsername] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AuditLogsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), page_size: '25' });
      if (masterTable) qs.set('master_table_name', masterTable);
      if (action) qs.set('action', action);
      if (username.trim()) qs.set('username', username.trim());
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);

      const res = await fetch(`/api/audit-logs?${qs.toString()}`);
      if (!res.ok) return;
      const json = (await res.json()) as AuditLogsResponse;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [masterTable, action, username, dateFrom, dateTo, page]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  function formatTs(iso: string) {
    try {
      const d = new Date(iso);
      return new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(d);
    } catch {
      return iso;
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ClipboardList className="h-5 w-5 text-slate-700" />
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Log Aktivitas</h1>
        </div>
        {data ? (
          <span className="text-xs text-slate-500">
            Total {data.total} catatan · Retensi {data.retentionDays} hari
          </span>
        ) : null}
      </header>

      {/* Filter Bar */}
      <section className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs sm:grid-cols-2 lg:grid-cols-6">
        <select
          aria-label="Filter Master Table"
          value={masterTable}
          onChange={(e) => {
            setMasterTable(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
        >
          <option value="">Semua Master Table</option>
          {(data?.filterOptions.masterTables ?? []).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter Aksi"
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
        >
          <option value="">Semua Aksi</option>
          {(data?.filterOptions.actions ?? []).map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            setPage(1);
          }}
          placeholder="Filter username..."
          aria-label="Filter username"
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
        />

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(1);
          }}
          aria-label="Tanggal mulai"
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
        />

        <input
          type="date"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            setPage(1);
          }}
          aria-label="Tanggal akhir"
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
        />

        <button
          type="button"
          onClick={() => {
            setMasterTable('');
            setAction('');
            setUsername('');
            setDateFrom('');
            setDateTo('');
            setPage(1);
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Filter
        </button>
      </section>

      {/* Logs Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3.5 py-3 whitespace-nowrap">Timestamp</th>
                <th className="px-3.5 py-3">Username</th>
                <th className="px-3.5 py-3">Role</th>
                <th className="px-3.5 py-3">Master Table</th>
                <th className="px-3.5 py-3">Action</th>
                <th className="px-3.5 py-3">Target</th>
                <th className="px-3.5 py-3">Detail</th>
                <th className="px-3.5 py-3 whitespace-nowrap">IP Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !data ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    Memuat log aktivitas...
                  </td>
                </tr>
              ) : (data?.items.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    Belum ada log aktivitas yang cocok.
                  </td>
                </tr>
              ) : (
                data!.items.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-3.5 py-2.5 whitespace-nowrap tabular-nums text-slate-500">
                      {formatTs(log.timestamp)}
                    </td>
                    <td className="px-3.5 py-2.5 font-semibold text-slate-900">{log.username}</td>
                    <td className="px-3.5 py-2.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                        {log.role}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-700">
                      {log.master_table_name || '—'}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          log.action === 'Login Failed' || log.action === 'Hapus Data'
                            ? 'bg-red-50 text-red-700'
                            : log.action === 'Login'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-sky-50 text-sky-700'
                        }`}
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 font-medium text-slate-800">
                      {log.target || '—'}
                    </td>
                    <td className="max-w-md px-3.5 py-2.5 text-slate-600">{log.detail}</td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-[11px] text-slate-400">
                      {log.ip || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/60 px-4 py-2.5 text-xs text-slate-600">
          <span>
            Halaman <strong>{page}</strong> dari <strong>{totalPages}</strong>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Berikutnya
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
