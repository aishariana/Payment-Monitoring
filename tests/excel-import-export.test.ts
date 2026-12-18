import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createMasterTable,
  createProfile,
  createRecord,
  listColumnsForTable,
  listMasterTablesForUser,
  listRecordsForTable,
  resetDbForTesting,
} from '@/lib/db/sqlite';
import {
  generateCsvWithBom,
  generateExcelWorkbook,
  parseExcelBuffer,
  parsePastedExcelText,
} from '@/lib/excel';

describe('Excel Smart Import (1-row & 2-row headers) & Export (.xlsx + .csv UTF-8 BOM)', () => {
  beforeEach(() => {
    resetDbForTesting(':memory:');
  });

  it('parses 1-row hotel invoice Excel, auto-skips No column, preserves Sustainable(...), ignores DD/MM/YY, and detects orange/blue row fills', async () => {
    const admin = createProfile({
      username: 'admin',
      email: 'admin@test.local',
      full_name: 'Admin',
      password: 'Password123!',
      role: 'super_admin',
      access_scope: 'all',
    });
    const table = listMasterTablesForUser(admin)[0];
    const cols = listColumnsForTable(table.id);

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Tagihan');
    ws.addRow([
      'No.',
      'Nama\nEntitas',
      'Nama Hotel',
      'Periode / Keterangan Tagihan',
      'Tanggal Terbit Invoice',
      'Due Date Invoice',
      'Jumlah Tagihan',
      'Status Pembayaran',
      'Bank Pembayaran',
    ]);

    const r1 = ws.addRow([
      1,
      'PT Hotel Nusantara',
      'Merusaka Nusa Dua',
      'Tagihan Q4 2026',
      new Date(Date.UTC(2026, 9, 1)),
      'Sustainable (Ongoing)',
      'Rp 45.000.000',
      'Sudah Bayar',
      'Bank Mandiri',
    ]);
    r1.getCell(2).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFFD8A8' }, // Orange fill
    };

    const r2 = ws.addRow([
      2,
      'PT ITDC Bali',
      'Truntum Kuta',
      'Maintenance PMS',
      'DD/MM/YY',
      '25/12/2026',
      12500000,
      'Belum Bayar',
      '',
    ]);
    r2.getCell(2).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFD0EBFF' }, // Blue fill
    };

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await parseExcelBuffer(buf, table, cols);

    expect(parsed.headerRowCount).toBe(1);
    const noCol = parsed.columns.find((c) => c.header === 'No.')!;
    expect(noCol.skipped).toBe(true);

    const entityCol = parsed.columns.find((c) => c.target === 'primary')!;
    expect(entityCol.header).toBe('Nama Entitas');

    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].title).toBe('PT Hotel Nusantara');
    expect(parsed.rows[0].rowHighlight).toBe('orange');

    const dueColIdx = parsed.columns.find((c) => c.existingColumnLabel === 'Due Date Invoice')!.sourceIndex;
    const issueColIdx = parsed.columns.find((c) => c.existingColumnLabel === 'Tanggal Terbit Invoice')!.sourceIndex;
    const amtColIdx = parsed.columns.find((c) => c.existingColumnLabel === 'Jumlah Tagihan')!.sourceIndex;

    expect(parsed.rows[0].valuesByLogicalIndex[dueColIdx]).toBe('Sustainable (Ongoing)');
    expect(parsed.rows[0].valuesByLogicalIndex[amtColIdx]).toBe('45000000');

    expect(parsed.rows[1].rowHighlight).toBe('blue');
    expect(parsed.rows[1].valuesByLogicalIndex[issueColIdx]).toBeNull(); // DD/MM/YY ignored
    expect(parsed.rows[1].valuesByLogicalIndex[dueColIdx]).toBe('2026-12-25');
  });

  it('parses 2-row merged headers including TRUE/FALSE boolean groups normalizing Quaterly -> Quarterly', async () => {
    const { table, columns } = createMasterTable({
      name: 'Kontrak Vendor',
      primary_col_label: 'Nama Kontrak',
      template: 'contract_vendor',
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Kontrak');
    ws.addRow(['No', 'Nama Kontrak', 'Vendor / Provider', 'Periode / Siklus', '', '']);
    ws.addRow(['', '', '', 'Monthly', 'Quaterly', 'Yearly']);
    ws.mergeCells('D1:F1');
    ws.mergeCells('A1:A2');
    ws.mergeCells('B1:B2');
    ws.mergeCells('C1:C2');

    ws.addRow([1, 'Internet Fiber', 'Telkom', false, true, false]);
    ws.addRow([2, 'Cloud PMS', 'Oracle', false, false, true]);

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await parseExcelBuffer(buf, table, columns);

    expect(parsed.headerRowCount).toBe(2);
    const cycleCol = parsed.columns.find((c) => c.existingColumnLabel === 'Periode / Siklus')!;
    expect(cycleCol.isBooleanGroup).toBe(true);
    expect(parsed.rows[0].valuesByLogicalIndex[cycleCol.sourceIndex]).toBe('Quarterly');
    expect(parsed.rows[1].valuesByLogicalIndex[cycleCol.sourceIndex]).toBe('Yearly');
  });

  it('exports single/multi-sheet .xlsx with numeric Rupiah, dates, and formula injection protection, plus UTF-8 BOM .csv', async () => {
    const admin = createProfile({
      username: 'admin',
      email: 'admin@test.local',
      full_name: 'Admin',
      password: 'Password123!',
      role: 'super_admin',
      access_scope: 'all',
    });
    const t1 = listMasterTablesForUser(admin)[0];
    const t1Cols = listColumnsForTable(t1.id);

    // Insert a row with formula-injection payload in primary title
    createRecord({
      master_table_id: t1.id,
      title: '=HYPERLINK("http://evil.example","Click")',
      values: {},
    });

    const t2Res = createMasterTable({
      name: 'Proyek Renovasi',
      primary_col_label: 'Nama Proyek',
      template: 'work_plan',
    });

    const bundles = [
      { table: t1, columns: t1Cols, records: listRecordsForTable(admin, t1.id) },
      { table: t2Res.table, columns: t2Res.columns, records: [] },
    ];

    // Multi-sheet XLSX
    const xlsxBuf = await generateExcelWorkbook(bundles);
    const readWb = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await readWb.xlsx.load(xlsxBuf as any);
    expect(readWb.worksheets).toHaveLength(2);
    expect(readWb.worksheets[0].name).toBe('Tagihan & Invoice Hotel');
    expect(readWb.worksheets[1].name).toBe('Proyek Renovasi');

    // Verify numeric Rupiah formatting on seeded row 2 (col 6 = Jumlah Tagihan)
    const amountCell = readWb.worksheets[0].getRow(2).getCell(6);
    expect(typeof amountCell.value).toBe('number');
    expect(amountCell.numFmt).toBe('"Rp" #,##0');

    // Verify formula injection cell was neutralized with leading apostrophe
    const injectedRow = readWb.worksheets[0].getRow(6).getCell(1).value;
    expect(String(injectedRow)).toBe('\'=HYPERLINK("http://evil.example","Click")');

    // CSV with UTF-8 BOM and neutralized formula
    const csv = generateCsvWithBom(bundles[0]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.example"",""Click"")"`);
  });

  it('parses messy real-world Excel with inconsistent header merges, vertical data merges (5-row block), duplicate Tanggal headers, yellow fill, and auto-derives payment status', async () => {
    const admin = createProfile({
      username: 'admin',
      email: 'admin@test.local',
      full_name: 'Admin',
      password: 'Password123!',
      role: 'super_admin',
      access_scope: 'all',
    });
    const table = listMasterTablesForUser(admin)[0];
    const cols = listColumnsForTable(table.id);

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    // Messy 2-row header matching user's screenshot:
    // Row 1: No (A1:A2), blank B1, Keterangan Transaksi (C1:C2), blank D1/E1, Jumlah Tagihan (F1 only), blank merged G1:I1
    // Row 2: Nama Customer (B2), Tanggal (D2), Due Date (E2), blank F2, Bank (G2), Nominal (H2), Tanggal (I2)
    ws.addRow(['No', '', 'Keterangan Transaksi', '', '', ' Jumlah Tagihan ', '', '', '']);
    ws.addRow(['', 'Nama Customer ', '', 'Tanggal ', 'Due Date', '', 'Bank ', ' Nominal  ', 'Tanggal']);
    ws.mergeCells('A1:A2');
    ws.mergeCells('C1:C2');
    ws.mergeCells('G1:I1');

    // Row 3: Waskita (unpaid, no bank)
    ws.addRow([
      '',
      'PT Waskita Karya (Persero)',
      'Reimbursement Honorarium BPKP, Penginapan dan Meeting Visitasi di Bali, Entertaiment di Bali, dan Meeting  di Bandung ',
      '02-Feb-26',
      '',
      ' 72.431.916 ',
      '',
      '',
      '',
    ]);

    // Rows 4-8: BNI with inconsistent vertical merges!
    // A4:A8, B4:B8 (yellow), C4:C8, D4:D8, G4:G8, I4:I8 are merged; E, F, H are NOT merged (values only on Row 4, blank on 5-8)
    const r4 = ws.addRow([
      '',
      'PT Bank Negara Indonesia',
      'Kerjasama Sponsorship "Seaside Festive Symphony" di The Meru Sanur ',
      '02-Feb-26',
      '',
      ' 300.000.000 ',
      'BNI TM - 5566887728',
      ' 264.864.865 ',
      '11-Feb-26',
    ]);
    r4.getCell(2).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFFFF00' }, // Bright yellow highlight
    };
    ws.addRow(['', '', '', '', '', '', '', '', '']);
    ws.addRow(['', '', '', '', '', '', '', '', '']);
    ws.addRow(['', '', '', '', '', '', '', '', '']);
    ws.addRow(['', '', '', '', '', '', '', '', '']);
    ws.mergeCells('A4:A8');
    ws.mergeCells('B4:B8');
    ws.mergeCells('C4:C8');
    ws.mergeCells('D4:D8');
    ws.mergeCells('G4:G8');
    ws.mergeCells('I4:I8');

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await parseExcelBuffer(buf, table, cols);

    expect(parsed.headerRowCount).toBe(2);
    expect(parsed.autoDerivePaymentStatus).toBe(true);
    // MUST collapse 5 vertically-merged rows into ONLY 2 real records (no duplicates!)
    expect(parsed.rows).toHaveLength(2);

    // Check column disambiguation & mapping
    const skippedNo = parsed.columns.find((c) => c.header === 'No')!;
    expect(skippedNo.skipped).toBe(true);

    const primaryCol = parsed.columns.find((c) => c.target === 'primary')!;
    expect(primaryCol.header).toBe('Nama Customer');

    const ketCol = parsed.columns.find((c) => c.existingColumnLabel === 'Periode / Keterangan Tagihan')!;
    const issueCol = parsed.columns.find((c) => c.existingColumnLabel === 'Tanggal Terbit Invoice')!;
    const dueCol = parsed.columns.find((c) => c.existingColumnLabel === 'Due Date Invoice')!;
    const tagihanCol = parsed.columns.find((c) => c.existingColumnLabel === 'Jumlah Tagihan')!;
    const bankCol = parsed.columns.find((c) => c.existingColumnLabel === 'Bank Pembayaran')!;
    const nominalPayCol = parsed.columns.find((c) => c.header === 'Nominal Pembayaran')!;
    const tglPayCol = parsed.columns.find((c) => c.header === 'Tanggal Pembayaran')!;

    expect(ketCol).toBeDefined();
    expect(issueCol).toBeDefined();
    expect(dueCol).toBeDefined();
    expect(tagihanCol).toBeDefined();
    expect(bankCol).toBeDefined();
    expect(nominalPayCol.target).toBe('create');
    expect(nominalPayCol.inferredType).toBe('currency');
    expect(tglPayCol.target).toBe('create');
    expect(tglPayCol.inferredType).toBe('date');

    // Verify Row 1 (Waskita -> Belum Bayar)
    expect(parsed.rows[0].title).toBe('PT Waskita Karya (Persero)');
    expect(parsed.rows[0].valuesByLogicalIndex[issueCol.sourceIndex]).toBe('2026-02-02');
    expect(parsed.rows[0].valuesByLogicalIndex[tagihanCol.sourceIndex]).toBe('72431916');
    expect(parsed.rows[0].autoDerivedStatus).toBe('Belum Bayar');

    // Verify Row 2 (BNI -> Sudah Bayar, yellow highlight detected, all 3 payment cols parsed)
    expect(parsed.rows[1].title).toBe('PT Bank Negara Indonesia');
    expect(parsed.rows[1].rowHighlight).toBe('orange');
    expect(parsed.rows[1].valuesByLogicalIndex[issueCol.sourceIndex]).toBe('2026-02-02');
    expect(parsed.rows[1].valuesByLogicalIndex[tagihanCol.sourceIndex]).toBe('300000000');
    expect(parsed.rows[1].valuesByLogicalIndex[bankCol.sourceIndex]).toBe('BNI TM - 5566887728');
    expect(parsed.rows[1].valuesByLogicalIndex[nominalPayCol.sourceIndex]).toBe('264864865');
    expect(parsed.rows[1].valuesByLogicalIndex[tglPayCol.sourceIndex]).toBe('2026-02-11');
    expect(parsed.rows[1].autoDerivedStatus).toBe('Sudah Bayar');
  });

  it('parses messy pasted tab-separated Excel text cleanly with 2-row inconsistent headers and blank trailing rows', () => {
    const admin = createProfile({
      username: 'admin',
      email: 'admin@test.local',
      full_name: 'Admin',
      password: 'Password123!',
      role: 'super_admin',
      access_scope: 'all',
    });
    const table = listMasterTablesForUser(admin)[0];
    const cols = listColumnsForTable(table.id);

    const pasted = [
      'No\t\tKeterangan Transaksi \t\t\t Jumlah Tagihan \t\t\t',
      '\tNama Customer \t\tTanggal \tDue Date\t\tBank \t Nominal  \tTanggal',
      '\tPT Waskita Karya (Persero)\tReimbursement Honorarium BPKP\t02-Feb-26\t\t 72.431.916 \t\t\t',
      '\tPT Bank Negara Indonesia\tKerjasama Sponsorship "Seaside Festive Symphony" di The Meru Sanur \t02-Feb-26\t\t 300.000.000 \tBNI TM - 5566887728\t 264.864.865 \t11-Feb-26',
      '\t\t\t\t\t\t\t\t',
      '\t\t\t\t\t\t\t\t',
    ].join('\n');

    const parsed = parsePastedExcelText(pasted, table, cols);
    expect(parsed.headerRowCount).toBe(2);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].title).toBe('PT Waskita Karya (Persero)');
    expect(parsed.rows[0].autoDerivedStatus).toBe('Belum Bayar');
    expect(parsed.rows[1].title).toBe('PT Bank Negara Indonesia');
    expect(parsed.rows[1].autoDerivedStatus).toBe('Sudah Bayar');
    expect(parsed.columns.some((c) => c.header === 'Nominal Pembayaran')).toBe(true);
    expect(parsed.columns.some((c) => c.header === 'Tanggal Pembayaran')).toBe(true);
  });
});
