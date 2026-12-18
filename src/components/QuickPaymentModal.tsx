'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { ModalDialog } from './ModalDialog';
import { detectPaymentColumns, getTodayIso } from '@/lib/calculations';
import { BANK_PRESETS, type RecordItem, type TableColumn } from '@/lib/types';

interface QuickPaymentModalProps {
  open: boolean;
  onClose: () => void;
  record: RecordItem | null;
  columns: TableColumn[];
  existingRecords: RecordItem[];
  onSaved: () => Promise<void> | void;
}

export function QuickPaymentModal({
  open,
  onClose,
  record,
  columns,
  existingRecords,
  onSaved,
}: QuickPaymentModalProps) {
  const formId = useId();
  const [bankName, setBankName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refs = useMemo(() => detectPaymentColumns(columns), [columns]);

  const bankSuggestions = useMemo(() => {
    const set = new Set<string>(BANK_PRESETS);
    if (refs.bankCol) {
      for (const r of existingRecords) {
        const b = r.values[refs.bankCol.id]?.value_text?.trim();
        if (b) set.add(b);
      }
    }
    return Array.from(set);
  }, [existingRecords, refs.bankCol]);

  useEffect(() => {
    if (!open || !record) return;
    setError(null);
    const existingBank = refs.bankCol
      ? record.values[refs.bankCol.id]?.value_text ?? ''
      : '';
    setBankName(existingBank);
  }, [open, record, refs.bankCol]);

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!record || !refs.bankCol) return;

    const trimmed = bankName.trim();
    if (!trimmed) {
      setError('Bank Pembayaran wajib diisi.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const valuesPatch: Record<string, { value_text: string }> = {
        [refs.bankCol.id]: { value_text: trimmed },
      };
      if (refs.statusCol) {
        valuesPatch[refs.statusCol.id] = { value_text: 'Sudah Bayar' };
      }
      if (refs.paymentDateCol && !record.values[refs.paymentDateCol.id]?.value_text) {
        valuesPatch[refs.paymentDateCol.id] = { value_text: getTodayIso() };
      }

      const res = await fetch(`/api/records/${record.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          values: valuesPatch,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal memperbarui status pembayaran.');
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
      title="Konfirmasi Sudah Bayar"
      subtitle={record ? record.title : undefined}
      size="sm"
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
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : 'Tandai Sudah Bayar'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleConfirm} className="space-y-3.5">
        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            {error}
          </div>
        ) : null}

        <div>
          <label htmlFor={`${formId}-bank`} className="block text-xs font-semibold text-slate-700">
            Pembayaran ke Bank Apa <span className="text-red-500">*</span>
          </label>
          <input
            id={`${formId}-bank`}
            type="text"
            required
            autoFocus
            list={`${formId}-banks`}
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            placeholder="Pilih atau ketik nama bank (mis. Bank Mandiri)"
            className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
          />
          <datalist id={`${formId}-banks`}>
            {bankSuggestions.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {BANK_PRESETS.map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBankName(b)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                bankName === b
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {b}
            </button>
          ))}
        </div>
      </form>
    </ModalDialog>
  );
}
