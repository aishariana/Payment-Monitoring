'use client';

import React, { useEffect, useId, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Pencil,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { MASTER_TABLE_TEMPLATES } from '@/lib/templates';
import type { MasterTable, TemplateKey } from '@/lib/types';

interface ManageMasterTablesModalProps {
  open: boolean;
  onClose: () => void;
  tables: MasterTable[];
  onChanged: (selectTableId?: string) => Promise<void> | void;
}

export function ManageMasterTablesModal({
  open,
  onClose,
  tables,
  onChanged,
}: ManageMasterTablesModalProps) {
  const formId = useId();
  const [tab, setTab] = useState<'list' | 'create'>('list');

  // Create form state — primary_col_label defaults to "" and NEVER auto-fills on template change!
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [primaryColLabel, setPrimaryColLabel] = useState('');
  const [template, setTemplate] = useState<TemplateKey>('empty');
  const [sourceTableId, setSourceTableId] = useState('');
  const [setAsDefault, setSetAsDefault] = useState(false);

  // Edit existing table state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPrimary, setEditPrimary] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    setEditingId(null);
    setName('');
    setDescription('');
    setPrimaryColLabel('');
    setTemplate('empty');
    setSourceTableId(tables[0]?.id ?? '');
    setSetAsDefault(false);
  }, [open, tables]);

  const hasDemoTable = tables.some((t) => t.is_demo);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/master-tables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description,
          primary_col_label: primaryColLabel,
          template,
          source_table_id: template === 'duplicate' ? sourceTableId : null,
          is_default: setAsDefault,
        }),
      });
      const data = (await res.json()) as { table?: MasterTable; error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal membuat Master Table.');
        return;
      }
      await onChanged(data.table?.id);
      setName('');
      setDescription('');
      setPrimaryColLabel('');
      setTemplate('empty');
      setTab('list');
      setNotice(`Master Table "${data.table?.name}" berhasil dibuat.`);
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setBusy(false);
    }
  }

  function startEdit(t: MasterTable) {
    setEditingId(t.id);
    setEditName(t.name);
    setEditDesc(t.description);
    setEditPrimary(t.primary_col_label);
    setError(null);
  }

  async function saveEdit(tableId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/master-tables/${tableId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName,
          description: editDesc,
          primary_col_label: editPrimary,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal memperbarui Master Table.');
        return;
      }
      setEditingId(null);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function handleSetDefault(tableId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/master-tables/${tableId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_default: true }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        setError(d.error || 'Gagal menetapkan tabel default.');
        return;
      }
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= tables.length) return;
    const next = [...tables];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);

    setBusy(true);
    try {
      await fetch('/api/master-tables/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds: next.map((t) => t.id) }),
      });
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(t: MasterTable) {
    if (tables.length <= 1) return;
    if (!window.confirm(`Hapus Master Table "${t.name}" beserta seluruh datanya?`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/master-tables/${t.id}`, { method: 'DELETE' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal menghapus Master Table.');
        return;
      }
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function handlePurgeDemo() {
    if (!window.confirm('Bersihkan seluruh baris/tabel contoh (is_demo) tanpa menyentuh data asli?')) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/demo/purge', { method: 'POST' });
      const data = (await res.json()) as {
        deletedRecords?: number;
        deletedTables?: number;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Gagal membersihkan data contoh.');
        return;
      }
      setNotice(
        `Data contoh dibersihkan (${data.deletedRecords ?? 0} baris, ${data.deletedTables ?? 0} tabel).`
      );
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Kelola Master Table"
      size="lg"
      footer={
        tab === 'create' ? (
          <>
            <button
              type="button"
              onClick={() => setTab('list')}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Kembali
            </button>
            <button
              type="submit"
              form={formId}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              {busy ? 'Membuat...' : 'Buat Master Table'}
            </button>
          </>
        ) : (
          <div className="flex w-full items-center justify-between gap-2">
            <div>
              {hasDemoTable ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePurgeDemo}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Bersihkan Data Contoh
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Selesai
            </button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        {/* Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setTab('list')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'list'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Daftar Master Table ({tables.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('create');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'create'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            Buat Master Table Baru
          </button>
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
          >
            {error}
          </div>
        ) : null}

        {notice ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            {notice}
          </div>
        ) : null}

        {tab === 'list' ? (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {tables.map((t, idx) => {
              const isEditing = editingId === t.id;
              return (
                <div key={t.id} className="p-3.5">
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600">
                            Nama Master Table
                          </label>
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600">
                            Label Kolom Utama
                          </label>
                          <input
                            type="text"
                            value={editPrimary}
                            onChange={(e) => setEditPrimary(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Deskripsi
                        </label>
                        <input
                          type="text"
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => saveEdit(t.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Simpan
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">{t.name}</span>
                          {t.is_default ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                              <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" />
                              Default
                            </span>
                          ) : null}
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {t.record_count ?? 0} data
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Kolom utama: <span className="font-medium text-slate-700">{t.primary_col_label}</span>
                          {t.description ? ` · ${t.description}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busy || idx === 0}
                          onClick={() => handleMove(idx, -1)}
                          aria-label="Naikkan urutan"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-35"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy || idx === tables.length - 1}
                          onClick={() => handleMove(idx, 1)}
                          aria-label="Turunkan urutan"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-35"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        {!t.is_default ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSetDefault(t.id)}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Set Default
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => startEdit(t)}
                          aria-label="Edit Master Table"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy || tables.length <= 1}
                          onClick={() => handleDelete(t)}
                          aria-label="Hapus Master Table"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-35"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <form id={formId} onSubmit={handleCreate} className="space-y-4">
            <div>
              <label htmlFor={`${formId}-name`} className="block text-xs font-semibold text-slate-700">
                Nama Master Table <span className="text-red-500">*</span>
              </label>
              <input
                id={`${formId}-name`}
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="mis. Tagihan Vendor IT 2027"
                className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor={`${formId}-primary`} className="block text-xs font-semibold text-slate-700">
                Label Kolom Utama
              </label>
              <input
                id={`${formId}-primary`}
                type="text"
                value={primaryColLabel}
                onChange={(e) => setPrimaryColLabel(e.target.value)}
                placeholder='Kosongkan untuk default "Nama Item" (mis. Nama Entitas / Nama Proyek)'
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor={`${formId}-desc`} className="block text-xs font-semibold text-slate-700">
                Deskripsi (Opsional)
              </label>
              <input
                id={`${formId}-desc`}
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ringkasan singkat isi tabel"
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor={`${formId}-template`} className="block text-xs font-semibold text-slate-700">
                Sumber Struktur Kolom
              </label>
              <select
                id={`${formId}-template`}
                value={template}
                onChange={(e) => setTemplate(e.target.value as TemplateKey)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              >
                {MASTER_TABLE_TEMPLATES.map((tpl) => (
                  <option key={tpl.key} value={tpl.key}>
                    {tpl.name}
                  </option>
                ))}
                <option value="duplicate">Duplikasi Struktur dari Master Table Lain</option>
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                {template === 'duplicate'
                  ? 'Menyalin struktur kolom saja (0 data) dari tabel yang dipilih.'
                  : MASTER_TABLE_TEMPLATES.find((t) => t.key === template)?.description}
              </p>
            </div>

            {template === 'duplicate' ? (
              <div>
                <label htmlFor={`${formId}-src`} className="block text-xs font-semibold text-slate-700">
                  Pilih Master Table Sumber
                </label>
                <select
                  id={`${formId}-src`}
                  value={sourceTableId}
                  onChange={(e) => setSourceTableId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                >
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={setAsDefault}
                onChange={(e) => setSetAsDefault(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-slate-900"
              />
              Jadikan Master Table pembuka default
            </label>
          </form>
        )}
      </div>
    </ModalDialog>
  );
}
