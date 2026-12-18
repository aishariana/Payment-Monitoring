import { isSupabaseConfigured } from '../supabase/server';
import * as sqliteDb from './sqlite';
import * as supabaseDb from './supabase';
import type {
  AccessScope,
  AuditLog,
  ColumnType,
  MasterTable,
  RecordItem,
  RowHighlight,
  TableColumn,
  TemplateKey,
  UserProfile,
  UserRole,
} from '../types';

export { isSupabaseConfigured };

export async function countProfiles(): Promise<number> {
  if (isSupabaseConfigured()) return supabaseDb.countProfiles();
  return sqliteDb.countProfiles();
}

export async function listProfilesWithGrants(): Promise<UserProfile[]> {
  if (isSupabaseConfigured()) return supabaseDb.listProfilesWithGrants();
  return sqliteDb.listProfilesWithGrants();
}

export async function getProfileById(id: string): Promise<(UserProfile & { session_version?: number }) | null> {
  if (isSupabaseConfigured()) return supabaseDb.getProfileById(id);
  const row = sqliteDb.getInternalProfileById(id);
  if (!row) return null;
  return {
    ...sqliteDb.mapProfile(row, sqliteDb.getUserAccessGrants(row.id)),
    session_version: row.session_version,
  };
}

export async function getProfileByUsername(
  username: string
): Promise<(UserProfile & { session_version?: number }) | null> {
  if (isSupabaseConfigured()) return supabaseDb.getProfileByUsername(username);
  const row = sqliteDb.getInternalProfileByUsername(username);
  if (!row) return null;
  return {
    ...sqliteDb.mapProfile(row, sqliteDb.getUserAccessGrants(row.id)),
    session_version: row.session_version,
  };
}

export async function createUserProfile(input: {
  username: string;
  email: string;
  full_name: string;
  password: string;
  role: UserRole;
  access_scope: AccessScope;
  grants?: Array<{ master_table_id: string; record_id?: string | null }>;
}): Promise<UserProfile> {
  if (isSupabaseConfigured()) return supabaseDb.createSupabaseUserProfile(input);
  return sqliteDb.createProfile(input);
}

export async function updateProfileAccess(
  userId: string,
  input: {
    full_name?: string;
    email?: string;
    role?: UserRole;
    access_scope?: AccessScope;
    active?: boolean;
    grants?: Array<{ master_table_id: string; record_id?: string | null }>;
  }
): Promise<UserProfile> {
  if (isSupabaseConfigured()) return supabaseDb.updateProfileAccess(userId, input);
  return sqliteDb.updateProfileAccess(userId, input);
}

export async function resetProfilePassword(userId: string, newPassword: string): Promise<void> {
  if (isSupabaseConfigured()) return supabaseDb.resetProfilePassword(userId, newPassword);
  sqliteDb.resetProfilePassword(userId, newPassword);
}

export async function recordLastLogin(userId: string): Promise<void> {
  if (isSupabaseConfigured()) return supabaseDb.recordLastLogin(userId);
  sqliteDb.recordLastLogin(userId);
}

export async function checkLoginLockout(username: string) {
  if (isSupabaseConfigured()) return supabaseDb.checkLoginLockout(username);
  return sqliteDb.checkLoginLockout(username);
}

export async function registerFailedLogin(username: string) {
  if (isSupabaseConfigured()) return supabaseDb.registerFailedLogin(username);
  return sqliteDb.registerFailedLogin(username);
}

export async function clearLoginAttempts(username: string): Promise<void> {
  if (isSupabaseConfigured()) return supabaseDb.clearLoginAttempts(username);
  sqliteDb.clearLoginAttempts(username);
}

export async function canAccessTable(user: UserProfile, tableId: string): Promise<boolean> {
  if (isSupabaseConfigured()) return supabaseDb.canAccessTable(user, tableId);
  return sqliteDb.canAccessTable(user, tableId);
}

export async function canAccessRecord(
  user: UserProfile,
  tableId: string,
  recordId: string
): Promise<boolean> {
  if (isSupabaseConfigured()) return supabaseDb.canAccessRecord(user, tableId, recordId);
  return sqliteDb.canAccessRecord(user, tableId, recordId);
}

export async function canCreateRecords(user: UserProfile, tableId: string): Promise<boolean> {
  if (isSupabaseConfigured()) return supabaseDb.canCreateRecords(user, tableId);
  return sqliteDb.canCreateRecords(user, tableId);
}

export async function canEditRecord(
  user: UserProfile,
  tableId: string,
  recordId: string
): Promise<boolean> {
  if (isSupabaseConfigured()) return supabaseDb.canEditRecord(user, tableId, recordId);
  return sqliteDb.canEditRecord(user, tableId, recordId);
}

export async function listMasterTablesForUser(user: UserProfile): Promise<MasterTable[]> {
  if (isSupabaseConfigured()) return supabaseDb.listMasterTablesForUser(user);
  return sqliteDb.listMasterTablesForUser(user);
}

export async function getMasterTableById(tableId: string): Promise<MasterTable | null> {
  if (isSupabaseConfigured()) return supabaseDb.getMasterTableById(tableId);
  return sqliteDb.getMasterTableById(tableId);
}

export async function createMasterTable(input: {
  name: string;
  description?: string;
  primary_col_label?: string;
  template: TemplateKey;
  source_table_id?: string | null;
  is_default?: boolean;
}): Promise<{ table: MasterTable; columns: TableColumn[] }> {
  if (isSupabaseConfigured()) return supabaseDb.createMasterTable(input);
  return sqliteDb.createMasterTable(input);
}

export async function updateMasterTable(
  tableId: string,
  input: {
    name?: string;
    description?: string;
    primary_col_label?: string;
    is_default?: boolean;
  }
): Promise<MasterTable> {
  if (isSupabaseConfigured()) return supabaseDb.updateMasterTable(tableId, input);
  return sqliteDb.updateMasterTable(tableId, input);
}

export async function reorderMasterTables(orderedIds: string[]): Promise<void> {
  if (isSupabaseConfigured()) return supabaseDb.reorderMasterTables(orderedIds);
  sqliteDb.reorderMasterTables(orderedIds);
}

export async function deleteMasterTable(tableId: string): Promise<void> {
  if (isSupabaseConfigured()) return supabaseDb.deleteMasterTable(tableId);
  sqliteDb.deleteMasterTable(tableId);
}

export async function listColumnsForTable(tableId: string): Promise<TableColumn[]> {
  if (isSupabaseConfigured()) return supabaseDb.listColumnsForTable(tableId);
  return sqliteDb.listColumnsForTable(tableId);
}

export async function getColumnById(columnId: string): Promise<TableColumn | null> {
  if (isSupabaseConfigured()) return supabaseDb.getColumnById(columnId);
  return sqliteDb.getColumnById(columnId);
}

export async function createColumn(input: {
  master_table_id: string;
  label: string;
  col_key?: string;
  col_type: ColumnType;
  is_visible?: boolean;
  show_in_gantt?: boolean;
}): Promise<TableColumn> {
  if (isSupabaseConfigured()) return supabaseDb.createColumn(input);
  return sqliteDb.createColumn(input);
}

export async function updateColumn(
  columnId: string,
  input: {
    label?: string;
    col_type?: ColumnType;
    is_visible?: boolean;
    show_in_gantt?: boolean;
  }
): Promise<TableColumn> {
  if (isSupabaseConfigured()) return supabaseDb.updateColumn(columnId, input);
  return sqliteDb.updateColumn(columnId, input);
}

export async function reorderColumns(
  masterTableId: string,
  orderedColumnIds: string[]
): Promise<void> {
  if (isSupabaseConfigured()) return supabaseDb.reorderColumns(masterTableId, orderedColumnIds);
  sqliteDb.reorderColumns(masterTableId, orderedColumnIds);
}

export async function deleteColumn(columnId: string): Promise<TableColumn> {
  if (isSupabaseConfigured()) return supabaseDb.deleteColumn(columnId);
  return sqliteDb.deleteColumn(columnId);
}

export async function listRecordsForTable(
  user: UserProfile,
  masterTableId: string
): Promise<RecordItem[]> {
  if (isSupabaseConfigured()) return supabaseDb.listRecordsForTable(user, masterTableId);
  return sqliteDb.listRecordsForTable(user, masterTableId);
}

export async function listAllRecordsSimpleForAdmin(): Promise<
  Array<{ id: string; master_table_id: string; title: string }>
> {
  if (isSupabaseConfigured()) return supabaseDb.listAllRecordsSimpleForAdmin();
  return sqliteDb.listAllRecordsSimpleForAdmin();
}

export async function getRecordById(recordId: string): Promise<RecordItem | null> {
  if (isSupabaseConfigured()) return supabaseDb.getRecordById(recordId);
  return sqliteDb.getRecordById(recordId);
}

export async function createRecord(input: {
  master_table_id: string;
  title: string;
  row_highlight?: RowHighlight;
  is_closed?: boolean;
  closed_date?: string | null;
  closed_note?: string;
  values?: Record<string, { value_text?: string | null; is_closed?: boolean }>;
  is_demo?: boolean;
}): Promise<RecordItem> {
  if (isSupabaseConfigured()) return supabaseDb.createRecord(input);
  return sqliteDb.createRecord(input);
}

export async function updateRecord(
  recordId: string,
  input: {
    title?: string;
    row_highlight?: RowHighlight;
    is_closed?: boolean;
    closed_date?: string | null;
    closed_note?: string;
    values?: Record<string, { value_text?: string | null; is_closed?: boolean }>;
  }
): Promise<RecordItem> {
  if (isSupabaseConfigured()) return supabaseDb.updateRecord(recordId, input);
  return sqliteDb.updateRecord(recordId, input);
}

export async function deleteRecord(recordId: string): Promise<RecordItem> {
  if (isSupabaseConfigured()) return supabaseDb.deleteRecord(recordId);
  return sqliteDb.deleteRecord(recordId);
}

export async function writeAuditLog(entry: {
  username: string;
  role: string;
  master_table_name?: string;
  action: string;
  target?: string;
  detail?: string;
  ip?: string;
  timestamp?: string;
}): Promise<void> {
  if (isSupabaseConfigured()) return supabaseDb.writeAuditLog(entry);
  sqliteDb.writeAuditLog(entry);
}

export async function queryAuditLogs(filters: {
  master_table_name?: string;
  action?: string;
  username?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}): Promise<{
  items: AuditLog[];
  total: number;
  page: number;
  pageSize: number;
  masterTables: string[];
  actions: string[];
}> {
  if (isSupabaseConfigured()) return supabaseDb.queryAuditLogs(filters);
  const res = sqliteDb.queryAuditLogs(filters);
  const db = sqliteDb.getDb();
  const masterTables = (
    db
      .prepare(
        "SELECT DISTINCT master_table_name FROM audit_logs WHERE master_table_name != '' ORDER BY master_table_name ASC"
      )
      .all() as Array<{ master_table_name: string }>
  ).map((r) => r.master_table_name);
  const actions = (
    db
      .prepare('SELECT DISTINCT action FROM audit_logs ORDER BY action ASC')
      .all() as Array<{ action: string }>
  ).map((r) => r.action);
  return { ...res, masterTables, actions };
}

export async function purgeOldAuditLogs(retentionDays?: number): Promise<number> {
  if (isSupabaseConfigured()) return supabaseDb.purgeOldAuditLogs(retentionDays);
  return sqliteDb.purgeOldAuditLogs(retentionDays);
}

export async function purgeDemoData(): Promise<{
  deletedRecords: number;
  deletedTables: number;
}> {
  if (isSupabaseConfigured()) return supabaseDb.purgeDemoData();
  return sqliteDb.purgeDemoData();
}
