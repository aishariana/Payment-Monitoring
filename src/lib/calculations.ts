import {
  COLUMN_TYPES,
  CYCLE_PRESETS,
  STATUS_PRESETS,
  type ColumnType,
  type MasterTable,
  type RecordItem,
  type TableColumn,
} from './types';

export const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  mei: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  aug: 8,
  agu: 8,
  agustus: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  okt: 10,
  oktober: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  des: 12,
  desember: 12,
  december: 12,
};

const DATE_PLACEHOLDERS = new Set([
  'dd/mm/yy',
  'dd/mm/yyyy',
  'mm/yy',
  'mm/yyyy',
  'yyyy-mm-dd',
  '-',
  'n/a',
  'na',
  'tbd',
  'none',
]);

export function isValidColumnType(t: string): t is ColumnType {
  return (COLUMN_TYPES as readonly string[]).includes(t);
}

export function isSustainableText(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return /^sustainable\b/i.test(raw.trim());
}

export function isDatePlaceholder(raw: string | null | undefined): boolean {
  if (!raw) return true;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return true;
  return DATE_PLACEHOLDERS.has(cleaned);
}

/**
 * Parses a calendar date into ISO YYYY-MM-DD (timezone-independent).
 * Supports Date instances, Excel serial numbers, ISO strings, DD/MM/YYYY, D Mon YYYY, etc.
 */
export function parseIsoDate(input: unknown): string | null {
  if (input === null || input === undefined) return null;

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    const y = input.getUTCFullYear();
    const m = input.getUTCMonth() + 1;
    const d = input.getUTCDate();
    return formatIsoParts(y, m, d);
  }

  if (typeof input === 'number' && Number.isFinite(input) && input > 20000 && input < 90000) {
    // Excel 1900 date serial number (accounting for 1900 leap-year bug)
    const utcDays = Math.floor(input - 25569);
    const dt = new Date(utcDays * 86400 * 1000);
    if (Number.isNaN(dt.getTime())) return null;
    return formatIsoParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  const raw = String(input).trim();
  if (!raw || isDatePlaceholder(raw) || isSustainableText(raw)) return null;

  // YYYY-MM-DD or YYYY/MM/DD (optionally with time)
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    return formatIsoParts(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // DD/MM/YYYY or DD-MM-YYYY (with 4-digit or 2-digit year)
  const dmyMatch = raw.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (dmyMatch) {
    let year = Number(dmyMatch[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    // Standard Indonesia / international DD/MM/YYYY; fallback if second > 12
    const day = second > 12 ? second : first;
    const month = second > 12 ? first : second;
    return formatIsoParts(year, month, day);
  }

  // D Mon YYYY or DD Month YYYY
  const dMonY = raw.match(/^(\d{1,2})[\s\-,.]+([A-Za-z]+)[\s\-,.]+(\d{2,4})$/);
  if (dMonY) {
    const day = Number(dMonY[1]);
    const month = MONTH_MAP[dMonY[2].toLowerCase()];
    let year = Number(dMonY[3]);
    if (year < 100) year += 2000;
    if (month) return formatIsoParts(year, month, day);
  }

  // Mon D, YYYY
  const monDY = raw.match(/^([A-Za-z]+)[\s]+(\d{1,2})[,\s]+(\d{4})$/);
  if (monDY) {
    const month = MONTH_MAP[monDY[1].toLowerCase()];
    const day = Number(monDY[2]);
    const year = Number(monDY[3]);
    if (month) return formatIsoParts(year, month, day);
  }

  return null;
}

function formatIsoParts(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function isoToUtcMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  return Math.round((isoToUtcMs(toIso) - isoToUtcMs(fromIso)) / 86400000);
}

export function getTodayIso(now: Date = new Date()): string {
  return formatIsoParts(now.getFullYear(), now.getMonth() + 1, now.getDate())!;
}

/**
 * Formats YYYY-MM-DD as "D Mon YYYY" (e.g. "1 Jan 2027").
 * Preserves Sustainable (...) text cleanly.
 */
export function formatDisplayDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  if (!trimmed) return '—';
  if (isSustainableText(trimmed)) return trimmed;
  const iso = parseIsoDate(trimmed);
  if (!iso) return trimmed;
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

export function formatShortDayMonth(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]}`;
}

/**
 * Parses Rupiah / numeric input cleanly into JS number.
 */
export function parseNumericValue(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  let s = String(raw).trim();
  if (!s) return null;
  s = s.replace(/^(rp\.?|idr)\s*/i, '').replace(/\s+/g, '');

  // Handle Indonesian format "15.000.000" or "15.000.000,50" vs US "15,000,000.50"
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasDot && hasComma) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      // Indonesian: 15.000.000,50
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // US: 15,000,000.50
      s = s.replace(/,/g, '');
    }
  } else if (hasDot) {
    // Thousands separator ONLY if valid Indonesian grouping (1-3 leading digits + groups of 3 digits),
    // NEVER strip decimal point on raw float strings like "699956505.504" (4+ leading digits)
    if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
      s = s.replace(/\./g, '');
    }
  } else if (hasComma) {
    if (/^-?\d{1,3}(,\d{3})+$/.test(s)) {
      s = s.replace(/,/g, '');
    } else {
      s = s.replace(',', '.');
    }
  }

  const num = Number(s);
  return Number.isFinite(num) ? num : null;
}

export function formatNumberId(raw: unknown): string {
  const num = parseNumericValue(raw);
  if (num === null) return raw ? String(raw) : '—';
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatCurrencyId(raw: unknown): string {
  const num = parseNumericValue(raw);
  if (num === null) return raw ? String(raw) : '—';
  const formatted = new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(Math.round(num));
  return `Rp ${formatted}`;
}

export function normalizeCycle(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = raw.trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase().replace(/[\s_-]+/g, '');
  if (lower === 'monthly' || lower === 'bulanan' || lower === 'month') return 'Monthly';
  if (
    lower === 'quarterly' ||
    lower === 'quaterly' ||
    lower === 'triwulan' ||
    lower === 'quarter' ||
    lower === 'kuartal'
  ) {
    return 'Quarterly';
  }
  if (lower === 'semiannual' || lower === 'semester' || lower === '6bulan' || lower === 'biannual') {
    return 'Semi-Annual';
  }
  if (lower === 'yearly' || lower === 'annual' || lower === 'tahunan' || lower === 'year') {
    return 'Yearly';
  }
  if (lower === 'onetime' || lower === 'sekali' || lower === 'once') {
    return 'One-Time';
  }
  const exact = CYCLE_PRESETS.find((c) => c.toLowerCase() === cleaned.toLowerCase());
  return exact ?? cleaned;
}

export function normalizeBoolean(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'boolean') return raw ? 'true' : 'false';
  const s = String(raw).trim().toLowerCase();
  if (['true', 'ya', 'yes', '1', 'y', 'aktif', 'checked'].includes(s)) return 'true';
  if (['false', 'tidak', 'no', '0', 'n', 'nonaktif', 'unchecked'].includes(s)) return 'false';
  return '';
}

export function formatBooleanId(raw: string | null | undefined): string {
  const norm = normalizeBoolean(raw);
  if (norm === 'true') return 'Ya';
  if (norm === 'false') return 'Tidak';
  return '—';
}

export function normalizeStatus(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (['sudah bayar', 'paid', 'lunas', 'terbayar', 'settled'].includes(lower)) {
    return 'Sudah Bayar';
  }
  if (['belum bayar', 'unpaid', 'belum lunas', 'outstanding', 'open'].includes(lower)) {
    return 'Belum Bayar';
  }
  const preset = STATUS_PRESETS.find((p) => p.toLowerCase() === lower);
  return preset ?? trimmed;
}

export function isPaidStatus(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const norm = normalizeStatus(raw).toLowerCase();
  return norm === 'sudah bayar' || norm === 'done';
}

export function isSafeUrlValue(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Tolerant value normalization for any of the 12 column types
 * (used on record save, import, and live column type change).
 */
export function normalizeValueForType(raw: unknown, colType: ColumnType): string | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date && Number.isNaN(raw.getTime())) return null;
  const str = String(raw).trim();
  if (!str || /^invalid date$/i.test(str) || /^#(value|ref|n\/a|div\/0|name|num)!?$/i.test(str)) {
    return null;
  }

  switch (colType) {
    case 'text':
    case 'textarea':
    case 'category':
      return str;
    case 'status':
      return normalizeStatus(str);
    case 'number':
    case 'currency': {
      const n = parseNumericValue(raw);
      return n === null ? str : String(n);
    }
    case 'date':
    case 'reminder_date': {
      if (isDatePlaceholder(str)) return null;
      const iso = parseIsoDate(raw);
      return iso ?? null;
    }
    case 'deadline_date': {
      if (isSustainableText(str)) return str;
      if (isDatePlaceholder(str)) return null;
      const iso = parseIsoDate(raw);
      return iso ?? null;
    }
    case 'cycle':
      return normalizeCycle(str);
    case 'boolean': {
      const b = normalizeBoolean(raw);
      return b || null;
    }
    case 'url': {
      return isSafeUrlValue(str) ? str : null;
    }
  }
}

export function formatValueForDisplay(raw: string | null | undefined, colType: ColumnType): string {
  if (raw === null || raw === undefined || raw.trim() === '') return '—';
  switch (colType) {
    case 'currency':
      return formatCurrencyId(raw);
    case 'number':
      return formatNumberId(raw);
    case 'date':
    case 'deadline_date':
    case 'reminder_date':
      return formatDisplayDate(raw);
    case 'boolean':
      return formatBooleanId(raw);
    case 'cycle':
      return normalizeCycle(raw) || '—';
    case 'status':
      return normalizeStatus(raw) || '—';
    default:
      return raw;
  }
}

export interface PaymentColumnRefs {
  statusCol: TableColumn | null;
  bankCol: TableColumn | null;
  amountCol: TableColumn | null;
  paymentAmountCol: TableColumn | null;
  paymentDateCol: TableColumn | null;
  hotelCol: TableColumn | null;
  periodCol: TableColumn | null;
  issueDateCol: TableColumn | null;
  dueDateCol: TableColumn | null;
}

export function isPaymentDateColumn(col: Pick<TableColumn, 'col_key' | 'label'>): boolean {
  return (
    /tanggal_pembayaran|tgl_pembayaran|payment_date/i.test(col.col_key) ||
    /(tanggal|tgl).*bayar|payment.*date/i.test(col.label)
  );
}

export function isPaymentAmountColumn(col: Pick<TableColumn, 'col_key' | 'label'>): boolean {
  return (
    /nominal_pembayaran|jumlah_pembayaran|paid_amount/i.test(col.col_key) ||
    /(nominal|jumlah).*bayar|paid.*amount/i.test(col.label)
  );
}

export function detectPaymentColumns(columns: TableColumn[]): PaymentColumnRefs {
  const byKey = (k: string) => columns.find((c) => c.col_key === k) ?? null;

  const statusCol =
    byKey('status_pembayaran') ??
    columns.find(
      (c) =>
        c.col_type === 'status' &&
        /status.*bayar|payment.*status|pembayaran/i.test(c.label)
    ) ??
    null;

  const bankCol =
    byKey('bank_pembayaran') ??
    columns.find((c) => /bank/i.test(c.col_key) || /\bbank\b/i.test(c.label)) ??
    null;

  const paymentAmountCol =
    columns.find((c) => c.col_type === 'currency' && isPaymentAmountColumn(c)) ?? null;

  const amountCol =
    byKey('jumlah_tagihan') ??
    columns.find((c) => c.col_type === 'currency' && !isPaymentAmountColumn(c)) ??
    columns.find((c) => c.col_type === 'currency') ??
    null;

  const paymentDateCol =
    columns.find((c) => c.col_type === 'date' && isPaymentDateColumn(c)) ?? null;

  const hotelCol =
    byKey('nama_hotel') ??
    columns.find((c) => /hotel/i.test(c.col_key) || /hotel/i.test(c.label)) ??
    null;

  const periodCol =
    byKey('periode_keterangan_tagihan') ??
    columns.find((c) => /periode|keterangan/i.test(c.col_key) || /periode|keterangan/i.test(c.label)) ??
    null;

  const issueDateCol =
    byKey('tanggal_terbit_invoice') ??
    columns.find((c) => c.col_type === 'date' && c.show_in_gantt && !isPaymentDateColumn(c)) ??
    columns.find((c) => c.col_type === 'date' && !isPaymentDateColumn(c)) ??
    null;

  const dueDateCol =
    byKey('due_date_invoice') ??
    columns.find((c) => c.col_type === 'deadline_date' && c.show_in_gantt) ??
    columns.find((c) => c.col_type === 'deadline_date') ??
    null;

  return {
    statusCol,
    bankCol,
    amountCol,
    paymentAmountCol,
    paymentDateCol,
    hotelCol,
    periodCol,
    issueDateCol,
    dueDateCol,
  };
}

/**
 * Resolves effective payment status for any record:
 * - Uses explicit Status Pembayaran column when present and populated.
 * - Falls back to inferring Sudah Bayar / Belum Bayar from Bank Pembayaran or Tanggal Pembayaran
 *   on tables imported without an explicit Status Pembayaran column (e.g. blank template imports).
 */
export function resolveRecordPaymentState(
  record: RecordItem,
  refs: PaymentColumnRefs
): {
  hasPaymentTracking: boolean;
  statusText: string | null;
  bankText: string | null;
  paymentDateIso: string | null;
  paymentAmount: number | null;
  isPaid: boolean;
} {
  const rawStatus = refs.statusCol
    ? normalizeStatus(record.values[refs.statusCol.id]?.value_text)
    : '';
  const bankText = refs.bankCol
    ? (record.values[refs.bankCol.id]?.value_text ?? '').trim() || null
    : null;
  const paymentDateIso = refs.paymentDateCol
    ? parseIsoDate(record.values[refs.paymentDateCol.id]?.value_text)
    : null;
  const paymentAmount = refs.paymentAmountCol
    ? parseNumericValue(record.values[refs.paymentAmountCol.id]?.value_text)
    : null;

  if (refs.statusCol && rawStatus) {
    return {
      hasPaymentTracking: Boolean(refs.bankCol),
      statusText: rawStatus,
      bankText,
      paymentDateIso,
      paymentAmount,
      isPaid: isPaidStatus(rawStatus),
    };
  }

  // Fallback when table tracks Bank / Tanggal Pembayaran without an explicit Status column
  if (refs.bankCol || refs.paymentDateCol) {
    const inferredPaid = Boolean(bankText || paymentDateIso);
    return {
      hasPaymentTracking: Boolean(refs.bankCol),
      statusText: inferredPaid ? 'Sudah Bayar' : 'Belum Bayar',
      bankText,
      paymentDateIso,
      paymentAmount,
      isPaid: inferredPaid,
    };
  }

  return {
    hasPaymentTracking: false,
    statusText: rawStatus || null,
    bankText,
    paymentDateIso,
    paymentAmount,
    isPaid: false,
  };
}

export interface PaymentValidationResult {
  valid: boolean;
  error?: string;
  normalizedValues: Record<string, { value_text: string | null; is_closed?: boolean }>;
}

/**
 * Enforces conditional payment rule:
 * - When Status Pembayaran = "Sudah Bayar" -> Bank Pembayaran is REQUIRED.
 * - When Status Pembayaran = "Belum Bayar" -> Bank Pembayaran is cleared for clean data.
 * Also validates strict http/https URLs for url columns.
 */
export function validateAndNormalizeRecordValues(
  columns: TableColumn[],
  rawValues: Record<string, { value_text?: string | null; is_closed?: boolean }>
): PaymentValidationResult {
  const normalized: Record<string, { value_text: string | null; is_closed?: boolean }> = {};

  for (const col of columns) {
    const entry = rawValues[col.id];
    const rawText = entry?.value_text ?? null;
    if (col.col_type === 'url' && rawText && rawText.trim() !== '' && !isSafeUrlValue(rawText)) {
      return {
        valid: false,
        error: `Kolom "${col.label}" harus berupa URL valid dengan protokol http:// atau https://.`,
        normalizedValues: normalized,
      };
    }
    normalized[col.id] = {
      value_text: normalizeValueForType(rawText, col.col_type),
      is_closed: Boolean(entry?.is_closed),
    };
  }

  const refs = detectPaymentColumns(columns);
  if (refs.statusCol && refs.bankCol) {
    const statusVal = normalizeStatus(normalized[refs.statusCol.id]?.value_text);
    const bankVal = (normalized[refs.bankCol.id]?.value_text ?? '').trim();

    if (statusVal === 'Sudah Bayar') {
      if (!bankVal) {
        return {
          valid: false,
          error: 'Bank Pembayaran wajib diisi ketika Status Pembayaran adalah "Sudah Bayar".',
          normalizedValues: normalized,
        };
      }
    } else if (statusVal === 'Belum Bayar') {
      normalized[refs.bankCol.id] = {
        value_text: null,
        is_closed: Boolean(normalized[refs.bankCol.id]?.is_closed),
      };
    }
  }

  return { valid: true, normalizedValues: normalized };
}

export type DueState = 'settled' | 'safe' | 'soon' | 'overdue' | 'sustainable' | 'incomplete';

export interface DueStatusEvaluation {
  state: DueState;
  diffDays: number | null;
  alertLabel: string | null;
}

export function evaluateDueStatus(params: {
  dueDateRaw: string | null | undefined;
  todayIso: string;
  deadlineSoonDays: number;
  isPaid: boolean;
  isClosed: boolean;
}): DueStatusEvaluation {
  const { dueDateRaw, todayIso, deadlineSoonDays, isPaid, isClosed } = params;

  // Paid or Closed records NEVER trigger Overdue / Soon alarms
  if (isPaid || isClosed) {
    return { state: 'settled', diffDays: null, alertLabel: null };
  }

  if (isSustainableText(dueDateRaw)) {
    return { state: 'sustainable', diffDays: null, alertLabel: null };
  }

  const dueIso = parseIsoDate(dueDateRaw);
  if (!dueIso) {
    return { state: 'incomplete', diffDays: null, alertLabel: null };
  }

  const diffDays = diffDaysIso(todayIso, dueIso);
  if (diffDays < 0) {
    return {
      state: 'overdue',
      diffDays,
      alertLabel: `Lewat ${Math.abs(diffDays)} hari`,
    };
  }
  if (diffDays === 0) {
    return {
      state: 'soon',
      diffDays: 0,
      alertLabel: 'Hari ini',
    };
  }
  if (diffDays <= deadlineSoonDays) {
    return {
      state: 'soon',
      diffDays,
      alertLabel: `${diffDays} hari lagi`,
    };
  }
  return {
    state: 'safe',
    diffDays,
    alertLabel: `${diffDays} hari lagi`,
  };
}

export interface StatusTone {
  bg: string;
  text: string;
  border: string;
}

export function getStatusTone(statusRaw: string | null | undefined, isOverdue = false): StatusTone {
  const s = normalizeStatus(statusRaw).toLowerCase();
  if (s === 'sudah bayar' || s === 'done' || s === 'active') {
    return {
      bg: 'bg-emerald-50',
      text: 'text-emerald-700',
      border: 'border-emerald-200',
    };
  }
  if (s === 'belum bayar') {
    if (isOverdue) {
      return {
        bg: 'bg-red-50',
        text: 'text-red-700',
        border: 'border-red-200',
      };
    }
    return {
      bg: 'bg-amber-50',
      text: 'text-amber-800',
      border: 'border-amber-200',
    };
  }
  if (s === 'in progress') {
    return { bg: 'bg-sky-50', text: 'text-sky-700', border: 'border-sky-200' };
  }
  if (s === 'pending' || s === 'on hold') {
    return { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' };
  }
  if (s === 'expired' || s === 'cancelled') {
    return { bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200' };
  }
  return { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200' };
}

// ============================================================
// GANTT TIMELINE ENGINE
// ============================================================

export interface GanttBar {
  id: string;
  lane: number; // 0 = active lane, 1 = closed stacked lane when overlapping
  label: string;
  startIso: string;
  endIso: string;
  durationDays: number;
  leftPct: number;
  widthPct: number;
  elapsedWidthPct: number; // elapsed portion up to Today (within bar width)
  clippedLeft: boolean;
  clippedRight: boolean;
  crossesToday: boolean;
  labelAtTodayPct: number | null; // percentage inside bar or timeline where label aligns right of Today
  state: DueState;
  isClosedBar: boolean;
  columnId: string | null;
  columnLabel: string;
}

export interface GanttPin {
  id: string;
  columnId: string;
  columnLabel: string;
  dateIso: string;
  displayDate: string;
  leftPct: number;
  isClosed: boolean;
}

export interface GanttRow {
  recordId: string;
  masterTableId: string;
  masterTableName: string;
  title: string;
  hotelName: string | null;
  periodText: string | null;
  amount: number | null;
  amountFormatted: string | null;
  paymentAmountFormatted: string | null;
  paymentDateIso: string | null;
  hasPaymentColumns: boolean;
  paymentStatus: string | null; // 'Belum Bayar' | 'Sudah Bayar' | other
  bankName: string | null;
  isPaid: boolean;
  isClosed: boolean;
  issueDateIso: string | null;
  dueDateIso: string | null;
  dueDateDisplay: string;
  dueEvaluation: DueStatusEvaluation;
  bars: GanttBar[];
  pins: GanttPin[];
  laneCount: number;
  rowHighlight: '' | 'orange' | 'blue';
  searchHaystack: string;
}

export interface GanttMonthBucket {
  year: number;
  month: number; // 1..12
  label: string;
  leftPct: number;
  widthPct: number;
  isCurrentMonth: boolean;
}

export interface GanttYearBucket {
  year: number;
  leftPct: number;
  widthPct: number;
}

export interface GanttSummary {
  totalItems: number;
  hasAmountColumn: boolean;
  totalUnpaidAmount: number;
  totalPaidAmount: number;
  countSafe: number;
  countSoon: number;
  countOverdue: number;
  countSettled: number;
  countIncomplete: number;
}

export interface GanttBuildResult {
  rangeStartIso: string;
  rangeEndIso: string;
  availableYears: number[];
  years: GanttYearBucket[];
  months: GanttMonthBucket[];
  todayIso: string;
  todayLabel: string;
  todayPct: number | null;
  rows: GanttRow[];
  summary: GanttSummary;
}

export interface GanttTableBundle {
  table: MasterTable;
  columns: TableColumn[];
  records: RecordItem[];
}

export function buildGanttData(params: {
  bundles: GanttTableBundle[];
  selectedYear: number | 'dynamic';
  todayIso?: string;
  deadlineSoonDays?: number;
}): GanttBuildResult {
  const todayIso = params.todayIso ?? getTodayIso();
  const deadlineSoonDays = params.deadlineSoonDays ?? 30;
  const [todayYear, todayMonth] = todayIso.split('-').map(Number);

  // Collect all dates to determine dynamic year range
  const observedYears = new Set<number>([todayYear]);

  for (const bundle of params.bundles) {
    const ganttCols = bundle.columns.filter(
      (c) =>
        c.show_in_gantt &&
        (c.col_type === 'date' || c.col_type === 'deadline_date' || c.col_type === 'reminder_date')
    );
    for (const rec of bundle.records) {
      for (const col of ganttCols) {
        const iso = parseIsoDate(rec.values[col.id]?.value_text);
        if (iso) {
          observedYears.add(Number(iso.slice(0, 4)));
        }
      }
    }
  }

  const availableYears = Array.from(observedYears).sort((a, b) => a - b);
  let minYear: number;
  let maxYear: number;

  if (params.selectedYear === 'dynamic') {
    minYear = Math.min(...availableYears, todayYear);
    maxYear = Math.max(...availableYears, todayYear);
    // Keep at least a pleasant 12-month span
    if (maxYear < minYear) maxYear = minYear;
  } else {
    minYear = params.selectedYear;
    maxYear = params.selectedYear;
  }

  const rangeStartIso = `${minYear}-01-01`;
  const rangeEndIso = `${maxYear}-12-31`;
  const rangeStartMs = isoToUtcMs(rangeStartIso);
  // Inclusive end of last day (add 1 day so Dec 31 fills full width)
  const rangeEndMs = isoToUtcMs(rangeEndIso) + 86400000;
  const totalMs = Math.max(86400000, rangeEndMs - rangeStartMs);

  const toPct = (ms: number) => ((ms - rangeStartMs) / totalMs) * 100;

  const years: GanttYearBucket[] = [];
  const months: GanttMonthBucket[] = [];

  for (let y = minYear; y <= maxYear; y++) {
    const yStart = Date.UTC(y, 0, 1);
    const yEnd = Date.UTC(y + 1, 0, 1);
    years.push({
      year: y,
      leftPct: toPct(yStart),
      widthPct: ((yEnd - yStart) / totalMs) * 100,
    });
    for (let m = 1; m <= 12; m++) {
      const mStart = Date.UTC(y, m - 1, 1);
      const mEnd = Date.UTC(y, m, 1);
      months.push({
        year: y,
        month: m,
        label: MONTHS_SHORT[m - 1],
        leftPct: toPct(mStart),
        widthPct: ((mEnd - mStart) / totalMs) * 100,
        isCurrentMonth: y === todayYear && m === todayMonth,
      });
    }
  }

  const todayMs = isoToUtcMs(todayIso);
  const todayPct =
    todayMs >= rangeStartMs && todayMs <= rangeEndMs ? toPct(todayMs) : null;

  const rows: GanttRow[] = [];
  const summary: GanttSummary = {
    totalItems: 0,
    hasAmountColumn: false,
    totalUnpaidAmount: 0,
    totalPaidAmount: 0,
    countSafe: 0,
    countSoon: 0,
    countOverdue: 0,
    countSettled: 0,
    countIncomplete: 0,
  };

  for (const bundle of params.bundles) {
    const refs = detectPaymentColumns(bundle.columns);
    if (refs.amountCol) summary.hasAmountColumn = true;

    const ganttDateCols = bundle.columns.filter(
      (c) =>
        c.show_in_gantt &&
        (c.col_type === 'date' || c.col_type === 'deadline_date') &&
        !isPaymentDateColumn(c)
    );
    const reminderCols = bundle.columns.filter(
      (c) => c.col_type === 'reminder_date' && c.show_in_gantt
    );

    // Pair start (date) + deadline_date when there is 1 start date & 1 deadline (e.g. Invoice / Work Plan)
    const startDateCols = ganttDateCols.filter((c) => c.col_type === 'date');
    const deadlineCols = ganttDateCols.filter((c) => c.col_type === 'deadline_date');
    const isPairedRange = startDateCols.length === 1 && deadlineCols.length === 1;

    for (const rec of bundle.records) {
      const payState = resolveRecordPaymentState(rec, refs);
      const statusText = payState.statusText;
      const bankText = payState.bankText;
      const paymentDateIso = payState.paymentDateIso;
      const paymentAmount = payState.paymentAmount;
      const isPaid = payState.isPaid;

      const hotelName = refs.hotelCol
        ? (rec.values[refs.hotelCol.id]?.value_text ?? '').trim() || null
        : null;
      const periodText = refs.periodCol
        ? (rec.values[refs.periodCol.id]?.value_text ?? '').trim() || null
        : null;
      const amount = refs.amountCol
        ? parseNumericValue(rec.values[refs.amountCol.id]?.value_text)
        : null;

      const isClosed = Boolean(rec.is_closed);

      const primaryDueCol = refs.dueDateCol ?? deadlineCols[0] ?? ganttDateCols[0] ?? null;
      const primaryDueRaw = primaryDueCol ? rec.values[primaryDueCol.id]?.value_text : null;
      const primaryDueColClosed = primaryDueCol
        ? Boolean(rec.values[primaryDueCol.id]?.is_closed)
        : false;
      const primaryIssueCol = refs.issueDateCol ?? startDateCols[0] ?? null;
      const primaryIssueIso = primaryIssueCol
        ? parseIsoDate(rec.values[primaryIssueCol.id]?.value_text)
        : null;
      const primaryDueIso = parseIsoDate(primaryDueRaw);

      const dueEvaluation = evaluateDueStatus({
        dueDateRaw: primaryDueRaw,
        todayIso,
        deadlineSoonDays,
        isPaid,
        isClosed: isClosed || primaryDueColClosed,
      });

      const rawBars: Omit<GanttBar, 'lane'>[] = [];

      const pushBar = (opt: {
        id: string;
        startIso: string;
        endIso: string;
        state: DueState;
        isClosedBar: boolean;
        label: string;
        columnId: string | null;
        columnLabel: string;
      }) => {
        const sMs = isoToUtcMs(opt.startIso);
        const eMsRaw = isoToUtcMs(opt.endIso);
        const orderedStartMs = Math.min(sMs, eMsRaw);
        const orderedEndMs = Math.max(sMs, eMsRaw) + 86400000; // inclusive end day
        const durationDays = Math.max(1, Math.round((orderedEndMs - orderedStartMs) / 86400000));

        // Skip bars completely outside selected year window
        if (orderedEndMs <= rangeStartMs || orderedStartMs >= rangeEndMs) {
          return;
        }

        const clippedLeft = orderedStartMs < rangeStartMs;
        const clippedRight = orderedEndMs > rangeEndMs;
        const clampedStart = Math.max(orderedStartMs, rangeStartMs);
        const clampedEnd = Math.min(orderedEndMs, rangeEndMs);

        const leftPct = toPct(clampedStart);
        const widthPct = Math.max(0.8, toPct(clampedEnd) - leftPct);

        // Elapsed progress overlay up to Today
        let elapsedWidthPct = 0;
        if (todayMs > clampedStart) {
          const elapsedEnd = Math.min(todayMs, clampedEnd);
          elapsedWidthPct = Math.max(0, ((elapsedEnd - clampedStart) / (clampedEnd - clampedStart)) * 100);
        }

        const crossesToday =
          todayPct !== null && leftPct <= todayPct && leftPct + widthPct >= todayPct;

        const labelAtTodayPct = crossesToday && todayPct !== null ? todayPct : null;

        rawBars.push({
          id: opt.id,
          label: opt.label,
          startIso: orderedStartMs === sMs ? opt.startIso : opt.endIso,
          endIso: orderedStartMs === sMs ? opt.endIso : opt.startIso,
          durationDays,
          leftPct,
          widthPct,
          elapsedWidthPct,
          clippedLeft,
          clippedRight,
          crossesToday,
          labelAtTodayPct,
          state: opt.state,
          isClosedBar: opt.isClosedBar,
          columnId: opt.columnId,
          columnLabel: opt.columnLabel,
        });
      };

      if (isPairedRange) {
        const startCol = startDateCols[0];
        const endCol = deadlineCols[0];
        const startIso = parseIsoDate(rec.values[startCol.id]?.value_text);
        const endRaw = rec.values[endCol.id]?.value_text;
        const endIso = parseIsoDate(endRaw);
        const barClosed =
          isClosed ||
          Boolean(rec.values[endCol.id]?.is_closed) ||
          Boolean(rec.values[startCol.id]?.is_closed);

        const barEval = evaluateDueStatus({
          dueDateRaw: endRaw,
          todayIso,
          deadlineSoonDays,
          isPaid,
          isClosed: barClosed,
        });

        const settledLabel = isPaid
          ? bankText
            ? `Sudah Bayar · ${bankText}`
            : paymentDateIso
              ? `Sudah Bayar · ${formatDisplayDate(paymentDateIso)}`
              : 'Sudah Bayar'
          : barClosed
            ? 'Closed'
            : barEval.alertLabel
              ? `${formatDisplayDate(endIso)} (${barEval.alertLabel})`
              : formatDisplayDate(endIso);

        if (startIso && endIso) {
          pushBar({
            id: `${rec.id}-${startCol.id}-${endCol.id}`,
            startIso,
            endIso,
            state: barEval.state,
            isClosedBar: barClosed || isPaid,
            label: settledLabel,
            columnId: endCol.id,
            columnLabel: `${startCol.label} → ${endCol.label}`,
          });
        } else if (startIso && !endIso && isPaid && paymentDateIso) {
          // Paid invoice without Due Date -> span Tanggal Terbit -> Tanggal Pembayaran cleanly!
          pushBar({
            id: `${rec.id}-${startCol.id}-paid`,
            startIso,
            endIso: paymentDateIso,
            state: 'settled',
            isClosedBar: true,
            label: settledLabel,
            columnId: startCol.id,
            columnLabel: `${startCol.label} → Tanggal Pembayaran`,
          });
        } else if (endIso) {
          pushBar({
            id: `${rec.id}-${endCol.id}`,
            startIso: rangeStartIso,
            endIso,
            state: barEval.state,
            isClosedBar: barClosed || isPaid,
            label: settledLabel,
            columnId: endCol.id,
            columnLabel: endCol.label,
          });
        } else if (startIso) {
          pushBar({
            id: `${rec.id}-${startCol.id}`,
            startIso,
            endIso: startIso,
            state: isPaid || barClosed ? 'settled' : 'incomplete',
            isClosedBar: barClosed || isPaid,
            label: isPaid
              ? settledLabel
              : barClosed
                ? 'Closed'
                : `${startCol.label}: ${formatDisplayDate(startIso)}`,
            columnId: startCol.id,
            columnLabel: startCol.label,
          });
        } else if (isPaid && paymentDateIso) {
          pushBar({
            id: `${rec.id}-paid-only`,
            startIso: paymentDateIso,
            endIso: paymentDateIso,
            state: 'settled',
            isClosedBar: true,
            label: settledLabel,
            columnId: null,
            columnLabel: 'Tanggal Pembayaran',
          });
        }
      } else {
        // Multi-column or single deadline table: create one bar per populated gantt date column
        for (const col of ganttDateCols) {
          const valRaw = rec.values[col.id]?.value_text;
          const iso = parseIsoDate(valRaw);
          if (!iso) continue;
          const colClosed = isClosed || Boolean(rec.values[col.id]?.is_closed);
          const colEval = evaluateDueStatus({
            dueDateRaw: valRaw,
            todayIso,
            deadlineSoonDays,
            isPaid,
            isClosed: colClosed,
          });
          const barLabel = colClosed
            ? `${col.label} · Closed`
            : isPaid
              ? bankText
                ? `${col.label} · Sudah Bayar (${bankText})`
                : `${col.label} · Sudah Bayar`
              : `${col.label} · ${formatDisplayDate(iso)}`;

          pushBar({
            id: `${rec.id}-${col.id}`,
            startIso: rangeStartIso,
            endIso: iso,
            state: colEval.state,
            isClosedBar: colClosed || isPaid,
            label: barLabel,
            columnId: col.id,
            columnLabel: col.label,
          });
        }
      }

      // Separate active vs closed bars into 2 stacked lanes when both exist or overlap on same date
      const hasActive = rawBars.some((b) => !b.isClosedBar);
      const hasClosed = rawBars.some((b) => b.isClosedBar);
      const splitLanes = hasActive && hasClosed;

      const bars: GanttBar[] = rawBars.map((b) => ({
        ...b,
        lane: splitLanes && b.isClosedBar ? 1 : 0,
      }));
      const laneCount = splitLanes ? 2 : 1;

      // Reminder flag pins
      const pins: GanttPin[] = [];
      for (const rCol of reminderCols) {
        const iso = parseIsoDate(rec.values[rCol.id]?.value_text);
        if (!iso) continue;
        const pMs = isoToUtcMs(iso);
        if (pMs < rangeStartMs || pMs > rangeEndMs) continue;
        pins.push({
          id: `${rec.id}-pin-${rCol.id}`,
          columnId: rCol.id,
          columnLabel: rCol.label,
          dateIso: iso,
          displayDate: formatDisplayDate(iso),
          leftPct: toPct(pMs),
          isClosed: isClosed || Boolean(rec.values[rCol.id]?.is_closed),
        });
      }

      // Accumulate summary metrics
      summary.totalItems += 1;
      if (amount !== null) {
        if (isPaid || isClosed) {
          summary.totalPaidAmount += amount;
        } else {
          summary.totalUnpaidAmount += amount;
        }
      }

      switch (dueEvaluation.state) {
        case 'settled':
          summary.countSettled += 1;
          break;
        case 'overdue':
          summary.countOverdue += 1;
          break;
        case 'soon':
          summary.countSoon += 1;
          break;
        case 'safe':
        case 'sustainable':
          summary.countSafe += 1;
          break;
        case 'incomplete':
          summary.countIncomplete += 1;
          break;
      }

      const searchParts = [
        rec.title,
        hotelName ?? '',
        periodText ?? '',
        bankText ?? '',
        statusText ?? '',
        bundle.table.name,
        ...Object.values(rec.values).map((v) => v.value_text ?? ''),
      ];

      rows.push({
        recordId: rec.id,
        masterTableId: bundle.table.id,
        masterTableName: bundle.table.name,
        title: rec.title,
        hotelName,
        periodText,
        amount,
        amountFormatted: amount !== null ? formatCurrencyId(amount) : null,
        paymentAmountFormatted:
          paymentAmount !== null ? formatCurrencyId(paymentAmount) : null,
        paymentDateIso,
        hasPaymentColumns: payState.hasPaymentTracking,
        paymentStatus: statusText,
        bankName: bankText,
        isPaid,
        isClosed,
        issueDateIso: primaryIssueIso,
        dueDateIso: primaryDueIso,
        dueDateDisplay: formatDisplayDate(primaryDueRaw),
        dueEvaluation,
        bars,
        pins,
        laneCount,
        rowHighlight: rec.row_highlight,
        searchHaystack: searchParts.join(' ').toLowerCase(),
      });
    }
  }

  return {
    rangeStartIso,
    rangeEndIso,
    availableYears,
    years,
    months,
    todayIso,
    todayLabel: `Today · ${formatShortDayMonth(todayIso)}`,
    todayPct,
    rows,
    summary,
  };
}
