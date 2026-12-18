'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Landmark,
  Pencil,
  RotateCcw,
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import {
  detectPaymentColumns,
  evaluateDueStatus,
  formatDisplayDate,
  formatValueForDisplay,
  getStatusTone,
  getTodayIso,
  isSafeUrlValue,
  resolveRecordPaymentState,
} from '@/lib/calculations';
import type { MasterTable, RecordItem, TableColumn } from '@/lib/types';

interface RecordDetailModalProps {
  open: boolean;
  onClose: () => void;
  table: MasterTable;
  columns: TableColumn[];
  record: RecordItem | null;
  canEdit: boolean;
  deadlineSoonDays: number;
  onOpenEdit: (record: RecordItem) => void;
  onRequestMarkPaid: (record: RecordItem) => void;
  onUpdated: () => Promise<void> | void;
}

export function RecordDetailModal({
  open,
  onClose,
  table,
  columns,
  record,
  canEdit,
  deadlineSoonDays,
  onOpenEdit,
  onRequestMarkPaid,
  onUpdated,
}: RecordDetailModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refs = useMemo(() => detectPaymentColumns(columns), [columns]);
  const todayIso = getTodayIso();

  if (!record) return null;

  const payState = resolveRecordPaymentState(record, refs);
  const statusText = payState.statusText;
  const bankText = payState.bankText;
  const isPaid = payState.isPaid;
  const hasPaymentCols = payState.hasPaymentTracking;

  const dueRaw = refs.dueDateCol ? record.values[refs.dueDateCol.id]?.value_text : null;
  const dueEval = evaluateDueStatus({
    dueDateRaw: dueRaw,
    todayIso,
    deadlineSoonDays,
    isPaid,
    isClosed: record.is_closed,
  });

  const statusTone = getStatusTone(statusText, dueEval.state === 'overdue');

  async function handleMarkUnpaid() {
    if (!record || !refs.bankCol) return;
    setBusy(true);
    setError(null);
    try {
      const valuesPatch: Record<string, { value_text: string | null }> = {
        [refs.bankCol.id]: { value_text: null },
      };
      if (refs.statusCol) {
        valuesPatch[refs.statusCol.id] = { value_text: 'Belum Bayar' };
      }
      if (refs.paymentDateCol) {
        valuesPatch[refs.paymentDateCol.id] = { value_text: null };
      }
      const res = await fetch(`/api/records/${record.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: valuesPatch }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal memperbarui status pembayaran.');
        return;
      }
      await onUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleCloseAll() {
    if (!record) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/records/${record.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_closed: !record.is_closed,
          closed_date: !record.is_closed ? todayIso : null,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal memperbarui status Close Project.');
        return;
      }
      await onUpdated();
    } finally {
      setBusy(false);
    }
  }

  const visibleCols = columns.filter((c) => c.is_visible);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={record.title}
      size="lg"
      lightDismiss
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && hasPaymentCols ? (
              isPaid ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleMarkUnpaid}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Ubah ke Belum Bayar
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRequestMarkPaid(record)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Landmark className="h-3.5 w-3.5" />
                  Tandai Sudah Bayar
                </button>
              )
            ) : null}

            {canEdit ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleToggleCloseAll}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {record.is_closed ? 'Buka Kembali (Reopen)' : 'Close All Project'}
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {canEdit ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenEdit(record);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Tutup
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Pills: Master Table + Payment Status / Closed */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
            {table.name}
          </span>

          {statusText ? (
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusTone.bg} ${statusTone.text} ${statusTone.border}`}
            >
              {isPaid && bankText ? `${statusText} · ${bankText}` : statusText}
            </span>
          ) : null}

          {record.is_closed ? (
            <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
              Closed{record.closed_date ? ` · ${formatDisplayDate(record.closed_date)}` : ''}
            </span>
          ) : null}

          {!isPaid && !record.is_closed && dueEval.alertLabel && (dueEval.state === 'overdue' || dueEval.state === 'soon') ? (
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                dueEval.state === 'overdue'
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {dueEval.alertLabel}
            </span>
          ) : null}
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            {error}
          </div>
        ) : null}

        {/* Attribute Grid */}
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
            <dt className="text-[11px] font-medium text-slate-500">{table.primary_col_label}</dt>
            <dd className="mt-0.5 text-sm font-semibold text-slate-900">{record.title}</dd>
          </div>

          {visibleCols.map((col) => {
            const valObj = record.values[col.id];
            const raw = valObj?.value_text ?? null;
            const formatted = formatValueForDisplay(raw, col.col_type);
            const isUrl = col.col_type === 'url' && isSafeUrlValue(raw);

            return (
              <div
                key={col.id}
                className={`rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 ${
                  col.col_type === 'textarea' ? 'sm:col-span-2' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[11px] font-medium text-slate-500">{col.label}</dt>
                  {valObj?.is_closed ? (
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      Closed
                    </span>
                  ) : null}
                </div>
                <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm font-medium text-slate-900">
                  {isUrl && raw ? (
                    <a
                      href={raw}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sky-700 underline decoration-sky-300 underline-offset-2 hover:text-sky-900"
                    >
                      {raw}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    formatted
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </ModalDialog>
  );
}
