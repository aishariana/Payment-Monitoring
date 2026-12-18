'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Crosshair,
  Landmark,
  Search,
} from 'lucide-react';
import {
  buildGanttData,
  formatDisplayDate,
  type GanttBar,
  type GanttRow,
  type GanttTableBundle,
} from '@/lib/calculations';
import type { MasterTable, RecordItem, TableColumn, UserProfile } from '@/lib/types';
import { RecordDetailModal } from './RecordDetailModal';
import { RecordFormModal } from './RecordFormModal';
import { QuickPaymentModal } from './QuickPaymentModal';

type TimelineFilter =
  | 'all'
  | 'unpaid'
  | 'soon'
  | 'overdue'
  | 'settled'
  | 'incomplete';

interface TimelineViewProps {
  user: UserProfile;
  activeTable: MasterTable | null;
  deadlineSoonDays: number;
  onDataMutated: () => Promise<void> | void;
}

interface HoverTooltipState {
  row: GanttRow;
  bar?: GanttBar;
  x: number;
  y: number;
}

export function TimelineView({
  user,
  activeTable,
  deadlineSoonDays,
  onDataMutated,
}: TimelineViewProps) {
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [selectedYear, setSelectedYear] = useState<number | 'dynamic'>('dynamic');
  const [quickFilter, setQuickFilter] = useState<TimelineFilter>('all');
  const [search, setSearch] = useState('');
  const [bundles, setBundles] = useState<GanttTableBundle[]>([]);
  const [loading, setLoading] = useState(true);
  const [tooltip, setTooltip] = useState<HoverTooltipState | null>(null);

  // Modals opened directly from Timeline rows or payment badges
  const [detailTarget, setDetailTarget] = useState<{
    tableId: string;
    recordId: string;
  } | null>(null);
  const [editTarget, setEditTarget] = useState<{
    table: MasterTable;
    columns: TableColumn[];
    records: RecordItem[];
    record: RecordItem;
  } | null>(null);
  const [payTarget, setPayTarget] = useState<{
    columns: TableColumn[];
    records: RecordItem[];
    record: RecordItem;
  } | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const canEdit = user.role === 'super_admin' || user.role === 'editor';

  const loadTimeline = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ scope });
      if (scope === 'active' && activeTable?.id) {
        qs.set('tableId', activeTable.id);
      }
      const res = await fetch(`/api/timeline?${qs.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as { bundles: GanttTableBundle[] };
      setBundles(data.bundles ?? []);
    } finally {
      setLoading(false);
    }
  }, [scope, activeTable?.id]);

  useEffect(() => {
    loadTimeline();
  }, [loadTimeline]);

  // Dismiss tooltip on Escape (WCAG 1.4.13)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTooltip(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const gantt = useMemo(
    () =>
      buildGanttData({
        bundles,
        selectedYear,
        deadlineSoonDays,
      }),
    [bundles, selectedYear, deadlineSoonDays]
  );

  // Compute dynamic horizontal timeline track width (96px per month -> clean normal scale, no zoom)
  const timelineTrackWidthPx = Math.max(960, gantt.months.length * 96);

  const scrollToToday = useCallback(
    (smooth = true) => {
      const el = scrollContainerRef.current;
      if (!el || gantt.todayPct === null) return;
      const stickyLeftWidth = 310;
      const visibleChartWidth = Math.max(300, el.clientWidth - stickyLeftWidth);
      const todayPixelX = (gantt.todayPct / 100) * timelineTrackWidthPx;
      const targetScrollLeft = Math.max(0, todayPixelX - visibleChartWidth * 0.35);
      el.scrollTo({
        left: targetScrollLeft,
        behavior: smooth ? 'smooth' : 'auto',
      });
    },
    [gantt.todayPct, timelineTrackWidthPx]
  );

  // Auto-scroll to Today when Timeline opens or scope/year changes
  useEffect(() => {
    if (loading) return;
    const id = window.setTimeout(() => scrollToToday(false), 60);
    return () => window.clearTimeout(id);
  }, [loading, scope, selectedYear, scrollToToday]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return gantt.rows.filter((row) => {
      if (q && !row.searchHaystack.includes(q)) return false;
      switch (quickFilter) {
        case 'unpaid':
          return !row.isPaid && !row.isClosed;
        case 'soon':
          return row.dueEvaluation.state === 'soon';
        case 'overdue':
          return row.dueEvaluation.state === 'overdue';
        case 'settled':
          return row.isPaid || row.isClosed || row.dueEvaluation.state === 'settled';
        case 'incomplete':
          return row.dueEvaluation.state === 'incomplete';
        default:
          return true;
      }
    });
  }, [gantt.rows, quickFilter, search]);

  const detailBundleAndRecord = useMemo(() => {
    if (!detailTarget) return null;
    const bundle = bundles.find((b) => b.table.id === detailTarget.tableId);
    if (!bundle) return null;
    const record = bundle.records.find((r) => r.id === detailTarget.recordId);
    if (!record) return null;
    return { bundle, record };
  }, [detailTarget, bundles]);

  async function handleRefreshAfterMutation() {
    await Promise.all([loadTimeline(), Promise.resolve(onDataMutated())]);
  }

  function openQuickPayFromRow(e: React.MouseEvent, row: GanttRow) {
    e.stopPropagation();
    const bundle = bundles.find((b) => b.table.id === row.masterTableId);
    const record = bundle?.records.find((r) => r.id === row.recordId);
    if (!bundle || !record) return;
    setPayTarget({
      columns: bundle.columns,
      records: bundle.records,
      record,
    });
  }

  function showHoverTooltip(e: React.MouseEvent, row: GanttRow, bar?: GanttBar) {
    const pad = 16;
    const tipWidth = 310;
    const tipHeight = 200;
    const x = Math.min(window.innerWidth - tipWidth - pad, Math.max(pad, e.clientX + 14));
    const y = Math.min(window.innerHeight - tipHeight - pad, Math.max(pad, e.clientY + 14));
    setTooltip({ row, bar, x, y });
  }

  const filterChips: Array<{ key: TimelineFilter; label: string }> = [
    { key: 'all', label: 'Semua' },
    { key: 'unpaid', label: 'Belum Bayar' },
    { key: 'soon', label: `Jatuh Tempo ≤ ${deadlineSoonDays} Hari` },
    { key: 'overdue', label: 'Lewat Jatuh Tempo' },
    { key: 'settled', label: 'Sudah Bayar / Closed' },
    { key: 'incomplete', label: 'Tanggal Belum Lengkap' },
  ];

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <CalendarClock className="h-5 w-5 text-slate-700" />
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Timeline</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Scope Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs">
            <button
              type="button"
              onClick={() => setScope('active')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                scope === 'active'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Master Table Aktif
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                scope === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua Master Table
            </button>
          </div>

          {/* Year Range Selector */}
          <select
            aria-label="Pilih rentang tahun timeline"
            value={selectedYear === 'dynamic' ? 'dynamic' : String(selectedYear)}
            onChange={(e) =>
              setSelectedYear(e.target.value === 'dynamic' ? 'dynamic' : Number(e.target.value))
            }
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs focus:border-slate-900 focus:outline-none"
          >
            <option value="dynamic">Rentang Dinamis</option>
            {gantt.availableYears.map((yr) => (
              <option key={yr} value={yr}>
                Tahun {yr}
              </option>
            ))}
          </select>
        </div>
      </header>

      {/* Quick Filters + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => setQuickFilter(chip.key)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                quickFilter === chip.key
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari entitas, hotel, periode, bank..."
            aria-label="Cari di timeline"
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />
        </div>
      </div>

      {/* Main White Gantt Container */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        {/* Gantt Summary Strip (Normal Scale Only — No Zoom Controls) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="font-semibold text-slate-800">
              {filteredRows.length} / {gantt.summary.totalItems} item
            </span>

            <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                Belum Bayar ({gantt.summary.totalItems - gantt.summary.countSettled})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                Mendekati ({gantt.summary.countSoon})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                Lewat ({gantt.summary.countOverdue})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
                Sudah Bayar / Closed ({gantt.summary.countSettled})
              </span>
              {gantt.summary.countIncomplete > 0 ? (
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full border border-slate-300 bg-white" />
                  Belum Lengkap ({gantt.summary.countIncomplete})
                </span>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            disabled={gantt.todayPct === null}
            onClick={() => scrollToToday(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45"
          >
            <Crosshair className="h-3.5 w-3.5 text-red-500" />
            Ke Hari Ini
          </button>
        </div>

        {/* Scrollable Horizontal Gantt Chart */}
        <div
          ref={scrollContainerRef}
          className="pm-gantt-scroll relative max-h-[calc(100vh-285px)] min-h-[340px] overflow-auto"
        >
          <div style={{ width: `${310 + timelineTrackWidthPx}px` }}>
            {/* 2-Tier Sticky Header (Years + Months) */}
            <div className="sticky top-0 z-30 flex border-b border-slate-200 bg-white">
              {/* Top-left corner */}
              <div className="sticky left-0 z-40 flex w-[310px] shrink-0 items-end border-r border-slate-200 bg-slate-50 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Item / Entitas &amp; Status Pembayaran
              </div>

              {/* Right 2-tier timeline calendar header */}
              <div className="relative shrink-0" style={{ width: `${timelineTrackWidthPx}px` }}>
                {/* Tier 1: Years */}
                <div className="relative h-7 border-b border-slate-200 bg-slate-50">
                  {gantt.years.map((yr) => (
                    <div
                      key={yr.year}
                      style={{ left: `${yr.leftPct}%`, width: `${yr.widthPct}%` }}
                      className="absolute inset-y-0 flex items-center border-r border-slate-200 px-3 text-xs font-bold text-slate-800"
                    >
                      {yr.year}
                    </div>
                  ))}
                </div>

                {/* Tier 2: Months */}
                <div className="relative h-8 bg-white">
                  {gantt.months.map((mo) => (
                    <div
                      key={`${mo.year}-${mo.month}`}
                      style={{ left: `${mo.leftPct}%`, width: `${mo.widthPct}%` }}
                      className={`absolute inset-y-0 flex items-center justify-center border-r border-slate-100 text-[11px] font-semibold ${
                        mo.isCurrentMonth
                          ? 'bg-red-50/70 text-red-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {mo.label}
                    </div>
                  ))}

                  {/* Today Header Badge */}
                  {gantt.todayPct !== null ? (
                    <div
                      style={{ left: `${gantt.todayPct}%` }}
                      className="pointer-events-none absolute top-1 z-30 -translate-x-1/2 whitespace-nowrap rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm"
                    >
                      {gantt.todayLabel}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Gantt Body Rows */}
            <div className="relative">
              {loading ? (
                <div className="px-6 py-12 text-center text-xs text-slate-400">
                  Memuat timeline...
                </div>
              ) : filteredRows.length === 0 ? (
                <div className="px-6 py-12 text-center text-xs text-slate-400">
                  Tidak ada item yang cocok dengan filter timeline.
                </div>
              ) : (
                filteredRows.map((row, idx) => {
                  const rowHeightPx = row.laneCount > 1 ? 86 : 64;
                  const zebraBg = idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50';
                  const leftPanelBg =
                    row.rowHighlight === 'orange'
                      ? 'bg-[#fff7ed]'
                      : row.rowHighlight === 'blue'
                        ? 'bg-[#f0f9ff]'
                        : idx % 2 === 0
                          ? 'bg-white'
                          : 'bg-[#f8fafc]';

                  return (
                    <div
                      key={`${row.masterTableId}-${row.recordId}`}
                      onClick={() =>
                        setDetailTarget({
                          tableId: row.masterTableId,
                          recordId: row.recordId,
                        })
                      }
                      style={{ minHeight: `${rowHeightPx}px` }}
                      className={`group flex cursor-pointer border-b border-slate-100 transition-colors hover:bg-sky-50/30 ${zebraBg}`}
                    >
                      {/* Sticky Left Panel */}
                      <div
                        className={`sticky left-0 z-20 flex w-[310px] shrink-0 flex-col justify-center gap-1 border-r border-slate-200 px-3.5 py-2 ${leftPanelBg} group-hover:bg-sky-50/40`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={`truncate text-xs font-semibold ${
                              row.isClosed ? 'text-slate-500 line-through' : 'text-slate-900'
                            }`}
                            title={
                              row.hotelName ? `${row.title} — ${row.hotelName}` : row.title
                            }
                          >
                            {row.hotelName ? `${row.title} — ${row.hotelName}` : row.title}
                          </span>
                          {scope === 'all' ? (
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                              {row.masterTableName}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="truncate" title={row.periodText ?? ''}>
                            {row.periodText || row.dueDateDisplay}
                          </span>
                          {row.amountFormatted ? (
                            <span className="shrink-0 font-semibold tabular-nums text-slate-700">
                              {row.amountFormatted}
                            </span>
                          ) : null}
                        </div>

                        {/* Interactive Payment Status Badge */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {row.hasPaymentColumns ? (
                            row.isPaid ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                <Landmark className="h-2.5 w-2.5" />
                                Sudah Bayar{row.bankName ? ` · ${row.bankName}` : ''}
                              </span>
                            ) : canEdit ? (
                              <button
                                type="button"
                                onClick={(e) => openQuickPayFromRow(e, row)}
                                title="Klik untuk menandai Sudah Bayar & pilih Bank Pembayaran"
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                  row.dueEvaluation.state === 'overdue'
                                    ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                                    : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                }`}
                              >
                                Belum Bayar
                                {row.dueEvaluation.alertLabel &&
                                (row.dueEvaluation.state === 'overdue' ||
                                  row.dueEvaluation.state === 'soon')
                                  ? ` · ${row.dueEvaluation.alertLabel}`
                                  : ' · Tandai Bayar'}
                              </button>
                            ) : (
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                  row.dueEvaluation.state === 'overdue'
                                    ? 'border-red-200 bg-red-50 text-red-700'
                                    : 'border-amber-200 bg-amber-50 text-amber-800'
                                }`}
                              >
                                Belum Bayar
                                {row.dueEvaluation.alertLabel &&
                                (row.dueEvaluation.state === 'overdue' ||
                                  row.dueEvaluation.state === 'soon')
                                  ? ` · ${row.dueEvaluation.alertLabel}`
                                  : ''}
                              </span>
                            )
                          ) : row.isClosed ? (
                            <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              Closed
                            </span>
                          ) : row.dueEvaluation.alertLabel ? (
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                row.dueEvaluation.state === 'overdue'
                                  ? 'bg-red-50 text-red-700'
                                  : row.dueEvaluation.state === 'soon'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-sky-50 text-sky-700'
                              }`}
                            >
                              {row.dueEvaluation.alertLabel}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {/* Right Timeline Grid Track */}
                      <div
                        className="relative shrink-0"
                        style={{ width: `${timelineTrackWidthPx}px` }}
                      >
                        {/* Month vertical grid lines */}
                        {gantt.months.map((mo) => (
                          <div
                            key={`${mo.year}-${mo.month}`}
                            style={{ left: `${mo.leftPct}%`, width: `${mo.widthPct}%` }}
                            className={`pointer-events-none absolute inset-y-0 border-r border-slate-100 ${
                              mo.isCurrentMonth ? 'bg-red-50/25' : ''
                            }`}
                          />
                        ))}

                        {/* Vertical Red Today Line */}
                        {gantt.todayPct !== null ? (
                          <div
                            style={{ left: `${gantt.todayPct}%` }}
                            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-red-500/80"
                          />
                        ) : null}

                        {/* Horizontal Gantt Bars */}
                        {row.bars.map((bar) => {
                          const topPx =
                            row.laneCount > 1 ? (bar.lane === 0 ? 12 : 46) : 18;

                          const barColors =
                            bar.state === 'settled' || bar.isClosedBar
                              ? {
                                  bg: 'bg-slate-200 border-slate-300',
                                  elapsed: 'bg-slate-300/80',
                                  text: 'text-slate-700',
                                }
                              : bar.state === 'overdue'
                                ? {
                                    bg: 'bg-red-100 border-red-300',
                                    elapsed: 'bg-red-500/25',
                                    text: 'text-red-900',
                                  }
                                : bar.state === 'soon'
                                  ? {
                                      bg: 'bg-amber-100 border-amber-300',
                                      elapsed: 'bg-amber-500/25',
                                      text: 'text-amber-950',
                                    }
                                  : {
                                      bg: 'bg-sky-100 border-sky-300',
                                      elapsed: 'bg-sky-500/25',
                                      text: 'text-sky-950',
                                    };

                          const radiusClass =
                            bar.clippedLeft && bar.clippedRight
                              ? 'rounded-none'
                              : bar.clippedLeft
                                ? 'rounded-r-md rounded-l-none border-l-0'
                                : bar.clippedRight
                                  ? 'rounded-l-md rounded-r-none border-r-0'
                                  : 'rounded-md';

                          return (
                            <React.Fragment key={bar.id}>
                              <div
                                role="button"
                                tabIndex={0}
                                onMouseEnter={(e) => showHoverTooltip(e, row, bar)}
                                onMouseMove={(e) => showHoverTooltip(e, row, bar)}
                                onMouseLeave={() => setTooltip(null)}
                                onFocus={(e) => {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setTooltip({
                                    row,
                                    bar,
                                    x: Math.min(window.innerWidth - 326, rect.left),
                                    y: Math.min(window.innerHeight - 216, rect.bottom + 8),
                                  });
                                }}
                                onBlur={() => setTooltip(null)}
                                style={{
                                  left: `${bar.leftPct}%`,
                                  width: `${bar.widthPct}%`,
                                  top: `${topPx}px`,
                                }}
                                className={`absolute z-10 h-7 overflow-hidden border shadow-2xs transition-shadow hover:shadow-md ${barColors.bg} ${radiusClass}`}
                              >
                                {/* Elapsed progress overlay up to Today */}
                                {bar.elapsedWidthPct > 0 ? (
                                  <div
                                    style={{ width: `${bar.elapsedWidthPct}%` }}
                                    className={`h-full ${barColors.elapsed}`}
                                  />
                                ) : null}

                                {/* Inside label when NOT crossing Today */}
                                {!bar.crossesToday ? (
                                  <span
                                    className={`pointer-events-none absolute inset-0 flex items-center truncate px-2 text-[11px] font-semibold ${barColors.text}`}
                                  >
                                    {bar.label}
                                  </span>
                                ) : null}
                              </div>

                              {/* Today-Aligned Label right beside Today line when bar crosses Today */}
                              {bar.crossesToday && bar.labelAtTodayPct !== null ? (
                                <div
                                  style={{
                                    left: `calc(${bar.labelAtTodayPct}% + 6px)`,
                                    top: `${topPx + 4}px`,
                                  }}
                                  className={`pointer-events-none absolute z-20 max-w-[260px] truncate rounded bg-white/90 px-1.5 py-0.5 text-[11px] font-semibold shadow-2xs ring-1 ring-slate-200/80 ${barColors.text}`}
                                >
                                  {bar.label}
                                </div>
                              ) : null}
                            </React.Fragment>
                          );
                        })}

                        {/* Labeled Reminder Flag Pins */}
                        {row.pins.map((pin) => (
                          <div
                            key={pin.id}
                            onMouseEnter={(e) => showHoverTooltip(e, row)}
                            onMouseLeave={() => setTooltip(null)}
                            style={{ left: `${pin.leftPct}%`, top: '6px' }}
                            className={`absolute z-20 -translate-x-1/2 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold shadow-xs ${
                              pin.isClosed
                                ? 'border-slate-300 bg-slate-100 text-slate-500'
                                : 'border-violet-300 bg-violet-50 text-violet-800'
                            }`}
                          >
                            ◆ {pin.columnLabel} · {pin.displayDate}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Instant Floating Hover Tooltip */}
      {tooltip ? (
        <div
          role="tooltip"
          onMouseEnter={() => setTooltip(tooltip)}
          onMouseLeave={() => setTooltip(null)}
          style={{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }}
          className="fixed z-50 w-[308px] rounded-xl border border-slate-200 bg-white/98 p-3.5 text-xs shadow-xl backdrop-blur-sm"
        >
          <p className="font-bold text-slate-900">{tooltip.row.title}</p>
          {tooltip.row.hotelName ? (
            <p className="text-[11px] font-medium text-slate-600">{tooltip.row.hotelName}</p>
          ) : null}
          {tooltip.row.periodText ? (
            <p className="mt-1 text-[11px] text-slate-500">{tooltip.row.periodText}</p>
          ) : null}

          <dl className="mt-2.5 space-y-1 border-t border-slate-100 pt-2 text-[11px]">
            {tooltip.bar ? (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Periode Jadwal</dt>
                <dd className="font-semibold text-slate-800">
                  {formatDisplayDate(tooltip.bar.startIso)} → {formatDisplayDate(tooltip.bar.endIso)}{' '}
                  ({tooltip.bar.durationDays} hari)
                </dd>
              </div>
            ) : null}

            {tooltip.row.amountFormatted ? (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Jumlah Tagihan</dt>
                <dd className="font-bold text-slate-900">{tooltip.row.amountFormatted}</dd>
              </div>
            ) : null}

            {tooltip.row.paymentStatus ? (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Status Pembayaran</dt>
                <dd
                  className={`font-semibold ${
                    tooltip.row.isPaid ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {tooltip.row.paymentStatus}
                </dd>
              </div>
            ) : null}

            {tooltip.row.isPaid && tooltip.row.bankName ? (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Bank Pembayaran</dt>
                <dd className="font-semibold text-emerald-800">{tooltip.row.bankName}</dd>
              </div>
            ) : null}

            {tooltip.row.isPaid && tooltip.row.paymentDateIso ? (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Tanggal Pembayaran</dt>
                <dd className="font-semibold text-slate-800">
                  {formatDisplayDate(tooltip.row.paymentDateIso)}
                </dd>
              </div>
            ) : null}

            {tooltip.row.isPaid && tooltip.row.paymentAmountFormatted ? (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Nominal Pembayaran</dt>
                <dd className="font-semibold text-slate-800">
                  {tooltip.row.paymentAmountFormatted}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
      ) : null}

      {/* Detail Modal */}
      {detailBundleAndRecord ? (
        <RecordDetailModal
          open
          onClose={() => setDetailTarget(null)}
          table={detailBundleAndRecord.bundle.table}
          columns={detailBundleAndRecord.bundle.columns}
          record={detailBundleAndRecord.record}
          canEdit={canEdit}
          deadlineSoonDays={deadlineSoonDays}
          onOpenEdit={(rec) =>
            setEditTarget({
              table: detailBundleAndRecord.bundle.table,
              columns: detailBundleAndRecord.bundle.columns,
              records: detailBundleAndRecord.bundle.records,
              record: rec,
            })
          }
          onRequestMarkPaid={(rec) =>
            setPayTarget({
              columns: detailBundleAndRecord.bundle.columns,
              records: detailBundleAndRecord.bundle.records,
              record: rec,
            })
          }
          onUpdated={handleRefreshAfterMutation}
        />
      ) : null}

      {/* Edit Modal */}
      {editTarget ? (
        <RecordFormModal
          open
          onClose={() => setEditTarget(null)}
          table={editTarget.table}
          columns={editTarget.columns}
          existingRecords={editTarget.records}
          editingRecord={editTarget.record}
          onSaved={handleRefreshAfterMutation}
        />
      ) : null}

      {/* Quick Payment Confirmation Modal */}
      {payTarget ? (
        <QuickPaymentModal
          open
          onClose={() => setPayTarget(null)}
          record={payTarget.record}
          columns={payTarget.columns}
          existingRecords={payTarget.records}
          onSaved={handleRefreshAfterMutation}
        />
      ) : null}
    </div>
  );
}
