'use client';

import React, { useId, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  COLUMN_TYPES,
  COLUMN_TYPE_META,
  type ColumnType,
  type MasterTable,
  type TableColumn,
} from '@/lib/types';
import { ModalDialog } from './ModalDialog';

interface EditColumnsViewProps {
  table: MasterTable;
  columns: TableColumn[];
  onChanged: () => Promise<void> | void;
}

export function EditColumnsView({ table, columns, onChanged }: EditColumnsViewProps) {
  const addFormId = useId();
  const [editingPrimary, setEditingPrimary] = useState(false);
  const [primaryDraft, setPrimaryDraft] = useState(table.primary_col_label);

  // Safe mode: only 1 row editable at a time
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editType, setEditType] = useState<ColumnType>('text');
  const [editVisible, setEditVisible] = useState(true);
  const [editGantt, setEditGantt] = useState(false);

  // Reorder mode
  const [reorderMode, setReorderMode] = useState(false);
  const [orderedCols, setOrderedCols] = useState<TableColumn[]>(columns);
  const [draggedId, setDraggedId] = useState<string | null>(null);

  // Add column modal
  const [addOpen, setAddOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<ColumnType>('text');
  const [newVisible, setNewVisible] = useState(true);
  const [newGantt, setNewGantt] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<TableColumn | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const displayCols = reorderMode ? orderedCols : columns;
  const activeCount = 1 + displayCols.filter((c) => c.is_visible).length;

  function openPrimaryEdit() {
    setPrimaryDraft(table.primary_col_label);
    setEditingPrimary(true);
    setEditingColId(null);
    setError(null);
  }

  async function savePrimaryLabel() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/master-tables/${table.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ primary_col_label: primaryDraft.trim() || 'Nama Item' }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal menyimpan label kolom utama.');
        return;
      }
      setEditingPrimary(false);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  function startEditRow(col: TableColumn) {
    setEditingPrimary(false);
    setEditingColId(col.id);
    setEditLabel(col.label);
    setEditType(col.col_type);
    setEditVisible(col.is_visible);
    setEditGantt(col.show_in_gantt);
    setError(null);
  }

  async function saveEditRow(colId: string) {
    setBusy(true);
    setError(null);
    try {
      const supportsGantt = COLUMN_TYPE_META[editType].supportsGantt;
      const res = await fetch(`/api/columns/${colId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: editLabel.trim(),
          col_type: editType,
          is_visible: editVisible,
          show_in_gantt: supportsGantt ? editGantt : false,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal menyimpan perubahan kolom.');
        return;
      }
      setEditingColId(null);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  function toggleReorderMode() {
    if (!reorderMode) {
      setOrderedCols([...columns]);
      setEditingColId(null);
      setEditingPrimary(false);
      setReorderMode(true);
      return;
    }
    finishReorder();
  }

  async function finishReorder() {
    setBusy(true);
    setError(null);
    try {
      if (orderedCols.length > 0) {
        const res = await fetch(`/api/master-tables/${table.id}/columns/reorder`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderedIds: orderedCols.map((c) => c.id) }),
        });
        if (!res.ok) {
          const d = (await res.json()) as { error?: string };
          setError(d.error || 'Gagal menyimpan urutan kolom.');
          return;
        }
      }
      setReorderMode(false);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  function moveCol(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= orderedCols.length) return;
    const next = [...orderedCols];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setOrderedCols(next);
  }

  function handleDropOn(targetId: string) {
    if (!draggedId || draggedId === targetId) return;
    const fromIdx = orderedCols.findIndex((c) => c.id === draggedId);
    const toIdx = orderedCols.findIndex((c) => c.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...orderedCols];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setOrderedCols(next);
    setDraggedId(null);
  }

  async function handleAddColumn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const supportsGantt = COLUMN_TYPE_META[newType].supportsGantt;
      const res = await fetch(`/api/master-tables/${table.id}/columns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: newLabel.trim(),
          col_type: newType,
          is_visible: newVisible,
          show_in_gantt: supportsGantt ? newGantt : false,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal menambah kolom baru.');
        return;
      }
      setAddOpen(false);
      setNewLabel('');
      setNewType('text');
      setNewVisible(true);
      setNewGantt(false);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/columns/${deleteTarget.id}`, { method: 'DELETE' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal menghapus kolom.');
        return;
      }
      setDeleteTarget(null);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SlidersHorizontal className="h-5 w-5 text-slate-700" />
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Edit Column Table</h1>
          <span className="rounded-full border border-slate-200 bg-white px-3 py-0.5 text-xs font-semibold text-slate-700 shadow-2xs">
            {table.name}
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
            {activeCount} kolom aktif
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={reorderMode}
            onClick={openPrimaryEdit}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit Label Kolom Utama
          </button>

          <button
            type="button"
            disabled={busy || columns.length < 2}
            onClick={toggleReorderMode}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold shadow-xs transition-colors disabled:opacity-45 ${
              reorderMode
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {reorderMode ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Selesai Atur Urutan
              </>
            ) : (
              <>
                <GripVertical className="h-3.5 w-3.5" />
                Atur Urutan
              </>
            )}
          </button>

          <button
            type="button"
            disabled={reorderMode}
            onClick={() => {
              setError(null);
              setAddOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-slate-800 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Kolom Baru
          </button>
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700"
        >
          {error}
        </div>
      ) : null}

      {/* Live Preview Strip of Active Columns */}
      <section className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Preview Urutan Kolom Aktif
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white">
            1. {editingPrimary ? primaryDraft || 'Nama Item' : table.primary_col_label}
          </span>
          {displayCols
            .filter((c) => c.is_visible)
            .map((col, idx) => (
              <span
                key={col.id}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {idx + 2}. {col.label}
                {col.show_in_gantt ? (
                  <span className="rounded bg-sky-100 px-1 py-0.2 text-[10px] font-semibold text-sky-700">
                    Timeline
                  </span>
                ) : null}
              </span>
            ))}
        </div>
      </section>

      {/* Full Flowing Column Schema Table (No max-block-size vertical cap!) */}
      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="w-16 px-4 py-3">Urutan</th>
              <th className="px-4 py-3">Label Kolom</th>
              <th className="px-4 py-3">Tipe Kolom</th>
              <th className="px-4 py-3 text-center">Tampil Tabel</th>
              <th className="px-4 py-3 text-center">Masuk Timeline</th>
              <th className="w-44 px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {/* Primary Column Row (Sticky Col 1) with direct Edit */}
            <tr className="bg-slate-50/50">
              <td className="px-4 py-3 font-semibold text-slate-500">Utama</td>
              <td className="px-4 py-3">
                {editingPrimary ? (
                  <input
                    type="text"
                    autoFocus
                    value={primaryDraft}
                    onChange={(e) => setPrimaryDraft(e.target.value)}
                    className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                ) : (
                  <span className="font-semibold text-slate-900">{table.primary_col_label}</span>
                )}
              </td>
              <td className="px-4 py-3 text-slate-500">Kolom Utama (Sticky Kiri)</td>
              <td className="px-4 py-3 text-center">
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  Ya
                </span>
              </td>
              <td className="px-4 py-3 text-center text-slate-400">—</td>
              <td className="px-4 py-3 text-right">
                {editingPrimary ? (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={savePrimaryLabel}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                    >
                      <Check className="h-3 w-3" />
                      Simpan
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingPrimary(false)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={reorderMode}
                    onClick={openPrimaryEdit}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                )}
              </td>
            </tr>

            {/* Dynamic Columns — Zero locked columns, all editable & deletable */}
            {displayCols.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                  Belum ada kolom tambahan. Klik &ldquo;Tambah Kolom Baru&rdquo; atau impor Excel.
                </td>
              </tr>
            ) : (
              displayCols.map((col, idx) => {
                const isEditing = editingColId === col.id;
                const activeType = isEditing ? editType : col.col_type;
                const supportsGantt = COLUMN_TYPE_META[activeType].supportsGantt;

                return (
                  <tr
                    key={col.id}
                    draggable={reorderMode}
                    onDragStart={() => setDraggedId(col.id)}
                    onDragOver={(e) => {
                      if (reorderMode) e.preventDefault();
                    }}
                    onDrop={() => {
                      if (reorderMode) handleDropOn(col.id);
                    }}
                    className={`${
                      reorderMode ? 'cursor-move hover:bg-sky-50/40' : 'hover:bg-slate-50/60'
                    } ${draggedId === col.id ? 'opacity-50' : ''}`}
                  >
                    <td className="px-4 py-3 font-medium text-slate-500">
                      {reorderMode ? (
                        <div className="flex items-center gap-1">
                          <GripVertical className="h-4 w-4 text-slate-400" />
                          <span>{idx + 2}</span>
                        </div>
                      ) : (
                        idx + 2
                      )}
                    </td>

                    <td className="px-4 py-3">
                      {isEditing ? (
                        <input
                          type="text"
                          autoFocus
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-slate-900 focus:outline-none"
                        />
                      ) : (
                        <div>
                          <span className="font-semibold text-slate-900">{col.label}</span>
                          <span className="ml-2 font-mono text-[10px] text-slate-400">
                            {col.col_key}
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3">
                      {isEditing ? (
                        <select
                          value={editType}
                          onChange={(e) => {
                            const nextT = e.target.value as ColumnType;
                            setEditType(nextT);
                            if (!COLUMN_TYPE_META[nextT].supportsGantt) {
                              setEditGantt(false);
                            }
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-900 focus:outline-none"
                        >
                          {COLUMN_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {COLUMN_TYPE_META[t].label} ({t})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {COLUMN_TYPE_META[col.col_type].label}
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-center">
                      {isEditing ? (
                        <input
                          type="checkbox"
                          checked={editVisible}
                          onChange={(e) => setEditVisible(e.target.checked)}
                          aria-label="Tampil di tabel"
                          className="h-4 w-4 rounded border-slate-300 text-slate-900"
                        />
                      ) : (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            col.is_visible
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {col.is_visible ? 'Ya' : 'Tersembunyi'}
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-center">
                      {isEditing ? (
                        supportsGantt ? (
                          <input
                            type="checkbox"
                            checked={editGantt}
                            onChange={(e) => setEditGantt(e.target.checked)}
                            aria-label="Masuk ke Timeline"
                            className="h-4 w-4 rounded border-slate-300 text-slate-900"
                          />
                        ) : (
                          <span className="text-slate-400">—</span>
                        )
                      ) : supportsGantt ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            col.show_in_gantt
                              ? 'bg-sky-50 text-sky-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {col.show_in_gantt ? 'Ya' : 'Tidak'}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {reorderMode ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveCol(idx, -1)}
                            aria-label="Pindah ke atas"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === displayCols.length - 1}
                            onClick={() => moveCol(idx, 1)}
                            aria-label="Pindah ke bawah"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : isEditing ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => saveEditRow(col.id)}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            <Check className="h-3 w-3" />
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingColId(null)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                          >
                            <X className="h-3 w-3" />
                            Batal
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditRow(col)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(col)}
                            aria-label={`Hapus kolom ${col.label}`}
                            className="inline-flex items-center justify-center rounded-md border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>

      {/* Add Column Modal */}
      <ModalDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={`Tambah Kolom Baru — ${table.name}`}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              form={addFormId}
              disabled={busy}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {busy ? 'Menambahkan...' : 'Tambah Kolom'}
            </button>
          </>
        }
      >
        <form id={addFormId} onSubmit={handleAddColumn} className="space-y-4">
          <div>
            <label htmlFor={`${addFormId}-label`} className="block text-xs font-semibold text-slate-700">
              Label Kolom <span className="text-red-500">*</span>
            </label>
            <input
              id={`${addFormId}-label`}
              type="text"
              required
              autoFocus
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="mis. Nomor Invoice, PIC Keuangan"
              className="pm-input mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor={`${addFormId}-type`} className="block text-xs font-semibold text-slate-700">
              Tipe Kolom (12 Pilihan)
            </label>
            <select
              id={`${addFormId}-type`}
              value={newType}
              onChange={(e) => {
                const nextT = e.target.value as ColumnType;
                setNewType(nextT);
                setNewGantt(COLUMN_TYPE_META[nextT].supportsGantt);
              }}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            >
              {COLUMN_TYPES.map((t) => (
                <option key={t} value={t}>
                  {COLUMN_TYPE_META[t].label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500">
              {COLUMN_TYPE_META[newType].description}
            </p>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={newVisible}
                onChange={(e) => setNewVisible(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-slate-900"
              />
              Tampilkan di Master Table
            </label>

            {COLUMN_TYPE_META[newType].supportsGantt ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={newGantt}
                  onChange={(e) => setNewGantt(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-slate-900"
                />
                Tampilkan di Timeline (Gantt Chart)
              </label>
            ) : null}
          </div>
        </form>
      </ModalDialog>

      {/* Delete Column Confirmation */}
      <ModalDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Kolom"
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
              disabled={busy}
              onClick={handleConfirmDelete}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {busy ? 'Menghapus...' : 'Hapus Kolom'}
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Hapus kolom <strong className="text-slate-900">{deleteTarget?.label}</strong> dari{' '}
          <strong className="text-slate-900">{table.name}</strong>? Seluruh nilai pada kolom ini
          juga akan terhapus permanen.
        </p>
      </ModalDialog>
    </div>
  );
}
