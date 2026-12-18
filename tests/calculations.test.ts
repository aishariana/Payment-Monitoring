import { describe, expect, it } from 'vitest';
import {
  buildGanttData,
  evaluateDueStatus,
  formatCurrencyId,
  formatDisplayDate,
  formatNumberId,
  formatValueForDisplay,
  normalizeValueForType,
  validateAndNormalizeRecordValues,
} from '@/lib/calculations';
import type { MasterTable, RecordItem, TableColumn } from '@/lib/types';

function makeCol(partial: Partial<TableColumn> & Pick<TableColumn, 'id' | 'col_key' | 'label' | 'col_type'>): TableColumn {
  return {
    master_table_id: 't1',
    sort_order: 0,
    is_visible: true,
    show_in_gantt: false,
    is_core: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...partial,
  };
}

describe('lib/calculations — 12 column types & formatting', () => {
  it('normalizes and formats all 12 column types cleanly', () => {
    expect(normalizeValueForType('  Halo  ', 'text')).toBe('Halo');
    expect(normalizeValueForType('Baris 1\nBaris 2', 'textarea')).toBe('Baris 1\nBaris 2');
    expect(normalizeValueForType('Merusaka Nusa Dua', 'category')).toBe('Merusaka Nusa Dua');
    expect(normalizeValueForType('paid', 'status')).toBe('Sudah Bayar');
    expect(normalizeValueForType('unpaid', 'status')).toBe('Belum Bayar');

    expect(normalizeValueForType('1.250', 'number')).toBe('1250');
    expect(formatNumberId('1250')).toBe('1.250');

    expect(normalizeValueForType('Rp 15.000.000', 'currency')).toBe('15000000');
    expect(formatCurrencyId('15000000')).toBe('Rp 15.000.000');
    // Raw JS float strings with 3 decimal digits must NEVER lose their decimal point
    expect(normalizeValueForType('699956505.504', 'currency')).toBe('699956505.504');
    expect(formatCurrencyId('699956505.504')).toBe('Rp 699.956.506');
    expect(normalizeValueForType(new Date('invalid'), 'deadline_date')).toBeNull();
    expect(normalizeValueForType('Invalid Date', 'deadline_date')).toBeNull();

    expect(normalizeValueForType('17/12/2026', 'date')).toBe('2026-12-17');
    expect(formatDisplayDate('2026-12-17')).toBe('17 Dec 2026');
    expect(normalizeValueForType('DD/MM/YY', 'date')).toBeNull();
    expect(normalizeValueForType('MM/YY', 'deadline_date')).toBeNull();

    expect(normalizeValueForType('Sustainable (Ongoing)', 'deadline_date')).toBe(
      'Sustainable (Ongoing)'
    );
    expect(formatDisplayDate('Sustainable (Ongoing)')).toBe('Sustainable (Ongoing)');

    expect(normalizeValueForType('1 Jan 2027', 'reminder_date')).toBe('2027-01-01');
    expect(formatDisplayDate('2027-01-01')).toBe('1 Jan 2027');

    // Cycle typo tolerance: Quaterly -> Quarterly
    expect(normalizeValueForType('Quaterly', 'cycle')).toBe('Quarterly');
    expect(normalizeValueForType('Monthly', 'cycle')).toBe('Monthly');

    expect(normalizeValueForType('Ya', 'boolean')).toBe('true');
    expect(formatValueForDisplay('true', 'boolean')).toBe('Ya');
    expect(formatValueForDisplay('false', 'boolean')).toBe('Tidak');

    // URL strict http/https validation
    expect(normalizeValueForType('https://injourneyhospitality.com', 'url')).toBe(
      'https://injourneyhospitality.com'
    );
    expect(normalizeValueForType('javascript:alert(1)', 'url')).toBeNull();
  });

  it('enforces conditional Bank Pembayaran requirement when Status Pembayaran = Sudah Bayar', () => {
    const statusCol = makeCol({
      id: 'c-status',
      col_key: 'status_pembayaran',
      label: 'Status Pembayaran',
      col_type: 'status',
    });
    const bankCol = makeCol({
      id: 'c-bank',
      col_key: 'bank_pembayaran',
      label: 'Bank Pembayaran',
      col_type: 'category',
    });
    const urlCol = makeCol({
      id: 'c-url',
      col_key: 'tautan',
      label: 'Tautan',
      col_type: 'url',
    });

    // Rejects Sudah Bayar without Bank
    const missingBank = validateAndNormalizeRecordValues([statusCol, bankCol], {
      'c-status': { value_text: 'Sudah Bayar' },
      'c-bank': { value_text: '' },
    });
    expect(missingBank.valid).toBe(false);
    expect(missingBank.error).toMatch(/Bank Pembayaran wajib diisi/i);

    // Accepts Sudah Bayar with Bank
    const withBank = validateAndNormalizeRecordValues([statusCol, bankCol], {
      'c-status': { value_text: 'Sudah Bayar' },
      'c-bank': { value_text: 'Bank Mandiri' },
    });
    expect(withBank.valid).toBe(true);
    expect(withBank.normalizedValues['c-bank'].value_text).toBe('Bank Mandiri');

    // Clears Bank when Belum Bayar
    const unpaidClearsBank = validateAndNormalizeRecordValues([statusCol, bankCol], {
      'c-status': { value_text: 'Belum Bayar' },
      'c-bank': { value_text: 'Bank Mandiri' },
    });
    expect(unpaidClearsBank.valid).toBe(true);
    expect(unpaidClearsBank.normalizedValues['c-bank'].value_text).toBeNull();

    // Rejects unsafe javascript: URL
    const unsafeUrl = validateAndNormalizeRecordValues([urlCol], {
      'c-url': { value_text: 'javascript:alert(1)' },
    });
    expect(unsafeUrl.valid).toBe(false);
  });

  it('suppresses overdue/soon alerts when Sudah Bayar or Closed', () => {
    const overdueUnpaid = evaluateDueStatus({
      dueDateRaw: '2026-12-01',
      todayIso: '2026-12-17',
      deadlineSoonDays: 30,
      isPaid: false,
      isClosed: false,
    });
    expect(overdueUnpaid.state).toBe('overdue');
    expect(overdueUnpaid.alertLabel).toBe('Lewat 16 hari');

    const overduePaid = evaluateDueStatus({
      dueDateRaw: '2026-12-01',
      todayIso: '2026-12-17',
      deadlineSoonDays: 30,
      isPaid: true,
      isClosed: false,
    });
    expect(overduePaid.state).toBe('settled');
    expect(overduePaid.alertLabel).toBeNull();

    const soonClosed = evaluateDueStatus({
      dueDateRaw: '2026-12-25',
      todayIso: '2026-12-17',
      deadlineSoonDays: 30,
      isPaid: false,
      isClosed: true,
    });
    expect(soonClosed.state).toBe('settled');
    expect(soonClosed.alertLabel).toBeNull();
  });
});

describe('lib/calculations — Gantt Timeline Engine', () => {
  const table: MasterTable = {
    id: 't1',
    slug: 'tagihan_invoice_hotel',
    name: 'Tagihan & Invoice Hotel',
    description: '',
    primary_col_label: 'Nama Entitas',
    sort_order: 0,
    is_default: true,
    is_demo: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  it('builds Tanggal Terbit -> Due Date bars, clips across years, aligns label at Today, and sums paid vs unpaid', () => {
    const cols: TableColumn[] = [
      makeCol({ id: 'c-hotel', col_key: 'nama_hotel', label: 'Nama Hotel', col_type: 'category' }),
      makeCol({ id: 'c-issue', col_key: 'tanggal_terbit_invoice', label: 'Tanggal Terbit Invoice', col_type: 'date', show_in_gantt: true }),
      makeCol({ id: 'c-due', col_key: 'due_date_invoice', label: 'Due Date Invoice', col_type: 'deadline_date', show_in_gantt: true }),
      makeCol({ id: 'c-amt', col_key: 'jumlah_tagihan', label: 'Jumlah Tagihan', col_type: 'currency' }),
      makeCol({ id: 'c-status', col_key: 'status_pembayaran', label: 'Status Pembayaran', col_type: 'status' }),
      makeCol({ id: 'c-bank', col_key: 'bank_pembayaran', label: 'Bank Pembayaran', col_type: 'category' }),
      makeCol({ id: 'c-rem', col_key: 'upcoming', label: 'Upcoming Payment', col_type: 'reminder_date', show_in_gantt: true }),
    ];

    const records: RecordItem[] = [
      {
        id: 'r1',
        master_table_id: 't1',
        title: 'PT HIN',
        row_highlight: '',
        is_closed: false,
        closed_date: null,
        closed_note: '',
        sort_order: 0,
        is_demo: false,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
        values: {
          'c-hotel': { value_text: 'Merusaka Nusa Dua', is_closed: false },
          'c-issue': { value_text: '2026-11-15', is_closed: false },
          'c-due': { value_text: '2027-01-15', is_closed: false },
          'c-amt': { value_text: '50000000', is_closed: false },
          'c-status': { value_text: 'Belum Bayar', is_closed: false },
          'c-rem': { value_text: '2026-12-28', is_closed: false },
        },
      },
      {
        id: 'r2',
        master_table_id: 't1',
        title: 'PT ITDC',
        row_highlight: '',
        is_closed: false,
        closed_date: null,
        closed_note: '',
        sort_order: 1,
        is_demo: false,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
        values: {
          'c-hotel': { value_text: 'Truntum Kuta', is_closed: false },
          'c-issue': { value_text: '2026-10-01', is_closed: false },
          'c-due': { value_text: '2026-11-01', is_closed: false },
          'c-amt': { value_text: '25000000', is_closed: false },
          'c-status': { value_text: 'Sudah Bayar', is_closed: false },
          'c-bank': { value_text: 'Bank Mandiri', is_closed: false },
        },
      },
    ];

    // Restrict to year 2026 to verify cross-year clipping & Today alignment
    const result = buildGanttData({
      bundles: [{ table, columns: cols, records }],
      selectedYear: 2026,
      todayIso: '2026-12-17',
      deadlineSoonDays: 30,
    });

    expect(result.todayLabel).toBe('Today · 17 Dec');
    expect(result.summary.totalUnpaidAmount).toBe(50000000);
    expect(result.summary.totalPaidAmount).toBe(25000000);
    expect(result.summary.countSoon).toBe(1);
    expect(result.summary.countSettled).toBe(1);

    const unpaidRow = result.rows.find((r) => r.recordId === 'r1')!;
    expect(unpaidRow.bars).toHaveLength(1);
    expect(unpaidRow.bars[0].clippedRight).toBe(true);
    expect(unpaidRow.bars[0].crossesToday).toBe(true);
    expect(unpaidRow.bars[0].labelAtTodayPct).not.toBeNull();
    expect(unpaidRow.pins).toHaveLength(1);
    expect(unpaidRow.pins[0].columnLabel).toBe('Upcoming Payment');

    const paidRow = result.rows.find((r) => r.recordId === 'r2')!;
    expect(paidRow.bars[0].state).toBe('settled');
    expect(paidRow.bars[0].label).toBe('Sudah Bayar · Bank Mandiri');
  });

  it('splits active and closed date columns into 2 stacked lanes', () => {
    const cols: TableColumn[] = [
      makeCol({ id: 'c-d1', col_key: 'phase_1', label: 'Phase 1', col_type: 'deadline_date', show_in_gantt: true }),
      makeCol({ id: 'c-d2', col_key: 'phase_2', label: 'Phase 2', col_type: 'deadline_date', show_in_gantt: true }),
    ];

    const records: RecordItem[] = [
      {
        id: 'r-multi',
        master_table_id: 't1',
        title: 'Renovasi Lobby',
        row_highlight: '',
        is_closed: false,
        closed_date: null,
        closed_note: '',
        sort_order: 0,
        is_demo: false,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
        values: {
          'c-d1': { value_text: '2026-09-30', is_closed: true },
          'c-d2': { value_text: '2026-09-30', is_closed: false },
        },
      },
    ];

    const result = buildGanttData({
      bundles: [{ table, columns: cols, records }],
      selectedYear: 2026,
      todayIso: '2026-08-01',
    });

    const row = result.rows[0];
    expect(row.laneCount).toBe(2);
    const activeBar = row.bars.find((b) => b.columnId === 'c-d2')!;
    const closedBar = row.bars.find((b) => b.columnId === 'c-d1')!;
    expect(activeBar.lane).toBe(0);
    expect(closedBar.lane).toBe(1);
  });

  it('infers Sudah Bayar / Belum Bayar from Bank & Tanggal Pembayaran on blank-imported tables without an explicit Status column', () => {
    const cols: TableColumn[] = [
      makeCol({ id: 'c-tgl', col_key: 'tanggal', label: 'Tanggal', col_type: 'date', show_in_gantt: true }),
      makeCol({ id: 'c-due', col_key: 'due_date', label: 'Due Date', col_type: 'deadline_date', show_in_gantt: true }),
      makeCol({ id: 'c-tagihan', col_key: 'jumlah_tagihan', label: 'Jumlah Tagihan', col_type: 'currency' }),
      makeCol({ id: 'c-bank', col_key: 'bank', label: 'Bank', col_type: 'category' }),
      makeCol({ id: 'c-nompay', col_key: 'nominal_pembayaran', label: 'Nominal Pembayaran', col_type: 'currency' }),
      makeCol({ id: 'c-tglpay', col_key: 'tanggal_pembayaran', label: 'Tanggal Pembayaran', col_type: 'date', show_in_gantt: true }),
    ];

    const records: RecordItem[] = [
      {
        id: 'paid-no-due',
        master_table_id: 't1',
        title: 'PT Bank Negara Indonesia',
        row_highlight: '',
        is_closed: false,
        closed_date: null,
        closed_note: '',
        sort_order: 0,
        is_demo: false,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
        values: {
          'c-tgl': { value_text: '2026-02-02', is_closed: false },
          'c-tagihan': { value_text: '300000000', is_closed: false },
          'c-bank': { value_text: 'BNI TM - 5566887728', is_closed: false },
          'c-nompay': { value_text: '264864865', is_closed: false },
          'c-tglpay': { value_text: '2026-02-11', is_closed: false },
        },
      },
      {
        id: 'unpaid-overdue',
        master_table_id: 't1',
        title: 'PT Waskita Karya',
        row_highlight: '',
        is_closed: false,
        closed_date: null,
        closed_note: '',
        sort_order: 1,
        is_demo: false,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
        values: {
          'c-tgl': { value_text: '2026-02-02', is_closed: false },
          'c-due': { value_text: '2026-03-02', is_closed: false },
          'c-tagihan': { value_text: '72431916', is_closed: false },
        },
      },
    ];

    const result = buildGanttData({
      bundles: [{ table, columns: cols, records }],
      selectedYear: 2026,
      todayIso: '2026-12-17',
    });

    expect(result.summary.countSettled).toBe(1);
    expect(result.summary.countOverdue).toBe(1);
    expect(result.summary.totalPaidAmount).toBe(300000000);
    expect(result.summary.totalUnpaidAmount).toBe(72431916);

    const paidRow = result.rows.find((r) => r.recordId === 'paid-no-due')!;
    expect(paidRow.isPaid).toBe(true);
    expect(paidRow.paymentStatus).toBe('Sudah Bayar');
    expect(paidRow.bars).toHaveLength(1);
    expect(paidRow.bars[0].startIso).toBe('2026-02-02');
    expect(paidRow.bars[0].endIso).toBe('2026-02-11');
    expect(paidRow.bars[0].label).toBe('Sudah Bayar · BNI TM - 5566887728');
  });
});
