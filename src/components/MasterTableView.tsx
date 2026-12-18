'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  detectPaymentColumns,
  evaluateDueStatus,
  formatDisplayDate,
  formatValueForDisplay,
  getStatusTone,
  getTodayIso,
  isSafeUrlValue,
  normalizeStatus,
  resolveRecordPaymentState,
} from '@/lib/calculations';
import type { MasterTable, RecordItem, TableColumn, UserProfile } from '@/lib/types';
import { ModalDialog } from './ModalDialog';
import { RecordFormModal } from './RecordFormModal';
import { RecordDetailModal } from './RecordDetailModal';
import { QuickPaymentModal } from './QuickPaymentModal';
import { ImportExcelModal } from './ImportExcelModal';

interface MasterTableViewProps {
  user: UserProfile;
  table: MasterTable;
  columns: TableColumn[];
  records: RecordItem[];
  deadlineSoonDays: number;
  loading: boolean;
  onRefresh: () => Promise<void> | void;
}

export function MasterTableView({
  user,
  table,
  columns,
  records,
  deadlineSoonDays,
  loading,
  onRefresh,
}: MasterTableViewProps) {
  const tableTitleId = useId();
  const [search, setSearch] = useState('');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RecordItem | null>(null);
  const [detailRecordId, setDetailRecordId] = useState<string | null>(null);
  const [quickPayRecord, setQuickPayRecord] = useState<RecordItem | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RecordItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canCreateOrEdit = user.role === 'super_admin' || user.role === 'editor';
  const isSuperAdmin = user.role === 'super_admin';

  const visibleColumns = useMemo(
    () => columns.filter((c) => c.is_visible),
    [columns]
  );
  const paymentRefs = useMemo(() => detectPaymentColumns(columns), [columns]);
  const todayIso = getTodayIso();

  // Close Export dropdown on outside click or Escape
  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (!exportMenuRef.current?.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [exportMenuOpen]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((rec) => {
      if (rec.title.toLowerCase().includes(q)) return true;
      for (const v of Object.values(rec.values)) {
        if (v.value_text && v.value_text.toLowerCase().includes(q)) return true;
      }
      return false;
    });
  }, [records, search]);

  const activeDetailRecord = useMemo(
    () => (detailRecordId ? records.find((r) => r.id === detailRecordId) ?? null : null),
    [detailRecordId, records]
  );

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/records/${deleteTarget.id}`, { method: 'DELETE' });
      if (res.ok) {
        setDeleteTarget(null);
        await onRefresh();
      }
    } finally {
      setDeleting(false);
    }
  }

  function triggerExport(url: string) {
    setExportMenuOpen(false);
    window.location.href = url;
  }

  return (
    <div className="space-y-4">
      {/* Header: Active Master Table Title + Action Buttons */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id={tableTitleId} className="text-xl font-bold tracking-tight text-slate-900">
            {table.name}
          </h1>
          {table.description ? (
            <p className="mt-0.5 text-xs text-slate-500">{table.description}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateOrEdit ? (
            <button
              type="button"
              onClick={() => {
                setEditingRecord(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Data
            </button>
          ) : null}

          {isSuperAdmin ? (
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5 text-emerald-600" />
              Import Excel (.xlsx)
            </button>
          ) : null}

          {/* Export .xlsx Dropdown (Active Table / All Tables Multi-Sheet) */}
          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              aria-expanded={exportMenuOpen}
              aria-haspopup="menu"
              onClick={() => setExportMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              Export .xlsx
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>

            {exportMenuOpen ? (
              <div
                role="menu"
                className="absolute right-0 z-40 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() =>
                    triggerExport(
                      `/api/export?format=xlsx&scope=active&tableId=${encodeURIComponent(table.id)}`
                    )
                  }
                  className="flex w-full flex-col rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-50"
                >
                  <span className="font-semibold text-slate-900">Tabel Aktif</span>
                  <span className="text-[11px] text-slate-500">
                    Unduh {table.name} (.xlsx)
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => triggerExport('/api/export?format=xlsx&scope=all')}
                  className="flex w-full flex-col rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-50"
                >
                  <span className="font-semibold text-slate-900">
                    Semua Master Table (Multi-Sheet)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Seluruh tabel ber-akses dalam 1 file Excel
                  </span>
                </button>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() =>
              triggerExport(
                `/api/export?format=csv&tableId=${encodeURIComponent(table.id)}`
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" />
            Export .csv
          </button>
        </div>
      </header>

      {/* Clean White Table Box — directly below header, zero clutter/KPI cards */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        {/* Compact Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="font-medium text-slate-700">
              Menampilkan <strong className="text-slate-900">{filteredRecords.length}</strong> dari{' '}
              <strong className="text-slate-900">{records.length}</strong> data
            </span>
            <span className="hidden h-3.5 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs border border-orange-300 bg-orange-100" />
                Prioritas Tinggi (Orange)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs border border-sky-300 bg-sky-100" />
                Sorotan (Blue)
              </span>
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari data di tabel ini..."
              aria-label="Cari data"
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Spreadsheet Table Region */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={tableTitleId}
          className="pm-table-region"
        >
          <table className="pm-spreadsheet text-left text-xs">
            <thead>
              <tr className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th
                  scope="col"
                  className="pm-sticky-col min-w-[210px] border-b border-r border-slate-200 px-4 py-3 text-slate-700"
                >
                  {table.primary_col_label}
                </th>
                {visibleColumns.map((col) => (
                  <th
                    key={col.id}
                    scope="col"
                    className={`border-b border-r border-slate-200 px-3.5 py-3 whitespace-nowrap ${
                      col.col_type === 'currency' || col.col_type === 'number'
                        ? 'text-right'
                        : 'text-left'
                    }`}
                  >
                    {col.label}
                  </th>
                ))}
                <th
                  scope="col"
                  className="w-[140px] border-b border-slate-200 px-3.5 py-3 text-right"
                >
                  Aksi
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {loading && records.length === 0 ? (
                <tr>
                  <td
                    colSpan={visibleColumns.length + 2}
                    className="px-4 py-12 text-center text-xs text-slate-400"
                  >
                    Memuat data...
                  </td>
                </tr>
              ) : filteredRecords.length === 0 ? (
                <tr>
                  <td
                    colSpan={visibleColumns.length + 2}
                    className="px-4 py-12 text-center text-xs text-slate-400"
                  >
                    {records.length === 0
                      ? 'Belum ada data di Master Table ini.'
                      : 'Tidak ada data yang cocok dengan pencarian.'}
                  </td>
                </tr>
              ) : (
                filteredRecords.map((rec) => {
                  const payState = resolveRecordPaymentState(rec, paymentRefs);
                  const isPaid = payState.isPaid;

                  const rowBgClass = rec.is_closed
                    ? 'bg-slate-50/90 text-slate-500'
                    : rec.row_highlight === 'orange'
                      ? 'bg-orange-50/80'
                      : rec.row_highlight === 'blue'
                        ? 'bg-sky-50/80'
                        : 'bg-white hover:bg-slate-50/70';

                  const stickyBgClass = rec.is_closed
                    ? 'bg-slate-50 text-slate-500'
                    : rec.row_highlight === 'orange'
                      ? 'bg-[#fff7ed]'
                      : rec.row_highlight === 'blue'
                        ? 'bg-[#f0f9ff]'
                        : 'bg-white';

                  // Check primary due date status for status badge highlight
                  const primaryDueRaw = paymentRefs.dueDateCol
                    ? rec.values[paymentRefs.dueDateCol.id]?.value_text
                    : null;
                  const primaryDueEval = evaluateDueStatus({
                    dueDateRaw: primaryDueRaw,
                    todayIso,
                    deadlineSoonDays,
                    isPaid,
                    isClosed: rec.is_closed,
                  });

                  return (
                    <tr key={rec.id} className={`transition-colors ${rowBgClass}`}>
                      {/* Sticky Primary Column */}
                      <th
                        scope="row"
                        className={`pm-sticky-col max-w-[280px] border-r border-slate-200/80 px-4 py-3 font-semibold ${stickyBgClass}`}
                      >
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailRecordId(rec.id)}
                            className={`truncate text-left hover:underline ${
                              rec.is_closed ? 'text-slate-500 line-through decoration-slate-400' : 'text-slate-900'
                            }`}
                            title={rec.title}
                          >
                            {rec.title}
                          </button>
                          {rec.is_closed ? (
                            <span className="shrink-0 rounded-full border border-slate-300 bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              Closed
                            </span>
                          ) : null}
                        </div>
                      </th>

                      {/* Dynamic Columns */}
                      {visibleColumns.map((col) => {
                        const valObj = rec.values[col.id];
                        const raw = valObj?.value_text ?? null;
                        const colClosed = rec.is_closed || Boolean(valObj?.is_closed);

                        if (col.col_type === 'status') {
                          const normalized = normalizeStatus(raw);
                          if (!normalized) {
                            return (
                              <td
                                key={col.id}
                                className="border-r border-slate-100 px-3.5 py-3 text-slate-400"
                              >
                                —
                              </td>
                            );
                          }
                          const tone = getStatusTone(
                            normalized,
                            primaryDueEval.state === 'overdue'
                          );
                          return (
                            <td
                              key={col.id}
                              className="border-r border-slate-100 px-3.5 py-3 whitespace-nowrap"
                            >
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${tone.bg} ${tone.text} ${tone.border}`}
                              >
                                {normalized}
                              </span>
                            </td>
                          );
                        }

                        if (col.col_type === 'deadline_date') {
                          const evalRes = evaluateDueStatus({
                            dueDateRaw: raw,
                            todayIso,
                            deadlineSoonDays,
                            isPaid,
                            isClosed: colClosed,
                          });
                          return (
                            <td
                              key={col.id}
                              className="border-r border-slate-100 px-3.5 py-3 whitespace-nowrap"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={
                                    !isPaid && !colClosed && evalRes.state === 'overdue'
                                      ? 'font-semibold text-red-700'
                                      : rec.is_closed
                                        ? 'text-slate-500'
                                        : 'text-slate-700'
                                  }
                                >
                                  {formatDisplayDate(raw)}
                                </span>
                                {/* Alert shown ONLY when Belum Bayar & not Closed */}
                                {!isPaid &&
                                !colClosed &&
                                evalRes.alertLabel &&
                                (evalRes.state === 'overdue' || evalRes.state === 'soon') ? (
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      evalRes.state === 'overdue'
                                        ? 'bg-red-100 text-red-700'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {evalRes.alertLabel}
                                  </span>
                                ) : null}
                                {valObj?.is_closed && !rec.is_closed ? (
                                  <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                    Closed
                                  </span>
                                ) : null}
                              </div>
                            </td>
                          );
                        }

                        if (col.col_type === 'url' && isSafeUrlValue(raw) && raw) {
                          return (
                            <td
                              key={col.id}
                              className="max-w-[220px] truncate border-r border-slate-100 px-3.5 py-3"
                            >
                              <a
                                href={raw}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-sky-700 hover:underline"
                              >
                                <span className="truncate">{raw}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            </td>
                          );
                        }

                        const formatted = formatValueForDisplay(raw, col.col_type);
                        const isNumeric =
                          col.col_type === 'currency' || col.col_type === 'number';

                        return (
                          <td
                            key={col.id}
                            className={`border-r border-slate-100 px-3.5 py-3 ${
                              isNumeric
                                ? 'text-right font-medium tabular-nums whitespace-nowrap'
                                : col.col_type === 'textarea'
                                  ? 'max-w-[260px] truncate'
                                  : 'whitespace-nowrap'
                            } ${formatted === '—' ? 'text-slate-400' : ''}`}
                            title={formatted !== '—' ? formatted : undefined}
                          >
                            <span className="inline-flex items-center gap-1.5">
                              {formatted}
                              {valObj?.is_closed && !rec.is_closed ? (
                                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                  Closed
                                </span>
                              ) : null}
                            </span>
                          </td>
                        );
                      })}

                      {/* Compact Action Column */}
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailRecordId(rec.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="h-3 w-3 text-slate-500" />
                            Detail
                          </button>

                          {canCreateOrEdit ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRecord(rec);
                                setFormOpen(true);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3 w-3 text-slate-500" />
                              Edit
                            </button>
                          ) : null}

                          {isSuperAdmin ? (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(rec)}
                              aria-label={`Hapus ${rec.title}`}
                              className="inline-flex items-center justify-center rounded-md border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modals */}
      <RecordFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        table={table}
        columns={columns}
        existingRecords={records}
        editingRecord={editingRecord}
        onSaved={onRefresh}
      />

      <RecordDetailModal
        open={Boolean(activeDetailRecord)}
        onClose={() => setDetailRecordId(null)}
        table={table}
        columns={columns}
        record={activeDetailRecord}
        canEdit={canCreateOrEdit}
        deadlineSoonDays={deadlineSoonDays}
        onOpenEdit={(rec) => {
          setEditingRecord(rec);
          setFormOpen(true);
        }}
        onRequestMarkPaid={(rec) => setQuickPayRecord(rec)}
        onUpdated={onRefresh}
      />

      <QuickPaymentModal
        open={Boolean(quickPayRecord)}
        onClose={() => setQuickPayRecord(null)}
        record={quickPayRecord}
        columns={columns}
        existingRecords={records}
        onSaved={onRefresh}
      />

      {isSuperAdmin ? (
        <ImportExcelModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          table={table}
          onImported={onRefresh}
        />
      ) : null}

      <ModalDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Data"
        size="sm"
        footer={
          <>
            <button
              type="button"
              autoFocus
              onClick={() => setDeleteTarget(null)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {deleting ? 'Menghapus...' : 'Hapus Permanen'}
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Apakah Anda yakin ingin menghapus data{' '}
          <strong className="text-slate-900">{deleteTarget?.title}</strong>? Tindakan ini tidak
          dapat dibatalkan.
        </p>
      </ModalDialog>
    </div>
  );
}
