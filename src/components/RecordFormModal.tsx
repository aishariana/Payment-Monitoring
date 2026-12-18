'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import {
  detectPaymentColumns,
  normalizeStatus,
} from '@/lib/calculations';
import {
  BANK_PRESETS,
  CYCLE_PRESETS,
  STATUS_PRESETS,
  type MasterTable,
  type RecordItem,
  type RowHighlight,
  type TableColumn,
} from '@/lib/types';

interface RecordFormModalProps {
  open: boolean;
  onClose: () => void;
  table: MasterTable;
  columns: TableColumn[];
  existingRecords: RecordItem[];
  editingRecord: RecordItem | null;
  onSaved: () => Promise<void> | void;
}

export function RecordFormModal({
  open,
  onClose,
  table,
  columns,
  existingRecords,
  editingRecord,
  onSaved,
}: RecordFormModalProps) {
  const formId = useId();
  const [title, setTitle] = useState('');
  const [rowHighlight, setRowHighlight] = useState<RowHighlight>('');
  const [values, setValues] = useState<
    Record<string, { value_text: string; is_closed: boolean }>
  >({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const paymentRefs = useMemo(() => detectPaymentColumns(columns), [columns]);

  // Build autocomplete options per column from existing records
  const primarySuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const r of existingRecords) {
      if (r.title.trim()) set.add(r.title.trim());
    }
    return Array.from(set).sort();
  }, [existingRecords]);

  const categorySuggestionsByCol = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const col of columns) {
      if (col.col_type !== 'category') continue;
      const set = new Set<string>();
      if (paymentRefs.bankCol?.id === col.id) {
        BANK_PRESETS.forEach((b) => set.add(b));
      }
      for (const r of existingRecords) {
        const v = r.values[col.id]?.value_text?.trim();
        if (v) set.add(v);
      }
      map[col.id] = Array.from(set);
    }
    return map;
  }, [columns, existingRecords, paymentRefs.bankCol]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingRecord) {
      setTitle(editingRecord.title);
      setRowHighlight(editingRecord.row_highlight);
      const nextVals: Record<string, { value_text: string; is_closed: boolean }> = {};
      for (const col of columns) {
        const prev = editingRecord.values[col.id];
        nextVals[col.id] = {
          value_text: prev?.value_text ?? '',
          is_closed: Boolean(prev?.is_closed),
        };
      }
      setValues(nextVals);
    } else {
      setTitle('');
      setRowHighlight('');
      const nextVals: Record<string, { value_text: string; is_closed: boolean }> = {};
      for (const col of columns) {
        const defaultVal =
          paymentRefs.statusCol?.id === col.id ? 'Belum Bayar' : '';
        nextVals[col.id] = { value_text: defaultVal, is_closed: false };
      }
      setValues(nextVals);
    }
  }, [open, editingRecord, columns, paymentRefs.statusCol]);

  const currentPaymentStatus = paymentRefs.statusCol
    ? normalizeStatus(values[paymentRefs.statusCol.id]?.value_text)
    : '';
  const showBankField =
    !paymentRefs.statusCol ||
    !paymentRefs.bankCol ||
    currentPaymentStatus === 'Sudah Bayar' ||
    (currentPaymentStatus !== 'Belum Bayar' && currentPaymentStatus !== '');
  const requireBankField =
    Boolean(paymentRefs.statusCol && paymentRefs.bankCol) &&
    currentPaymentStatus === 'Sudah Bayar';

  function updateFieldText(colId: string, nextText: string) {
    setValues((prev) => {
      const next = {
        ...prev,
        [colId]: {
          value_text: nextText,
          is_closed: prev[colId]?.is_closed ?? false,
        },
      };
      // If switching Status Pembayaran to Belum Bayar, clear Bank Pembayaran immediately
      if (
        paymentRefs.statusCol?.id === colId &&
        paymentRefs.bankCol &&
        normalizeStatus(nextText) === 'Belum Bayar'
      ) {
        next[paymentRefs.bankCol.id] = {
          value_text: '',
          is_closed: prev[paymentRefs.bankCol.id]?.is_closed ?? false,
        };
      }
      return next;
    });
  }

  function toggleColClosed(colId: string, checked: boolean) {
    setValues((prev) => ({
      ...prev,
      [colId]: {
        value_text: prev[colId]?.value_text ?? '',
        is_closed: checked,
      },
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError(`${table.primary_col_label} wajib diisi.`);
      return;
    }

    if (requireBankField && paymentRefs.bankCol) {
      const bankVal = (values[paymentRefs.bankCol.id]?.value_text ?? '').trim();
      if (!bankVal) {
        setError('Pembayaran ke Bank Apa (Bank Pembayaran) wajib diisi saat Status Pembayaran adalah "Sudah Bayar".');
        return;
      }
    }

    setSaving(true);
    try {
      const payloadValues: Record<string, { value_text: string | null; is_closed: boolean }> = {};
      for (const col of columns) {
        const entry = values[col.id];
        payloadValues[col.id] = {
          value_text: entry?.value_text?.trim() ? entry.value_text.trim() : null,
          is_closed: Boolean(entry?.is_closed),
        };
      }

      const url = editingRecord
        ? `/api/records/${editingRecord.id}`
        : `/api/master-tables/${table.id}/records`;
      const method = editingRecord ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          row_highlight: rowHighlight,
          values: payloadValues,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal menyimpan data.');
        setSaving(false);
        return;
      }

      await onSaved();
      onClose();
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={editingRecord ? `Edit Data — ${table.name}` : `Tambah Data — ${table.name}`}
      size="lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="submit"
            form={formId}
            disabled={saving}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : editingRecord ? 'Simpan Perubahan' : 'Simpan Data'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
          >
            {error}
          </div>
        ) : null}

        {/* Primary Column */}
        <div>
          <label
            htmlFor={`${formId}-primary`}
            className="block text-xs font-semibold text-slate-700"
          >
            {table.primary_col_label} <span className="text-red-500">*</span>
          </label>
          <input
            id={`${formId}-primary`}
            type="text"
            required
            autoFocus
            list={`${formId}-primary-list`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`Masukkan ${table.primary_col_label.toLowerCase()}`}
            className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
          />
          <datalist id={`${formId}-primary-list`}>
            {primarySuggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>

        {/* Dynamic Columns Grid */}
        <div className="grid gap-4 sm:grid-cols-2">
          {columns.map((col) => {
            const isBankCol = paymentRefs.bankCol?.id === col.id;
            if (isBankCol && !showBankField) {
              return null;
            }

            const entry = values[col.id] ?? { value_text: '', is_closed: false };
            const fieldId = `${formId}-col-${col.id}`;
            const isDateGantt =
              col.show_in_gantt &&
              (col.col_type === 'date' ||
                col.col_type === 'deadline_date' ||
                col.col_type === 'reminder_date');
            const isFullWidth = col.col_type === 'textarea' || isBankCol;

            return (
              <div
                key={col.id}
                className={
                  isFullWidth
                    ? isBankCol && requireBankField
                      ? 'rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 sm:col-span-2'
                      : 'sm:col-span-2'
                    : ''
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={fieldId} className="block text-xs font-semibold text-slate-700">
                    {isBankCol && requireBankField
                      ? `Pembayaran ke Bank Apa (${col.label})`
                      : col.label}
                    {isBankCol && requireBankField ? (
                      <span className="ml-1 text-red-500">*</span>
                    ) : null}
                  </label>

                  {isDateGantt ? (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600">
                      <input
                        type="checkbox"
                        checked={entry.is_closed}
                        onChange={(e) => toggleColClosed(col.id, e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                      />
                      <CheckCircle2 className="h-3 w-3 text-slate-500" />
                      Close Project
                    </label>
                  ) : null}
                </div>

                {col.col_type === 'textarea' ? (
                  <textarea
                    id={fieldId}
                    rows={3}
                    value={entry.value_text}
                    onChange={(e) => updateFieldText(col.id, e.target.value)}
                    className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  />
                ) : col.col_type === 'status' ? (
                  <select
                    id={fieldId}
                    value={entry.value_text}
                    onChange={(e) => updateFieldText(col.id, e.target.value)}
                    className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  >
                    <option value="">— Pilih Status —</option>
                    {STATUS_PRESETS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                ) : col.col_type === 'cycle' ? (
                  <select
                    id={fieldId}
                    value={entry.value_text}
                    onChange={(e) => updateFieldText(col.id, e.target.value)}
                    className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  >
                    <option value="">— Pilih Siklus —</option>
                    {CYCLE_PRESETS.map((cy) => (
                      <option key={cy} value={cy}>
                        {cy}
                      </option>
                    ))}
                  </select>
                ) : col.col_type === 'boolean' ? (
                  <select
                    id={fieldId}
                    value={entry.value_text}
                    onChange={(e) => updateFieldText(col.id, e.target.value)}
                    className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  >
                    <option value="">— Pilih —</option>
                    <option value="true">Ya</option>
                    <option value="false">Tidak</option>
                  </select>
                ) : col.col_type === 'date' || col.col_type === 'reminder_date' ? (
                  <input
                    id={fieldId}
                    type="date"
                    value={/^\d{4}-\d{2}-\d{2}$/.test(entry.value_text) ? entry.value_text : ''}
                    onChange={(e) => updateFieldText(col.id, e.target.value)}
                    className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  />
                ) : col.col_type === 'deadline_date' ? (
                  <div className="mt-1.5 flex gap-2">
                    <input
                      id={fieldId}
                      type={/^sustainable/i.test(entry.value_text) ? 'text' : 'date'}
                      value={entry.value_text}
                      onChange={(e) => updateFieldText(col.id, e.target.value)}
                      placeholder="YYYY-MM-DD atau Sustainable (...)"
                      className="pm-input w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateFieldText(
                          col.id,
                          /^sustainable/i.test(entry.value_text) ? '' : 'Sustainable (Ongoing)'
                        )
                      }
                      className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                      title="Beralih antara tanggal jatuh tempo dan Sustainable"
                    >
                      {/^sustainable/i.test(entry.value_text) ? 'Tanggal' : 'Sustainable'}
                    </button>
                  </div>
                ) : col.col_type === 'currency' || col.col_type === 'number' ? (
                  <input
                    id={fieldId}
                    type="text"
                    inputMode="numeric"
                    value={entry.value_text}
                    onChange={(e) => updateFieldText(col.id, e.target.value)}
                    placeholder={col.col_type === 'currency' ? 'mis. 15000000' : 'mis. 1250'}
                    className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  />
                ) : col.col_type === 'url' ? (
                  <input
                    id={fieldId}
                    type="url"
                    value={entry.value_text}
                    onChange={(e) => updateFieldText(col.id, e.target.value)}
                    placeholder="https://..."
                    className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  />
                ) : col.col_type === 'category' ? (
                  <>
                    <input
                      id={fieldId}
                      type="text"
                      required={isBankCol && requireBankField}
                      list={`${fieldId}-list`}
                      value={entry.value_text}
                      onChange={(e) => updateFieldText(col.id, e.target.value)}
                      placeholder={
                        isBankCol
                          ? 'Pilih atau ketik nama bank (mis. Bank Mandiri, BNI, BRI, BCA)'
                          : `Masukkan ${col.label.toLowerCase()}`
                      }
                      className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                    />
                    <datalist id={`${fieldId}-list`}>
                      {(categorySuggestionsByCol[col.id] ?? []).map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                  </>
                ) : (
                  <input
                    id={fieldId}
                    type="text"
                    value={entry.value_text}
                    onChange={(e) => updateFieldText(col.id, e.target.value)}
                    placeholder={`Masukkan ${col.label.toLowerCase()}`}
                    className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Row Highlight Selector */}
        <div className="border-t border-slate-100 pt-3">
          <span className="block text-xs font-semibold text-slate-700">Sorotan Baris</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {(
              [
                { value: '', label: 'Normal', swatch: 'bg-white border-slate-300' },
                { value: 'orange', label: 'Prioritas Tinggi (Orange)', swatch: 'bg-orange-200 border-orange-400' },
                { value: 'blue', label: 'Sorotan (Blue)', swatch: 'bg-sky-200 border-sky-400' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRowHighlight(opt.value)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  rowHighlight === opt.value
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className={`h-3 w-3 rounded-full border ${opt.swatch}`} />
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </form>
    </ModalDialog>
  );
}
