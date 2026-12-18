import { beforeEach, describe, expect, it } from 'vitest';
import {
  createColumn,
  createMasterTable,
  createProfile,
  createRecord,
  deleteColumn,
  deleteMasterTable,
  listColumnsForTable,
  listMasterTablesForUser,
  listRecordsForTable,
  purgeDemoData,
  resetDbForTesting,
  updateColumn,
  updateRecord,
} from '@/lib/db/sqlite';

describe('Multi-Master Table Schema & Flexible Unlocked Columns', () => {
  beforeEach(() => {
    resetDbForTesting(':memory:');
  });

  it('seeds initial demo table Tagihan & Invoice Hotel (8 columns, 4 realistic rows) and purges safely', () => {
    const admin = createProfile({
      username: 'admin',
      email: 'admin@test.local',
      full_name: 'Admin',
      password: 'Password123!',
      role: 'super_admin',
      access_scope: 'all',
    });

    const tables = listMasterTablesForUser(admin);
    expect(tables).toHaveLength(1);
    expect(tables[0].name).toBe('Tagihan & Invoice Hotel');
    expect(tables[0].primary_col_label).toBe('Nama Entitas');
    expect(tables[0].is_default).toBe(true);
    expect(tables[0].is_demo).toBe(true);

    // 1 primary column + 7 dynamic columns = 8 columns total
    const cols = listColumnsForTable(tables[0].id);
    expect(cols).toHaveLength(7);
    expect(cols.every((c) => c.is_core === false)).toBe(true);

    const rows = listRecordsForTable(admin, tables[0].id);
    expect(rows).toHaveLength(4);

    // Add 1 real user record then purge demo data -> real record remains untouched!
    createRecord({
      master_table_id: tables[0].id,
      title: 'PT Real Data',
      values: {},
      is_demo: false,
    });

    const purged = purgeDemoData();
    expect(purged.deletedRecords).toBe(4);
    const remaining = listRecordsForTable(admin, tables[0].id);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].title).toBe('PT Real Data');
  });

  it('supports empty template fallback Nama Item, hotel_invoice template, duplication (0 rows), live type conversion, and deleting all columns', () => {
    const admin = createProfile({
      username: 'admin',
      email: 'admin@test.local',
      full_name: 'Admin',
      password: 'Password123!',
      role: 'super_admin',
      access_scope: 'all',
    });

    // Empty template with blank primary_col_label -> fallback 'Nama Item' and 0 columns
    const emptyRes = createMasterTable({
      name: 'Tabel Kosong',
      primary_col_label: '',
      template: 'empty',
    });
    expect(emptyRes.table.primary_col_label).toBe('Nama Item');
    expect(emptyRes.columns).toHaveLength(0);

    // Hotel invoice template
    const hotelRes = createMasterTable({
      name: 'Invoice 2027',
      primary_col_label: 'Nama Entitas',
      template: 'hotel_invoice',
    });
    expect(hotelRes.columns).toHaveLength(7);

    // Add a record then duplicate structure -> 0 records copied, same 7 columns
    const statusCol = hotelRes.columns.find((c) => c.col_key === 'status_pembayaran')!;
    const bankCol = hotelRes.columns.find((c) => c.col_key === 'bank_pembayaran')!;
    const dueCol = hotelRes.columns.find((c) => c.col_key === 'due_date_invoice')!;
    const rec = createRecord({
      master_table_id: hotelRes.table.id,
      title: 'PT Hotel A',
      values: {
        [statusCol.id]: { value_text: 'Sudah Bayar' },
        [bankCol.id]: { value_text: 'BNI' },
        [dueCol.id]: { value_text: '2027-02-15', is_closed: true },
      },
    });
    expect(rec.values[dueCol.id].is_closed).toBe(true);

    // Close All Project & Reopen
    const closed = updateRecord(rec.id, { is_closed: true, closed_note: 'Selesai' });
    expect(closed.is_closed).toBe(true);
    const reopened = updateRecord(rec.id, { is_closed: false });
    expect(reopened.is_closed).toBe(false);

    const dupRes = createMasterTable({
      name: 'Invoice Duplikat',
      primary_col_label: 'Entitas Baru',
      template: 'duplicate',
      source_table_id: hotelRes.table.id,
    });
    expect(dupRes.columns).toHaveLength(7);
    expect(listRecordsForTable(admin, dupRes.table.id)).toHaveLength(0);

    // Live column type change tolerantly normalizes existing values
    const textCol = createColumn({
      master_table_id: emptyRes.table.id,
      label: 'Siklus',
      col_type: 'text',
    });
    const recCycle = createRecord({
      master_table_id: emptyRes.table.id,
      title: 'Item 1',
      values: { [textCol.id]: { value_text: 'Quaterly' } },
    });
    updateColumn(textCol.id, { col_type: 'cycle' });
    const afterConvert = listRecordsForTable(admin, emptyRes.table.id).find(
      (r) => r.id === recCycle.id
    )!;
    expect(afterConvert.values[textCol.id].value_text).toBe('Quarterly');

    // Delete EVERY column on hotelRes down to 0 columns without error
    for (const col of hotelRes.columns) {
      deleteColumn(col.id);
    }
    expect(listColumnsForTable(hotelRes.table.id)).toHaveLength(0);

    // Cannot delete last remaining Master Table
    const allTables = listMasterTablesForUser(admin);
    for (let i = 1; i < allTables.length; i++) {
      deleteMasterTable(allTables[i].id);
    }
    const lastOne = listMasterTablesForUser(admin)[0];
    expect(() => deleteMasterTable(lastOne.id)).toThrow(/Minimal 1 Master Table/i);
  });
});
