import { NextRequest, NextResponse } from 'next/server';
import { jsonError, requireSuperAdminUser } from '@/lib/api-helpers';
import { detectPaymentColumns, isPaymentDateColumn } from '@/lib/calculations';
import {
  createColumn,
  createRecord,
  getMasterTableById,
  listColumnsForTable,
  updateMasterTable,
  writeAuditLog,
} from '@/lib/db';
import { parseExcelBuffer, parsePastedExcelText } from '@/lib/excel';
import { getClientIp } from '@/lib/security';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdminUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const table = await getMasterTableById(id);
  if (!table) return jsonError('Master Table tidak ditemukan.', 404);

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return jsonError('Form upload tidak valid.', 400);
  }

  const file = formData.get('file');
  const pastedTextRaw = formData.get('pastedText');
  const pastedText = typeof pastedTextRaw === 'string' ? pastedTextRaw : '';

  const hasFile = file instanceof File && file.size > 0;
  const hasPaste = pastedText.trim().length > 0;

  if (!hasFile && !hasPaste) {
    return jsonError('Unggah file Excel (.xlsx) atau tempel data tabel dari Excel.', 400);
  }
  if (hasFile && !file.name.toLowerCase().endsWith('.xlsx')) {
    return jsonError('Format file harus .xlsx.', 400);
  }

  const mode = formData.get('mode') === 'commit' ? 'commit' : 'preview';
  const autoCreateColumns = formData.get('autoCreateColumns') !== 'false';
  const existingColumns = await listColumnsForTable(id);

  let parsed;
  let sourceLabel = 'Paste Excel';
  try {
    if (hasFile) {
      sourceLabel = file.name;
      const buffer = Buffer.from(await file.arrayBuffer());
      parsed = await parseExcelBuffer(buffer, table, existingColumns);
    } else {
      parsed = parsePastedExcelText(pastedText, table, existingColumns);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membaca data Excel.';
    return jsonError(msg, 400);
  }

  if (mode === 'preview') {
    return NextResponse.json({
      sheetName: parsed.sheetName,
      headerRowCount: parsed.headerRowCount,
      columns: parsed.columns,
      rowCount: parsed.rows.length,
      sampleRows: parsed.rows.slice(0, 10),
      warnings: parsed.warnings,
      autoDerivePaymentStatus: parsed.autoDerivePaymentStatus,
    });
  }

  // Commit mode
  const colIdBySourceIndex = new Map<number, string>();
  let createdColumnsCount = 0;

  const primaryColSpec = parsed.columns.find((c) => c.target === 'primary');
  if (
    primaryColSpec &&
    existingColumns.length === 0 &&
    table.primary_col_label === 'Nama Item' &&
    primaryColSpec.header
  ) {
    await updateMasterTable(id, { primary_col_label: primaryColSpec.header });
  }

  for (const col of parsed.columns) {
    if (col.skipped || col.target === 'primary') continue;
    if (col.target === 'existing' && col.existingColumnId) {
      colIdBySourceIndex.set(col.sourceIndex, col.existingColumnId);
    } else if (col.target === 'create' && autoCreateColumns) {
      const isPayDate = isPaymentDateColumn({ col_key: col.header, label: col.header });
      const created = await createColumn({
        master_table_id: id,
        label: col.header,
        col_type: col.inferredType,
        is_visible: true,
        show_in_gantt:
          !isPayDate &&
          (col.inferredType === 'date' ||
            col.inferredType === 'deadline_date' ||
            col.inferredType === 'reminder_date'),
      });
      colIdBySourceIndex.set(col.sourceIndex, created.id);
      createdColumnsCount += 1;
    }
  }

  const finalColumns = await listColumnsForTable(id);
  const paymentRefs = detectPaymentColumns(finalColumns);

  let importedCount = 0;
  const rowErrors: string[] = [];

  for (const row of parsed.rows) {
    const values: Record<string, { value_text?: string | null; is_closed?: boolean }> = {};
    for (const [sourceIdxStr, val] of Object.entries(row.valuesByLogicalIndex)) {
      const colId = colIdBySourceIndex.get(Number(sourceIdxStr));
      if (!colId) continue;
      values[colId] = { value_text: val, is_closed: false };
    }

    if (
      parsed.autoDerivePaymentStatus &&
      paymentRefs.statusCol &&
      row.autoDerivedStatus &&
      !values[paymentRefs.statusCol.id]?.value_text
    ) {
      values[paymentRefs.statusCol.id] = {
        value_text: row.autoDerivedStatus,
        is_closed: false,
      };
    }

    try {
      await createRecord({
        master_table_id: id,
        title: row.title,
        row_highlight: row.rowHighlight,
        values,
        is_demo: false,
      });
      importedCount += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan baris';
      rowErrors.push(`Baris ${row.rowNumber} ("${row.title}"): ${msg}`);
    }
  }

  await writeAuditLog({
    username: auth.user.username,
    role: auth.user.role,
    master_table_name: table.name,
    action: 'Import Excel',
    target: sourceLabel,
    detail: `Impor ${importedCount} baris berhasil${createdColumnsCount > 0 ? `, ${createdColumnsCount} kolom baru dibuat` : ''}${rowErrors.length > 0 ? `, ${rowErrors.length} baris dilewati` : ''}`,
    ip: getClientIp(req.headers),
  });

  return NextResponse.json({
    importedCount,
    createdColumnsCount,
    warnings: [...parsed.warnings, ...rowErrors],
  });
}
