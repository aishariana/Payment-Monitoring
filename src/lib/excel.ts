import ExcelJS from 'exceljs';
import {
  detectPaymentColumns,
  formatDisplayDate,
  formatValueForDisplay,
  isDatePlaceholder,
  isSustainableText,
  normalizeBoolean,
  normalizeCycle,
  normalizeStatus,
  normalizeValueForType,
  parseIsoDate,
  parseNumericValue,
} from './calculations';
import { normalizeSlug, sanitizeSpreadsheetCell } from './security';
import type {
  ColumnType,
  MasterTable,
  RecordItem,
  RowHighlight,
  TableColumn,
} from './types';

const NUMBERING_HEADERS = new Set(['no', 'no.', '#', 'nomor', 'no urut', 'no. urut']);

const SYNONYM_MAP: Record<string, string[]> = {
  __primary__: [
    'nama entitas',
    'entitas',
    'entity',
    'nama customer',
    'customer',
    'nama pelanggan',
    'pelanggan',
    'nama klien',
    'klien',
    'client',
    'nama perusahaan',
    'perusahaan',
    'company',
    'nama item',
    'item',
    'nama proyek',
    'proyek',
    'project',
    'nama kontrak',
    'kontrak',
    'nama vendor',
  ],
  nama_hotel: [
    'nama hotel',
    'hotel',
    'properti',
    'property',
    'unit hotel',
    'nama properti',
    'unit bisnis',
    'unit',
  ],
  periode_keterangan_tagihan: [
    'periode / keterangan tagihan',
    'periode/keterangan tagihan',
    'periode keterangan tagihan',
    'keterangan transaksi',
    'uraian transaksi',
    'deskripsi transaksi',
    'periode tagihan',
    'keterangan tagihan',
    'periode',
    'keterangan',
    'uraian',
    'deskripsi',
    'description',
    'transaksi',
  ],
  tanggal_terbit_invoice: [
    'tanggal terbit invoice',
    'tgl terbit invoice',
    'tgl terbit',
    'tanggal terbit',
    'tanggal invoice',
    'tgl invoice',
    'invoice date',
    'issue date',
    'tanggal tagihan',
    'tgl tagihan',
    'tanggal transaksi',
    'tgl transaksi',
    'tanggal',
    'tgl',
  ],
  due_date_invoice: [
    'due date invoice',
    'due date',
    'jatuh tempo',
    'tanggal jatuh tempo',
    'tgl jatuh tempo',
    'due',
    'deadline',
  ],
  jumlah_tagihan: [
    'jumlah tagihan',
    'nominal tagihan',
    'total tagihan',
    'nilai tagihan',
    'tagihan',
    'jumlah',
    'nominal',
    'amount',
    'total',
    'biaya',
  ],
  status_pembayaran: [
    'status pembayaran',
    'status bayar',
    'payment status',
    'status',
  ],
  bank_pembayaran: [
    'bank pembayaran',
    'pembayaran ke bank',
    'pembayaran ke bank apa',
    'nama bank',
    'bank',
    'rekening bank',
    'bank / rekening',
  ],
};

const KNOWN_HEADER_KEYWORDS = new Set([
  ...Object.values(SYNONYM_MAP).flat(),
  ...NUMBERING_HEADERS,
  'nominal pembayaran',
  'tanggal pembayaran',
  'tgl pembayaran',
  'pembayaran',
  'pic',
  'kategori',
  'catatan',
  'vendor',
  'vendor / provider',
  'provider',
  'periode / siklus',
  'siklus',
  'monthly',
  'quarterly',
  'quaterly',
  'yearly',
  'semi-annual',
  'one-time',
  'last update',
  'tanggal mulai',
  'target selesai',
  'anggaran',
]);

function cleanHeaderText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as { richText?: Array<{ text: string }>; result?: unknown; text?: string };
    if (Array.isArray(obj.richText)) {
      return cleanHeaderText(obj.richText.map((r) => r.text).join(''));
    }
    if (obj.text !== undefined) return cleanHeaderText(obj.text);
    if (obj.result !== undefined) return cleanHeaderText(obj.result);
  }
  return String(raw)
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractRawCellValue(cell: ExcelJS.Cell): unknown {
  const val = cell.value;
  if (val === null || val === undefined) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val;
  }
  if (typeof val === 'object') {
    const obj = val as {
      richText?: Array<{ text: string }>;
      result?: unknown;
      text?: string;
      hyperlink?: string;
      error?: string;
    };
    if (obj.error !== undefined) return null;
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((r) => r.text).join('').trim();
    }
    if (obj.hyperlink && obj.text) return obj.hyperlink;
    if (obj.result !== undefined) {
      if (obj.result instanceof Date && Number.isNaN(obj.result.getTime())) return null;
      if (typeof obj.result === 'object' && obj.result !== null && 'error' in (obj.result as Record<string, unknown>)) {
        return null;
      }
      return obj.result;
    }
    if (obj.text !== undefined) return obj.text;
    return null;
  }
  return val;
}

function extractFillArgb(cell: ExcelJS.Cell): string | undefined {
  const fill = cell.fill;
  if (fill && fill.type === 'pattern' && fill.pattern && fill.pattern !== 'none') {
    const fg = fill.fgColor as { argb?: string } | undefined;
    const bg = fill.bgColor as { argb?: string } | undefined;
    return fg?.argb || bg?.argb;
  }
  return undefined;
}

function classifyRgbHighlight(argb: string | undefined): RowHighlight {
  if (!argb) return '';
  const hex = argb.replace(/^#/, '').trim();
  const rgbHex = hex.length === 8 ? hex.slice(2) : hex.length === 6 ? hex : '';
  if (rgbHex.length !== 6) return '';
  const r = parseInt(rgbHex.slice(0, 2), 16);
  const g = parseInt(rgbHex.slice(2, 4), 16);
  const b = parseInt(rgbHex.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '';

  // Skip near-white or grey fills
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC - minC < 24) return '';

  // Orange / Amber / Yellow warm highlight detection (e.g. #FFFF00, #FFD8A8, #FFEDD5)
  if (r >= 200 && g >= 100 && g <= 255 && b <= 185 && r - b >= 55 && r >= g) {
    return 'orange';
  }
  // Blue / Sky fill detection
  if (b >= 175 && r <= 215 && b - r >= 25) {
    return 'blue';
  }
  return '';
}

function detectRowHighlight(row: ExcelJS.Row, colCount: number): RowHighlight {
  let sawBlue = false;
  for (let c = 1; c <= colCount; c++) {
    const detected = classifyRgbHighlight(extractFillArgb(row.getCell(c)));
    if (detected === 'orange') return 'orange';
    if (detected === 'blue') sawBlue = true;
  }
  return sawBlue ? 'blue' : '';
}

function isTruthyCheckCell(val: unknown): boolean {
  if (val === true) return true;
  if (val === false || val === null || val === undefined) return false;
  const s = String(val).trim().toLowerCase();
  return ['true', '1', 'yes', 'ya', 'x', '✓', '✔', 'v'].includes(s);
}

function isBooleanLikeCell(val: unknown): boolean {
  if (typeof val === 'boolean') return true;
  if (val === null || val === undefined || String(val).trim() === '') return true;
  const s = String(val).trim().toLowerCase();
  return ['true', 'false', '1', '0', 'yes', 'no', 'ya', 'tidak', 'x', '✓', '✔'].includes(s);
}

function isNonEmptyCellValue(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (v instanceof Date) return !Number.isNaN(v.getTime());
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'boolean') return true;
  return String(v).trim() !== '';
}

function colLetterToNumber(letters: string): number {
  let num = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    num = num * 26 + (upper.charCodeAt(i) - 64);
  }
  return num;
}

interface MergeRect {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

function parseMergeRects(worksheet: ExcelJS.Worksheet): MergeRect[] {
  const mergedRanges: string[] = Array.isArray(
    (worksheet.model as { merges?: string[] } | undefined)?.merges
  )
    ? ((worksheet.model as { merges?: string[] }).merges ?? [])
    : [];
  const rects: MergeRect[] = [];
  for (const range of mergedRanges) {
    const m = range.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
    if (!m) continue;
    rects.push({
      c1: colLetterToNumber(m[1]),
      r1: Number(m[2]),
      c2: colLetterToNumber(m[3]),
      r2: Number(m[4]),
    });
  }
  return rects;
}

export interface DetectedImportColumn {
  sourceIndex: number;
  header: string;
  skipped: boolean;
  skipReason?: string;
  target: 'primary' | 'existing' | 'create' | 'skip';
  existingColumnId?: string;
  existingColumnLabel?: string;
  inferredType: ColumnType;
  isBooleanGroup?: boolean;
  subColumns?: Array<{ colIndex: number; subLabel: string }>;
  singleColIndex?: number;
}

export interface ParsedImportRow {
  rowNumber: number;
  title: string;
  rowHighlight: RowHighlight;
  valuesByLogicalIndex: Record<number, string | null>;
  autoDerivedStatus?: 'Sudah Bayar' | 'Belum Bayar' | null;
}

export interface ExcelParseResult {
  sheetName: string;
  headerRowCount: 1 | 2;
  columns: DetectedImportColumn[];
  rows: ParsedImportRow[];
  warnings: string[];
  autoDerivePaymentStatus: boolean;
}

export function inferColumnTypeFromHeaderAndSamples(
  header: string,
  samples: Array<string | null>
): ColumnType {
  const h = header.toLowerCase();
  if (/due\s*date|jatuh\s*tempo|deadline|target\s*selesai|end\s*of\s*contract/.test(h)) {
    return 'deadline_date';
  }
  if (/reminder|pengingat|berikutnya|upcoming/.test(h)) {
    return 'reminder_date';
  }
  if (/tanggal|tgl|date|terbit|mulai|update/.test(h)) {
    return 'date';
  }
  if (/jumlah|nominal|biaya|anggaran|tagihan|amount|cost|price|nilai|rp\b/.test(h)) {
    return 'currency';
  }
  if (/status/.test(h)) {
    return 'status';
  }
  if (/siklus|cycle|frekuensi/.test(h)) {
    return 'cycle';
  }
  if (/bank|hotel|kategori|category|vendor|provider|properti/.test(h)) {
    return 'category';
  }
  if (/url|link|tautan|website/.test(h)) {
    return 'url';
  }
  if (/catatan|notes|deskripsi|uraian|keterangan/.test(h)) {
    return 'textarea';
  }

  const nonEmpty = samples.filter((s): s is string => Boolean(s && s.trim()));
  if (nonEmpty.length > 0) {
    if (nonEmpty.every((s) => /^https?:\/\//i.test(s))) return 'url';
    if (nonEmpty.every((s) => normalizeBoolean(s) !== '')) return 'boolean';
    if (nonEmpty.every((s) => parseIsoDate(s) !== null || isSustainableText(s))) {
      return nonEmpty.some((s) => isSustainableText(s)) ? 'deadline_date' : 'date';
    }
    if (nonEmpty.every((s) => /^rp/i.test(s) && parseNumericValue(s) !== null)) {
      return 'currency';
    }
    if (nonEmpty.every((s) => parseNumericValue(s) !== null)) {
      return 'number';
    }
  }
  return 'text';
}

function disambiguateDuplicateHeaders(rawSpecs: Array<{ header: string; isBooleanGroup: boolean; subColumns?: Array<{ colIndex: number; subLabel: string }>; singleColIndex?: number }>) {
  // Contextual disambiguation when real-world tables have duplicate sub-headers (e.g., "Tanggal" in Invoice section AND "Tanggal" after "Bank"/"Nominal" in Payment section)
  let sawBankOrPaymentSection = false;
  const seenCounts = new Map<string, number>();

  for (const spec of rawSpecs) {
    const lower = spec.header.toLowerCase().trim();
    if (/^bank\b|pembayaran/.test(lower)) {
      sawBankOrPaymentSection = true;
    }

    const prevCount = seenCounts.get(lower) ?? 0;
    if (sawBankOrPaymentSection) {
      if ((lower === 'tanggal' || lower === 'tgl' || lower === 'date') && prevCount >= 1) {
        spec.header = 'Tanggal Pembayaran';
      } else if (lower === 'nominal' || (lower === 'jumlah' && prevCount >= 1)) {
        spec.header = 'Nominal Pembayaran';
      } else if (prevCount >= 1) {
        spec.header = `${spec.header} Pembayaran`;
      }
    } else if (prevCount >= 1) {
      spec.header = `${spec.header} (${prevCount + 1})`;
    }

    seenCounts.set(lower, prevCount + 1);
  }
}

function matchHeaderToExistingColumn(
  header: string,
  table: MasterTable,
  columns: TableColumn[],
  alreadyAssignedColIds: Set<string>,
  primaryAssigned: boolean
): { target: 'primary' | 'existing' | 'create'; column?: TableColumn } {
  const norm = header.toLowerCase().trim();
  const normKey = normalizeSlug(header);

  // 1. Exact match with table primary_col_label or common primary synonyms
  if (!primaryAssigned) {
    const primaryNorm = table.primary_col_label.toLowerCase().trim();
    if (norm === primaryNorm || SYNONYM_MAP.__primary__.includes(norm)) {
      return { target: 'primary' };
    }
  }

  // 2. Exact label or col_key match with existing columns
  for (const col of columns) {
    if (alreadyAssignedColIds.has(col.id)) continue;
    if (col.label.toLowerCase().trim() === norm || col.col_key === normKey) {
      return { target: 'existing', column: col };
    }
  }

  // 3. Synonym map match against existing table col_keys
  for (const [colKey, synonyms] of Object.entries(SYNONYM_MAP)) {
    if (colKey === '__primary__') continue;
    if (synonyms.includes(norm)) {
      const col = columns.find((c) => c.col_key === colKey && !alreadyAssignedColIds.has(c.id));
      if (col) {
        return { target: 'existing', column: col };
      }
    }
  }

  return { target: 'create' };
}

function rowLooksLikeHeader(values: unknown[]): {
  nonEmptyCount: number;
  keywordHits: number;
  hasRealDateOrLargeNumber: boolean;
} {
  let nonEmptyCount = 0;
  let keywordHits = 0;
  let hasRealDateOrLargeNumber = false;

  for (const v of values) {
    if (!isNonEmptyCellValue(v)) continue;
    nonEmptyCount += 1;
    if (v instanceof Date) {
      hasRealDateOrLargeNumber = true;
      continue;
    }
    if (typeof v === 'number') {
      hasRealDateOrLargeNumber = true;
      continue;
    }
    const text = cleanHeaderText(v);
    if (!text) continue;
    if (parseIsoDate(text) !== null) {
      hasRealDateOrLargeNumber = true;
      continue;
    }
    const num = parseNumericValue(text);
    if (num !== null && /^\s*(rp\.?\s*)?[\d.,]+\s*$/i.test(text)) {
      hasRealDateOrLargeNumber = true;
      continue;
    }
    const lower = text.toLowerCase();
    if (KNOWN_HEADER_KEYWORDS.has(lower)) {
      keywordHits += 1;
    }
  }

  return { nonEmptyCount, keywordHits, hasRealDateOrLargeNumber };
}

/**
 * Shared finalization pipeline from raw logical columns + raw rows -> mapped columns,
 * normalized values, auto-skipped numbering columns, and auto-derived Payment Status.
 */
function finalizeParsedImport(params: {
  sheetName: string;
  headerRowCount: 1 | 2;
  rawColSpecs: Array<{
    header: string;
    isBooleanGroup: boolean;
    subColumns?: Array<{ colIndex: number; subLabel: string }>;
    singleColIndex?: number;
  }>;
  rawRowData: Array<{
    rowNumber: number;
    rowHighlight: RowHighlight;
    values: Record<number, unknown>;
  }>;
  table: MasterTable;
  existingColumns: TableColumn[];
  extraWarnings?: string[];
}): ExcelParseResult {
  const { sheetName, headerRowCount, rawColSpecs, rawRowData, table, existingColumns } = params;

  disambiguateDuplicateHeaders(rawColSpecs);

  const tableHasNoColumn = existingColumns.some((c) =>
    NUMBERING_HEADERS.has(c.label.toLowerCase().trim())
  );

  const warnings: string[] = [...(params.extraWarnings ?? [])];
  const assignedColIds = new Set<string>();
  let primaryIndex: number | null = null;

  const detectedColumns: DetectedImportColumn[] = rawColSpecs.map((spec, idx) => {
    const lower = spec.header.toLowerCase().trim();

    if (NUMBERING_HEADERS.has(lower) && !tableHasNoColumn) {
      return {
        sourceIndex: idx,
        header: spec.header,
        skipped: true,
        skipReason: 'Kolom penomoran dilewati otomatis',
        target: 'skip',
        inferredType: 'number',
        isBooleanGroup: spec.isBooleanGroup,
        subColumns: spec.subColumns,
        singleColIndex: spec.singleColIndex,
      };
    }

    const sampleStrings = rawRowData.slice(0, 25).map((r) => {
      const v = r.values[idx];
      if (v === null || v === undefined) return null;
      if (v instanceof Date) return parseIsoDate(v);
      return String(v).trim();
    });

    const match = matchHeaderToExistingColumn(
      spec.header,
      table,
      existingColumns,
      assignedColIds,
      primaryIndex !== null
    );

    if (match.target === 'primary') {
      primaryIndex = idx;
      return {
        sourceIndex: idx,
        header: spec.header,
        skipped: false,
        target: 'primary',
        inferredType: 'text',
        isBooleanGroup: spec.isBooleanGroup,
        subColumns: spec.subColumns,
        singleColIndex: spec.singleColIndex,
      };
    }

    if (match.target === 'existing' && match.column) {
      assignedColIds.add(match.column.id);
      return {
        sourceIndex: idx,
        header: spec.header,
        skipped: false,
        target: 'existing',
        existingColumnId: match.column.id,
        existingColumnLabel: match.column.label,
        inferredType: match.column.col_type,
        isBooleanGroup: spec.isBooleanGroup,
        subColumns: spec.subColumns,
        singleColIndex: spec.singleColIndex,
      };
    }

    const inferredType: ColumnType = spec.isBooleanGroup
      ? 'cycle'
      : inferColumnTypeFromHeaderAndSamples(spec.header, sampleStrings);

    return {
      sourceIndex: idx,
      header: spec.header,
      skipped: false,
      target: 'create',
      inferredType,
      isBooleanGroup: spec.isBooleanGroup,
      subColumns: spec.subColumns,
      singleColIndex: spec.singleColIndex,
    };
  });

  if (primaryIndex === null) {
    const firstValid = detectedColumns.find((c) => !c.skipped);
    if (firstValid) {
      firstValid.target = 'primary';
      primaryIndex = firstValid.sourceIndex;
    } else {
      throw new Error('Tidak ditemukan kolom yang valid untuk diimpor.');
    }
  }

  // Detect whether we should auto-derive Status Pembayaran from Bank Pembayaran
  const paymentRefs = detectPaymentColumns(existingColumns);
  const excelMappedStatus = paymentRefs.statusCol
    ? detectedColumns.some((c) => c.existingColumnId === paymentRefs.statusCol?.id)
    : false;
  const bankDetectedCol = paymentRefs.bankCol
    ? detectedColumns.find((c) => c.existingColumnId === paymentRefs.bankCol?.id) ?? null
    : null;
  const autoDerivePaymentStatus = Boolean(
    paymentRefs.statusCol && paymentRefs.bankCol && !excelMappedStatus && bankDetectedCol
  );

  const parsedRows: ParsedImportRow[] = [];
  for (const rawRow of rawRowData) {
    const rawPrimary = rawRow.values[primaryIndex];
    const title =
      rawPrimary === null || rawPrimary === undefined ? '' : cleanHeaderText(rawPrimary);
    if (!title) {
      warnings.push(`Baris ${rawRow.rowNumber} dilewati karena nilai kolom utama kosong.`);
      continue;
    }

    const normalizedVals: Record<number, string | null> = {};
    for (const col of detectedColumns) {
      if (col.skipped || col.target === 'primary') continue;
      const cellRaw = rawRow.values[col.sourceIndex];
      if (cellRaw === null || cellRaw === undefined) {
        normalizedVals[col.sourceIndex] = null;
        continue;
      }

      if (
        (col.inferredType === 'date' ||
          col.inferredType === 'deadline_date' ||
          col.inferredType === 'reminder_date') &&
        typeof cellRaw === 'string' &&
        isDatePlaceholder(cellRaw)
      ) {
        normalizedVals[col.sourceIndex] = null;
        continue;
      }

      if (
        col.inferredType === 'deadline_date' &&
        typeof cellRaw === 'string' &&
        isSustainableText(cellRaw)
      ) {
        normalizedVals[col.sourceIndex] = cellRaw.trim();
        continue;
      }

      if (col.inferredType === 'status') {
        normalizedVals[col.sourceIndex] = normalizeStatus(String(cellRaw));
        continue;
      }

      if (col.inferredType === 'cycle') {
        normalizedVals[col.sourceIndex] = normalizeCycle(String(cellRaw));
        continue;
      }

      normalizedVals[col.sourceIndex] = normalizeValueForType(cellRaw, col.inferredType);
    }

    let autoDerivedStatus: 'Sudah Bayar' | 'Belum Bayar' | null = null;
    if (autoDerivePaymentStatus && bankDetectedCol) {
      const bankVal = (normalizedVals[bankDetectedCol.sourceIndex] ?? '').trim();
      autoDerivedStatus = bankVal ? 'Sudah Bayar' : 'Belum Bayar';
    }

    parsedRows.push({
      rowNumber: rawRow.rowNumber,
      title,
      rowHighlight: rawRow.rowHighlight,
      valuesByLogicalIndex: normalizedVals,
      autoDerivedStatus,
    });
  }

  return {
    sheetName,
    headerRowCount,
    columns: detectedColumns,
    rows: parsedRows,
    warnings,
    autoDerivePaymentStatus,
  };
}

/**
 * Parses an uploaded .xlsx buffer cleanly supporting:
 * - Leading title/blank rows before headers
 * - Inconsistent 1-row & 2-row headers (partial vertical merges, partial horizontal merges, blank Row 1 cells above Row 2 headers)
 * - Duplicate sub-headers disambiguated by section context ("Tanggal" -> "Tanggal Pembayaran", "Nominal" -> "Nominal Pembayaran")
 * - TRUE/FALSE boolean groups normalizing Quaterly -> Quarterly
 * - Inconsistent vertical merges in DATA rows (collapses empty continuation rows, coalesces split values, avoids ghost duplicates!)
 * - Auto-skipping numbering columns (No / No. / #)
 * - Detecting Orange/Amber/Yellow and Blue row highlights
 * - Auto-deriving Status Pembayaran from Bank Pembayaran when Excel omits a status column
 */
export async function parseExcelBuffer(
  buffer: ArrayBuffer | Uint8Array | Buffer,
  table: MasterTable,
  existingColumns: TableColumn[]
): Promise<ExcelParseResult> {
  const workbook = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await workbook.xlsx.load(buffer as any);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new Error('File Excel tidak memiliki sheet.');
  }

  const rowCount = worksheet.rowCount;
  const colCount = worksheet.columnCount;
  if (rowCount < 2 || colCount < 1) {
    throw new Error('File Excel kosong atau tidak memiliki baris data.');
  }

  const mergeRects = parseMergeRects(worksheet);

  // Quick lookup for merge rect covering (r, c)
  const mergeAt = (r: number, c: number): MergeRect | undefined =>
    mergeRects.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);

  // Detect actual headerStartRow (skip blank/title rows in top 10 rows)
  let headerStartRow = 1;
  for (let r = 1; r <= Math.min(rowCount - 1, 10); r++) {
    const row = worksheet.getRow(r);
    const vals: unknown[] = [];
    for (let c = 1; c <= colCount; c++) {
      const m = mergeAt(r, c);
      if (m && (m.r1 !== r || m.c1 !== c)) continue;
      vals.push(extractRawCellValue(row.getCell(c)));
    }
    const info = rowLooksLikeHeader(vals);
    if (info.nonEmptyCount >= 2 || info.keywordHits >= 1) {
      headerStartRow = r;
      break;
    }
  }

  const h1Row = worksheet.getRow(headerStartRow);
  const h2Row = headerStartRow + 1 <= rowCount ? worksheet.getRow(headerStartRow + 1) : null;

  // Check merges on headerStartRow
  const row1ParentByCol = new Map<
    number,
    { parentLabel: string; groupStart: number; groupEnd: number }
  >();
  let hasRow1HorizontalMerge = false;
  let hasRow1VerticalMerge = false;

  for (const m of mergeRects) {
    if (m.r1 === headerStartRow && m.r2 === headerStartRow && m.c2 > m.c1) {
      hasRow1HorizontalMerge = true;
      const parentLabel = cleanHeaderText(extractRawCellValue(h1Row.getCell(m.c1)));
      for (let c = m.c1; c <= m.c2; c++) {
        row1ParentByCol.set(c, { parentLabel, groupStart: m.c1, groupEnd: m.c2 });
      }
    } else if (m.r1 === headerStartRow && m.r2 === headerStartRow + 1 && m.c1 === m.c2) {
      hasRow1VerticalMerge = true;
    }
  }

  // Also detect inconsistent 2-row header where some cols only have text on row h2 and NO dates/numbers
  let hasImplicitTwoRowHeader = false;
  if (h2Row && headerStartRow + 2 <= rowCount) {
    let row1BlanksWithRow2Text = 0;
    const h2Vals: unknown[] = [];
    for (let c = 1; c <= colCount; c++) {
      const m = mergeAt(headerStartRow + 1, c);
      const isVerticalSlave = m && m.r1 === headerStartRow && m.r2 >= headerStartRow + 1;
      const v1 = cleanHeaderText(extractRawCellValue(h1Row.getCell(c)));
      const v2Raw = isVerticalSlave ? null : extractRawCellValue(h2Row.getCell(c));
      const v2 = cleanHeaderText(v2Raw);
      if (v2Raw !== null) h2Vals.push(v2Raw);
      if (!v1 && v2) row1BlanksWithRow2Text += 1;
    }
    const h2Info = rowLooksLikeHeader(h2Vals);
    if (
      !h2Info.hasRealDateOrLargeNumber &&
      (row1BlanksWithRow2Text >= 2 || (row1BlanksWithRow2Text >= 1 && h2Info.keywordHits >= 1))
    ) {
      hasImplicitTwoRowHeader = true;
    }
  }

  const headerRowCount: 1 | 2 =
    h2Row && (hasRow1HorizontalMerge || hasRow1VerticalMerge || hasImplicitTwoRowHeader) ? 2 : 1;
  const dataStartRow = headerStartRow + headerRowCount;

  // Build logical column specifications
  interface RawColSpec {
    header: string;
    isBooleanGroup: boolean;
    subColumns?: Array<{ colIndex: number; subLabel: string }>;
    singleColIndex?: number;
  }

  const rawColSpecs: RawColSpec[] = [];
  const consumedCols = new Set<number>();

  for (let c = 1; c <= colCount; c++) {
    if (consumedCols.has(c)) continue;

    if (headerRowCount === 2 && h2Row) {
      const parentInfo = row1ParentByCol.get(c);
      if (parentInfo && parentInfo.groupStart === c) {
        const subCols: Array<{ colIndex: number; subLabel: string }> = [];
        for (let sc = parentInfo.groupStart; sc <= parentInfo.groupEnd; sc++) {
          consumedCols.add(sc);
          const subLabel = cleanHeaderText(extractRawCellValue(h2Row.getCell(sc)));
          subCols.push({ colIndex: sc, subLabel });
        }

        // Check whether data cells in this group are TRUE/FALSE checkboxes
        let nonEmptySampleCount = 0;
        let allBooleanLike = true;
        for (let r = dataStartRow; r <= Math.min(rowCount, dataStartRow + 25); r++) {
          const dataRow = worksheet.getRow(r);
          for (const sc of subCols) {
            const v = extractRawCellValue(dataRow.getCell(sc.colIndex));
            if (v !== null && v !== undefined && String(v).trim() !== '') {
              nonEmptySampleCount += 1;
              if (!isBooleanLikeCell(v)) allBooleanLike = false;
            }
          }
        }

        if (allBooleanLike && nonEmptySampleCount > 0 && parentInfo.parentLabel) {
          rawColSpecs.push({
            header: parentInfo.parentLabel,
            isBooleanGroup: true,
            subColumns: subCols,
          });
        } else {
          for (const sc of subCols) {
            const combined = sc.subLabel
              ? parentInfo.parentLabel &&
                !sc.subLabel.toLowerCase().includes(parentInfo.parentLabel.toLowerCase())
                ? `${parentInfo.parentLabel} - ${sc.subLabel}`
                : sc.subLabel
              : parentInfo.parentLabel;
            if (combined) {
              rawColSpecs.push({
                header: combined,
                isBooleanGroup: false,
                singleColIndex: sc.colIndex,
              });
            }
          }
        }
        continue;
      }

      consumedCols.add(c);
      const m2 = mergeAt(headerStartRow + 1, c);
      const isVerticalMergedFromH1 = m2 && m2.r1 === headerStartRow && m2.r2 >= headerStartRow + 1;
      const h1 = cleanHeaderText(extractRawCellValue(h1Row.getCell(c)));
      const h2 = isVerticalMergedFromH1
        ? ''
        : cleanHeaderText(extractRawCellValue(h2Row.getCell(c)));
      const header = h1 && h2 && h1.toLowerCase() !== h2.toLowerCase() ? `${h1} - ${h2}` : h1 || h2;
      if (header) {
        rawColSpecs.push({ header, isBooleanGroup: false, singleColIndex: c });
      }
    } else {
      consumedCols.add(c);
      const header = cleanHeaderText(extractRawCellValue(h1Row.getCell(c)));
      if (header) {
        rawColSpecs.push({ header, isBooleanGroup: false, singleColIndex: c });
      }
    }
  }

  // Determine which logical column holds the primary entity so vertical-merge collapsing tracks record blocks cleanly
  let preliminaryPrimaryIdx = rawColSpecs.findIndex((s) => {
    const l = s.header.toLowerCase().trim();
    return (
      l === table.primary_col_label.toLowerCase().trim() ||
      SYNONYM_MAP.__primary__.includes(l)
    );
  });
  if (preliminaryPrimaryIdx < 0) {
    preliminaryPrimaryIdx = rawColSpecs.findIndex(
      (s) => !NUMBERING_HEADERS.has(s.header.toLowerCase().trim())
    );
  }
  const primaryExcelCol =
    preliminaryPrimaryIdx >= 0 ? rawColSpecs[preliminaryPrimaryIdx]?.singleColIndex : undefined;

  // Read data rows while intelligently handling inconsistent vertical merges:
  // - Track slave cells (r > merge.r1) so ExcelJS's repeated master value never creates duplicate rows!
  // - Within a vertically merged record block (e.g. B4:B8 merged while F4 has value and F5..F8 are empty):
  //   * Completely empty continuation rows -> skipped cleanly!
  //   * Continuation rows filling an empty cell of the parent row -> coalesced into the parent row!
  //   * Continuation rows with a distinct new value in an already-filled column -> emitted as a valid sub-row inheriting merged master values!
  const rawRowData: Array<{
    rowNumber: number;
    rowHighlight: RowHighlight;
    values: Record<number, unknown>;
  }> = [];

  let activeBlockEndRow = -1;
  let activeBlockBaseIdx = -1;
  let mergedContinuationSkipped = 0;

  for (let r = dataStartRow; r <= rowCount; r++) {
    const row = worksheet.getRow(r);
    const values: Record<number, unknown> = {};
    const isSlaveByLogicalIdx: Record<number, boolean> = {};
    let hasAnyOwnValue = false;
    let hasAnyValueAtAll = false;

    rawColSpecs.forEach((spec, idx) => {
      if (spec.isBooleanGroup && spec.subColumns) {
        const picked: string[] = [];
        let allSubSlave = true;
        for (const sc of spec.subColumns) {
          const m = mergeAt(r, sc.colIndex);
          const isSlave = Boolean(m && r > m.r1);
          if (!isSlave) allSubSlave = false;
          const val = extractRawCellValue(row.getCell(sc.colIndex));
          if (isTruthyCheckCell(val)) {
            const normalizedCycle = normalizeCycle(sc.subLabel);
            picked.push(normalizedCycle || sc.subLabel);
          }
        }
        const joined = picked.length > 0 ? picked.join(', ') : null;
        values[idx] = joined;
        isSlaveByLogicalIdx[idx] = allSubSlave;
        if (joined) {
          hasAnyValueAtAll = true;
          if (!allSubSlave) hasAnyOwnValue = true;
        }
      } else if (spec.singleColIndex !== undefined) {
        const m = mergeAt(r, spec.singleColIndex);
        const isSlave = Boolean(m && r > m.r1);
        isSlaveByLogicalIdx[idx] = isSlave;
        const rawVal = extractRawCellValue(row.getCell(spec.singleColIndex));
        values[idx] = rawVal;
        if (isNonEmptyCellValue(rawVal)) {
          hasAnyValueAtAll = true;
          if (!isSlave) hasAnyOwnValue = true;
        }
      }
    });

    if (!hasAnyValueAtAll) continue;

    // Check if primary column starts a vertical merge block spanning multiple rows
    const primaryMerge = primaryExcelCol ? mergeAt(r, primaryExcelCol) : undefined;
    const isInsideActiveVerticalBlock =
      r <= activeBlockEndRow &&
      activeBlockBaseIdx >= 0 &&
      (primaryMerge ? r > primaryMerge.r1 : isSlaveByLogicalIdx[preliminaryPrimaryIdx]);

    if (isInsideActiveVerticalBlock) {
      if (!hasAnyOwnValue) {
        // Pure empty continuation row inside vertical merge -> skip silently!
        mergedContinuationSkipped += 1;
        continue;
      }

      const baseRow = rawRowData[activeBlockBaseIdx];
      // Check if every own non-empty cell on this continuation row fills an EMPTY slot on baseRow
      let conflictsWithBase = false;
      for (const [idxStr, val] of Object.entries(values)) {
        const idx = Number(idxStr);
        if (isSlaveByLogicalIdx[idx] || !isNonEmptyCellValue(val)) continue;
        if (isNonEmptyCellValue(baseRow.values[idx])) {
          conflictsWithBase = true;
          break;
        }
      }

      if (!conflictsWithBase) {
        // Coalesce split cells from inconsistent vertical placement into the parent record!
        for (const [idxStr, val] of Object.entries(values)) {
          const idx = Number(idxStr);
          if (isSlaveByLogicalIdx[idx] || !isNonEmptyCellValue(val)) continue;
          baseRow.values[idx] = val;
        }
        const hl = detectRowHighlight(row, colCount);
        if (hl === 'orange' || (hl === 'blue' && !baseRow.rowHighlight)) {
          baseRow.rowHighlight = hl;
        }
        continue;
      }

      // Otherwise this continuation row is a real multi-item sub-row -> emit inheriting merged master cells
      rawRowData.push({
        rowNumber: r,
        rowHighlight: detectRowHighlight(row, colCount) || baseRow.rowHighlight,
        values,
      });
      continue;
    }

    // Start of a normal row (or the first row of a new vertical merge block)
    const pushedIdx = rawRowData.length;
    rawRowData.push({
      rowNumber: r,
      rowHighlight: detectRowHighlight(row, colCount),
      values,
    });

    // Determine end row of vertical merge block (check primary col or any merged col starting at r)
    let blockEnd = r;
    if (primaryMerge && primaryMerge.r1 === r && primaryMerge.r2 > r) {
      blockEnd = primaryMerge.r2;
    } else {
      for (const spec of rawColSpecs) {
        if (spec.singleColIndex === undefined) continue;
        const m = mergeAt(r, spec.singleColIndex);
        if (m && m.r1 === r && m.r2 > blockEnd) {
          blockEnd = m.r2;
        }
      }
    }

    if (blockEnd > r) {
      activeBlockEndRow = blockEnd;
      activeBlockBaseIdx = pushedIdx;
    } else {
      activeBlockEndRow = -1;
      activeBlockBaseIdx = -1;
    }
  }

  const extraWarnings: string[] = [];
  if (mergedContinuationSkipped > 0) {
    extraWarnings.push(
      `${mergedContinuationSkipped} baris kosong hasil merge vertikal otomatis digabungkan.`
    );
  }

  return finalizeParsedImport({
    sheetName: worksheet.name,
    headerRowCount,
    rawColSpecs,
    rawRowData,
    table,
    existingColumns,
    extraWarnings,
  });
}

/**
 * Parses messy tab-separated text copied directly from Excel (Ctrl+C -> Ctrl+V),
 * supporting inconsistent 2-row headers, blank trailing rows, and duplicate sub-headers!
 */
export function parsePastedExcelText(
  rawText: string,
  table: MasterTable,
  existingColumns: TableColumn[]
): ExcelParseResult {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');

  const grid: string[][] = [];
  let maxCols = 0;

  for (const line of lines) {
    const cells = line.split('\t').map((c) => c.trim());
    if (cells.every((c) => c === '')) continue;
    maxCols = Math.max(maxCols, cells.length);
    grid.push(cells);
  }

  if (grid.length < 2 || maxCols < 1) {
    throw new Error('Data yang ditempel kosong atau hanya berisi 1 baris.');
  }

  // Pad rows to uniform width
  for (const row of grid) {
    while (row.length < maxCols) row.push('');
  }

  const row1 = grid[0];
  const row2 = grid[1];

  // Detect 2-row header if row 2 has text headers where row 1 is blank & row 2 has no dates/numbers
  let row1BlanksWithRow2Text = 0;
  for (let c = 0; c < maxCols; c++) {
    if (!row1[c] && row2[c]) row1BlanksWithRow2Text += 1;
  }
  const r2Info = rowLooksLikeHeader(row2);
  const headerRowCount: 1 | 2 =
    grid.length >= 3 &&
    !r2Info.hasRealDateOrLargeNumber &&
    (row1BlanksWithRow2Text >= 2 || (row1BlanksWithRow2Text >= 1 && r2Info.keywordHits >= 1))
      ? 2
      : 1;

  const rawColSpecs: Array<{
    header: string;
    isBooleanGroup: boolean;
    singleColIndex?: number;
  }> = [];

  for (let c = 0; c < maxCols; c++) {
    const h1 = cleanHeaderText(row1[c]);
    const h2 = headerRowCount === 2 ? cleanHeaderText(row2[c]) : '';
    const header = h1 && h2 && h1.toLowerCase() !== h2.toLowerCase() ? `${h1} - ${h2}` : h1 || h2;
    if (header) {
      rawColSpecs.push({ header, isBooleanGroup: false, singleColIndex: c });
    }
  }

  const rawRowData: Array<{
    rowNumber: number;
    rowHighlight: RowHighlight;
    values: Record<number, unknown>;
  }> = [];

  for (let r = headerRowCount; r < grid.length; r++) {
    const cells = grid[r];
    const values: Record<number, unknown> = {};
    let hasAny = false;
    rawColSpecs.forEach((spec, idx) => {
      const val = spec.singleColIndex !== undefined ? cells[spec.singleColIndex] : '';
      if (val) hasAny = true;
      values[idx] = val || null;
    });
    if (!hasAny) continue;
    rawRowData.push({
      rowNumber: r + 1,
      rowHighlight: '',
      values,
    });
  }

  return finalizeParsedImport({
    sheetName: 'Paste Excel',
    headerRowCount,
    rawColSpecs,
    rawRowData,
    table,
    existingColumns,
  });
}

// ============================================================
// EXPORT .XLSX (SINGLE-SHEET & MULTI-SHEET)
// ============================================================

export interface ExportTablePayload {
  table: MasterTable;
  columns: TableColumn[];
  records: RecordItem[];
}

function makeSafeSheetName(name: string, usedNames: Set<string>): string {
  const cleaned = name.replace(/[\\/*?:[\]]/g, ' ').replace(/\s+/g, ' ').trim() || 'Sheet';
  let candidate = cleaned.slice(0, 31);
  let i = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${i++})`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

export async function generateExcelWorkbook(
  bundles: ExportTablePayload[]
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Payment Monitoring — InJourney Hospitality';
  workbook.created = new Date();

  const usedNames = new Set<string>();

  for (const bundle of bundles) {
    const sheetName = makeSafeSheetName(bundle.table.name, usedNames);
    const sheet = workbook.addWorksheet(sheetName, {
      views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }],
    });

    const visibleColumns = bundle.columns.filter((c) => c.is_visible);
    const headers = [
      bundle.table.primary_col_label,
      ...visibleColumns.map((c) => c.label),
      'Status Project',
    ];

    const headerRow = sheet.addRow(headers);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FF0F172A' }, size: 11 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    });

    for (const rec of bundle.records) {
      const rowValues: Array<string | number | Date | null> = [
        sanitizeSpreadsheetCell(rec.title),
      ];

      for (const col of visibleColumns) {
        const raw = rec.values[col.id]?.value_text ?? null;
        if (raw === null || raw === '') {
          rowValues.push('');
          continue;
        }
        if (col.col_type === 'currency' || col.col_type === 'number') {
          const num = parseNumericValue(raw);
          rowValues.push(num !== null ? num : sanitizeSpreadsheetCell(raw));
        } else if (
          col.col_type === 'date' ||
          col.col_type === 'deadline_date' ||
          col.col_type === 'reminder_date'
        ) {
          if (isSustainableText(raw)) {
            rowValues.push(sanitizeSpreadsheetCell(raw));
          } else {
            const iso = parseIsoDate(raw);
            if (iso) {
              const [y, m, d] = iso.split('-').map(Number);
              rowValues.push(new Date(Date.UTC(y, m - 1, d)));
            } else {
              rowValues.push(sanitizeSpreadsheetCell(raw));
            }
          }
        } else if (col.col_type === 'boolean') {
          rowValues.push(formatValueForDisplay(raw, 'boolean'));
        } else {
          rowValues.push(sanitizeSpreadsheetCell(raw));
        }
      }

      rowValues.push(
        rec.is_closed
          ? `Closed${rec.closed_date ? ` (${formatDisplayDate(rec.closed_date)})` : ''}`
          : 'Aktif'
      );

      const added = sheet.addRow(rowValues);
      added.height = 20;

      visibleColumns.forEach((col, i) => {
        const cell = added.getCell(i + 2);
        if (col.col_type === 'currency' && typeof cell.value === 'number') {
          cell.numFmt = '"Rp" #,##0';
        } else if (col.col_type === 'number' && typeof cell.value === 'number') {
          cell.numFmt = '#,##0.##';
        } else if (cell.value instanceof Date) {
          cell.numFmt = 'd mmm yyyy';
        }
      });

      if (rec.row_highlight === 'orange' || rec.row_highlight === 'blue') {
        const argb = rec.row_highlight === 'orange' ? 'FFFFEDD5' : 'FFE0F2FE';
        added.eachCell((cell) => {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb },
          };
        });
      }
    }

    sheet.columns.forEach((col, i) => {
      const headerLen = (headers[i] ?? '').length;
      let maxLen = Math.max(14, headerLen + 4);
      col.eachCell?.({ includeEmpty: false }, (cell) => {
        const txt = cell.value instanceof Date ? '17 Dec 2026' : String(cell.value ?? '');
        maxLen = Math.max(maxLen, Math.min(48, txt.length + 3));
      });
      col.width = maxLen;
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

// ============================================================
// EXPORT .CSV (UTF-8 BOM + FORMULA INJECTION PROTECTION)
// ============================================================

function escapeCsvField(raw: string): string {
  const safe = sanitizeSpreadsheetCell(raw);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function generateCsvWithBom(bundle: ExportTablePayload): string {
  const visibleColumns = bundle.columns.filter((c) => c.is_visible);
  const headerLine = [
    bundle.table.primary_col_label,
    ...visibleColumns.map((c) => c.label),
    'Status Project',
  ]
    .map(escapeCsvField)
    .join(',');

  const dataLines = bundle.records.map((rec) => {
    const cells: string[] = [rec.title];
    for (const col of visibleColumns) {
      const val = rec.values[col.id]?.value_text ?? '';
      if (!val) {
        cells.push('');
      } else {
        cells.push(formatValueForDisplay(val, col.col_type));
      }
    }
    cells.push(rec.is_closed ? 'Closed' : 'Aktif');
    return cells.map(escapeCsvField).join(',');
  });

  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}
