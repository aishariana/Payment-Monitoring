'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardPaste, FileSpreadsheet, Upload } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { formatValueForDisplay } from '@/lib/calculations';
import type { DetectedImportColumn, ParsedImportRow } from '@/lib/excel';
import type { MasterTable } from '@/lib/types';

interface PreviewPayload {
  sheetName: string;
  headerRowCount: 1 | 2;
  columns: DetectedImportColumn[];
  rowCount: number;
  sampleRows: ParsedImportRow[];
  warnings: string[];
  autoDerivePaymentStatus?: boolean;
}

interface ImportExcelModalProps {
  open: boolean;
  onClose: () => void;
  table: MasterTable;
  onImported: () => Promise<void> | void;
}

export function ImportExcelModal({
  open,
  onClose,
  table,
  onImported,
}: ImportExcelModalProps) {
  const [sourceMode, setSourceMode] = useState<'file' | 'paste'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [autoCreateColumns, setAutoCreateColumns] = useState(true);
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importDone, setImportDone] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setSourceMode('file');
      setFile(null);
      setPastedText('');
      setPreview(null);
      setImportDone(false);
      setResultMessage(null);
      setError(null);
    }
  }, [open]);

  async function requestPreview(fd: FormData) {
    setPreview(null);
    setImportDone(false);
    setResultMessage(null);
    setError(null);
    setLoadingPreview(true);
    try {
      const res = await fetch(`/api/master-tables/${table.id}/import`, {
        method: 'POST',
        body: fd,
      });
      const data = (await res.json()) as PreviewPayload & { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal membaca data Excel.');
        return;
      }
      setPreview(data);
    } catch {
      setError('Gagal terhubung ke server saat memproses data.');
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleFileSelect(selected: File | null) {
    setFile(selected);
    if (!selected) {
      setPreview(null);
      return;
    }
    const fd = new FormData();
    fd.append('file', selected);
    fd.append('mode', 'preview');
    fd.append('autoCreateColumns', String(autoCreateColumns));
    await requestPreview(fd);
  }

  async function handleAnalyzePaste(textOverride?: string) {
    const txt = textOverride !== undefined ? textOverride : pastedText;
    if (!txt.trim()) {
      setPreview(null);
      return;
    }
    const fd = new FormData();
    fd.append('pastedText', txt);
    fd.append('mode', 'preview');
    fd.append('autoCreateColumns', String(autoCreateColumns));
    await requestPreview(fd);
  }

  async function handleCommitImport() {
    if (importDone || importing) return;
    if (sourceMode === 'file' && !file) return;
    if (sourceMode === 'paste' && !pastedText.trim()) return;

    setImporting(true);
    setError(null);
    try {
      const fd = new FormData();
      if (sourceMode === 'file' && file) {
        fd.append('file', file);
      } else {
        fd.append('pastedText', pastedText);
      }
      fd.append('mode', 'commit');
      fd.append('autoCreateColumns', String(autoCreateColumns));

      const res = await fetch(`/api/master-tables/${table.id}/import`, {
        method: 'POST',
        body: fd,
      });
      const data = (await res.json()) as {
        importedCount?: number;
        createdColumnsCount?: number;
        warnings?: string[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Gagal mengimpor data.');
        setImporting(false);
        return;
      }

      // Lock Impor button automatically ("Import Berhasil") to prevent accidental double-clicks
      setImportDone(true);
      setResultMessage(
        `${data.importedCount ?? 0} baris berhasil diimpor${
          data.createdColumnsCount ? ` (${data.createdColumnsCount} kolom baru dibuat)` : ''
        }.`
      );
      if (data.warnings && data.warnings.length > 0) {
        setPreview((prev) => (prev ? { ...prev, warnings: data.warnings! } : prev));
      }
      await onImported();
    } catch {
      setError('Gagal terhubung ke server saat mengimpor.');
    } finally {
      setImporting(false);
    }
  }

  const activePreviewCols = (preview?.columns ?? []).filter(
    (c) => !c.skipped && c.target !== 'primary' && (c.target === 'existing' || autoCreateColumns)
  );

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={`Import Excel (.xlsx) — ${table.name}`}
      size="xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={!preview || importing || importDone || preview.rowCount === 0}
            onClick={handleCommitImport}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors disabled:cursor-not-allowed ${
              importDone
                ? 'bg-emerald-600 opacity-95'
                : 'bg-slate-900 hover:bg-slate-800 disabled:opacity-50'
            }`}
          >
            {importDone ? (
              <>
                <CheckCircle2 className="h-4 w-4" />
                Import Berhasil
              </>
            ) : importing ? (
              'Mengimpor...'
            ) : (
              <>
                <Upload className="h-3.5 w-3.5" />
                Impor {preview ? `(${preview.rowCount} Baris)` : ''}
              </>
            )}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Source Mode Switcher */}
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => {
              setSourceMode('file');
              setPreview(null);
              setError(null);
              setImportDone(false);
              setResultMessage(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              sourceMode === 'file'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Upload File (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => {
              setSourceMode('paste');
              setPreview(null);
              setError(null);
              setImportDone(false);
              setResultMessage(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              sourceMode === 'paste'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            Paste Langsung dari Excel
          </button>
        </div>

        {sourceMode === 'file' ? (
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 px-6 py-5 text-center transition-colors hover:border-slate-400 hover:bg-slate-50">
            <FileSpreadsheet className="h-8 w-8 text-emerald-600" />
            <span className="mt-2 text-sm font-semibold text-slate-800">
              {file ? file.name : 'Pilih file Excel (.xlsx)'}
            </span>
            <span className="mt-0.5 text-xs text-slate-500">
              Mendukung header 1–2 baris tidak konsisten, sel merge vertikal/horizontal, kolom duplikat &amp; warna baris
            </span>
            <input
              type="file"
              accept=".xlsx"
              className="sr-only"
              onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
            />
          </label>
        ) : (
          <div className="space-y-2">
            <textarea
              rows={5}
              value={pastedText}
              onChange={(e) => {
                setPastedText(e.target.value);
                setImportDone(false);
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData('text/plain');
                if (pasted.trim()) {
                  setTimeout(() => handleAnalyzePaste(pasted), 30);
                }
              }}
              placeholder="Copy (Ctrl+C) tabel langsung dari Excel lalu Paste (Ctrl+V) di sini..."
              className="w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs text-slate-800 focus:border-slate-900 focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!pastedText.trim() || loadingPreview}
                onClick={() => handleAnalyzePaste()}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Deteksi &amp; Preview Data
              </button>
            </div>
          </div>
        )}

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={autoCreateColumns}
            onChange={(e) => setAutoCreateColumns(e.target.checked)}
            disabled={importDone}
            className="h-4 w-4 rounded border-slate-300 text-slate-900"
          />
          Buat kolom baru otomatis untuk kolom Excel yang belum ada di Master Table ini (mis. Nominal Pembayaran, Tanggal Pembayaran)
        </label>

        {loadingPreview ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            Menganalisis struktur header &amp; sel merge...
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
          >
            {error}
          </div>
        ) : null}

        {resultMessage ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
            {resultMessage}
          </div>
        ) : null}

        {preview ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-800">
                Sumber: {preview.sheetName}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium">
                Header {preview.headerRowCount} baris
              </span>
              <span className="rounded-full bg-sky-50 px-2.5 py-0.5 font-semibold text-sky-700">
                {preview.rowCount} baris valid terdeteksi
              </span>
              {preview.autoDerivePaymentStatus ? (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
                  Status Pembayaran otomatis dari kolom Bank
                </span>
              ) : null}
            </div>

            {/* Column Mapping Summary */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="border-b border-slate-200 px-3 py-2 font-semibold">Header Terdeteksi</th>
                    <th className="border-b border-slate-200 px-3 py-2 font-semibold">Pemetaan</th>
                    <th className="border-b border-slate-200 px-3 py-2 font-semibold">Tipe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.columns.map((col) => (
                    <tr key={col.sourceIndex} className={col.skipped ? 'bg-slate-50/70 text-slate-400' : ''}>
                      <td className="px-3 py-1.5 font-medium">{col.header}</td>
                      <td className="px-3 py-1.5">
                        {col.skipped ? (
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] text-slate-600">
                            Dilewati ({col.skipReason})
                          </span>
                        ) : col.target === 'primary' ? (
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                            Kolom Utama ({table.primary_col_label})
                          </span>
                        ) : col.target === 'existing' ? (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                            Cocok: {col.existingColumnLabel}
                          </span>
                        ) : (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700">
                            {autoCreateColumns ? 'Buat Kolom Baru' : 'Abaikan'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">
                        {col.skipped ? '—' : col.inferredType}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Sample Data Rows Preview */}
            {preview.sampleRows.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Preview Baris Data ({preview.sampleRows.length} dari {preview.rowCount})
                </p>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="border-b border-slate-200 px-2.5 py-2 font-semibold">
                          {table.primary_col_label}
                        </th>
                        {activePreviewCols.map((c) => (
                          <th
                            key={c.sourceIndex}
                            className="border-b border-slate-200 px-2.5 py-2 font-semibold whitespace-nowrap"
                          >
                            {c.existingColumnLabel || c.header}
                          </th>
                        ))}
                        {preview.autoDerivePaymentStatus ? (
                          <th className="border-b border-slate-200 px-2.5 py-2 font-semibold whitespace-nowrap">
                            Status (Auto)
                          </th>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.sampleRows.map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={
                            row.rowHighlight === 'orange'
                              ? 'bg-orange-50/70'
                              : row.rowHighlight === 'blue'
                                ? 'bg-sky-50/70'
                                : ''
                          }
                        >
                          <td className="max-w-[200px] truncate px-2.5 py-1.5 font-semibold text-slate-900">
                            {row.title}
                          </td>
                          {activePreviewCols.map((c) => (
                            <td
                              key={c.sourceIndex}
                              className="max-w-[200px] truncate px-2.5 py-1.5 text-slate-700"
                            >
                              {formatValueForDisplay(
                                row.valuesByLogicalIndex[c.sourceIndex],
                                c.inferredType
                              )}
                            </td>
                          ))}
                          {preview.autoDerivePaymentStatus ? (
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  row.autoDerivedStatus === 'Sudah Bayar'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {row.autoDerivedStatus}
                              </span>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {preview.warnings.length > 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                <p className="font-semibold">Catatan ({preview.warnings.length}):</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {preview.warnings.slice(0, 6).map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </ModalDialog>
  );
}
