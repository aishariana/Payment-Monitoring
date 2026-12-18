import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync as NodeDatabaseSync } from 'node:sqlite';
import {
  getTodayIso,
  normalizeValueForType,
  validateAndNormalizeRecordValues,
} from '../calculations';
import { hashPassword, normalizeSlug } from '../security';
import { getTemplateColumns, HOTEL_INVOICE_COLUMNS } from '../templates';
import type {
  AccessScope,
  AuditLog,
  ColumnDraft,
  ColumnType,
  MasterTable,
  RecordItem,
  RowHighlight,
  TableColumn,
  TemplateKey,
  UserAccessGrant,
  UserProfile,
  UserRole,
} from '../types';

type SqliteModule = {
  DatabaseSync: new (location: string) => NodeDatabaseSync;
};

function loadSqliteModule(): SqliteModule {
  const proc = process as typeof process & {
    getBuiltinModule?: (id: string) => unknown;
  };
  const mod = proc.getBuiltinModule?.('node:sqlite') as SqliteModule | undefined;
  if (!mod?.DatabaseSync) {
    throw new Error('Node.js built-in node:sqlite module is required (Node 22.5+ / Node 24+).');
  }
  return mod;
}

const globalForDb = globalThis as unknown as {
  __pmSqliteDb?: NodeDatabaseSync;
  __pmSqlitePath?: string;
};

function resolveDbPath(): string {
  if (process.env.LOCAL_DB_PATH) {
    return process.env.LOCAL_DB_PATH;
  }
  return path.join(process.cwd(), 'data', 'payment-monitoring.db');
}

function shiftIsoDate(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getDb(): NodeDatabaseSync {
  const targetPath = resolveDbPath();
  if (globalForDb.__pmSqliteDb && globalForDb.__pmSqlitePath === targetPath) {
    return globalForDb.__pmSqliteDb;
  }

  if (globalForDb.__pmSqliteDb) {
    try {
      globalForDb.__pmSqliteDb.close();
    } catch {
      // ignore close errors on reset
    }
  }

  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const { DatabaseSync } = loadSqliteModule();
  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (targetPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  initSchema(db);
  seedInitialDemoIfNeeded(db);

  globalForDb.__pmSqliteDb = db;
  globalForDb.__pmSqlitePath = targetPath;
  return db;
}

export function resetDbForTesting(customPath = ':memory:'): NodeDatabaseSync {
  process.env.LOCAL_DB_PATH = customPath;
  if (globalForDb.__pmSqliteDb) {
    try {
      globalForDb.__pmSqliteDb.close();
    } catch {
      // ignore
    }
  }
  globalForDb.__pmSqliteDb = undefined;
  globalForDb.__pmSqlitePath = undefined;
  return getDb();
}

function initSchema(db: NodeDatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS master_tables (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT UNIQUE NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      primary_col_label TEXT NOT NULL DEFAULT 'Nama Item',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS table_columns (
      id TEXT PRIMARY KEY,
      master_table_id TEXT NOT NULL REFERENCES master_tables(id) ON DELETE CASCADE,
      col_key TEXT NOT NULL,
      label TEXT NOT NULL,
      col_type TEXT NOT NULL CHECK (col_type IN (
        'text','textarea','category','status','number','currency',
        'date','deadline_date','reminder_date','cycle','boolean','url'
      )),
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_visible INTEGER NOT NULL DEFAULT 1,
      show_in_gantt INTEGER NOT NULL DEFAULT 0,
      is_core INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(master_table_id, col_key)
    );

    CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY,
      master_table_id TEXT NOT NULL REFERENCES master_tables(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      row_highlight TEXT NOT NULL DEFAULT '' CHECK (row_highlight IN ('','orange','blue')),
      is_closed INTEGER NOT NULL DEFAULT 0,
      closed_date TEXT NULL,
      closed_note TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS record_values (
      id TEXT PRIMARY KEY,
      record_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
      column_id TEXT NOT NULL REFERENCES table_columns(id) ON DELETE CASCADE,
      value_text TEXT NULL,
      is_closed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      UNIQUE(record_id, column_id)
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('super_admin','editor','viewer')),
      access_scope TEXT NOT NULL DEFAULT 'all' CHECK (access_scope IN ('all','tables','custom')),
      active INTEGER NOT NULL DEFAULT 1,
      session_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_login TEXT NULL
    );

    CREATE TABLE IF NOT EXISTS user_access (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      master_table_id TEXT NOT NULL REFERENCES master_tables(id) ON DELETE CASCADE,
      record_id TEXT NULL REFERENCES records(id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_access_table_null
      ON user_access(user_id, master_table_id) WHERE record_id IS NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_access_record
      ON user_access(user_id, master_table_id, record_id) WHERE record_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      username TEXT NOT NULL,
      role TEXT NOT NULL,
      master_table_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_table ON audit_logs(master_table_name);

    CREATE TABLE IF NOT EXISTS login_attempts (
      username TEXT PRIMARY KEY,
      fail_count INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

function seedInitialDemoIfNeeded(db: NodeDatabaseSync): void {
  const seeded = db.prepare("SELECT value FROM _app_meta WHERE key = 'demo_seeded'").get() as
    | { value: string }
    | undefined;
  if (seeded?.value === '1') return;

  const existingCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM master_tables').get() as { cnt: number }
  ).cnt;
  if (existingCount > 0) {
    db.prepare("INSERT OR REPLACE INTO _app_meta (key, value) VALUES ('demo_seeded', '1')").run();
    return;
  }

  const nowIso = new Date().toISOString();
  const todayIso = getTodayIso();
  const tableId = crypto.randomUUID();

  db.prepare(
    `INSERT INTO master_tables
      (id, slug, name, description, primary_col_label, sort_order, is_default, is_demo, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    tableId,
    'tagihan_invoice_hotel',
    'Tagihan & Invoice Hotel',
    'Pemantauan tagihan dan invoice operasional properti hotel',
    'Nama Entitas',
    0,
    1,
    1,
    nowIso,
    nowIso
  );

  const colIdByKey: Record<string, string> = {};
  HOTEL_INVOICE_COLUMNS.forEach((col, idx) => {
    const colId = crypto.randomUUID();
    colIdByKey[col.col_key] = colId;
    db.prepare(
      `INSERT INTO table_columns
        (id, master_table_id, col_key, label, col_type, sort_order, is_visible, show_in_gantt, is_core, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      colId,
      tableId,
      col.col_key,
      col.label,
      col.col_type,
      idx,
      col.is_visible ? 1 : 0,
      col.show_in_gantt ? 1 : 0,
      nowIso,
      nowIso
    );
  });

  const sampleRows: Array<{
    title: string;
    highlight: RowHighlight;
    vals: Record<string, string | null>;
  }> = [
    {
      title: 'PT Hotel Indonesia Natour',
      highlight: '',
      vals: {
        nama_hotel: 'Merusaka Nusa Dua',
        periode_keterangan_tagihan: 'Tagihan Operasional Q4 2026',
        tanggal_terbit_invoice: shiftIsoDate(todayIso, -45),
        due_date_invoice: shiftIsoDate(todayIso, -10),
        jumlah_tagihan: '85000000',
        status_pembayaran: 'Sudah Bayar',
        bank_pembayaran: 'Bank Mandiri',
      },
    },
    {
      title: 'PT ITDC Nusantara Utilitas',
      highlight: 'blue',
      vals: {
        nama_hotel: 'Truntum Kuta',
        periode_keterangan_tagihan: 'Tagihan Utilitas & Air Bersih Des 2026',
        tanggal_terbit_invoice: shiftIsoDate(todayIso, -20),
        due_date_invoice: shiftIsoDate(todayIso, 12),
        jumlah_tagihan: '42500000',
        status_pembayaran: 'Belum Bayar',
        bank_pembayaran: null,
      },
    },
    {
      title: 'PT Wijaya Karya Realty',
      highlight: 'orange',
      vals: {
        nama_hotel: 'Grandhika Jakarta',
        periode_keterangan_tagihan: 'Biaya Lisensi PMS Tahunan 2026',
        tanggal_terbit_invoice: shiftIsoDate(todayIso, -55),
        due_date_invoice: shiftIsoDate(todayIso, -8),
        jumlah_tagihan: '128000000',
        status_pembayaran: 'Belum Bayar',
        bank_pembayaran: null,
      },
    },
    {
      title: 'PT Patra Jasa',
      highlight: '',
      vals: {
        nama_hotel: 'The Meru Sanur',
        periode_keterangan_tagihan: 'Sewa Channel Manager & Booking Engine 2027',
        tanggal_terbit_invoice: shiftIsoDate(todayIso, -10),
        due_date_invoice: shiftIsoDate(todayIso, 65),
        jumlah_tagihan: '36750000',
        status_pembayaran: 'Belum Bayar',
        bank_pembayaran: null,
      },
    },
  ];

  sampleRows.forEach((sample, idx) => {
    const recId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO records
        (id, master_table_id, title, row_highlight, is_closed, closed_date, closed_note, sort_order, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, NULL, '', ?, 1, ?, ?)`
    ).run(recId, tableId, sample.title, sample.highlight, idx, nowIso, nowIso);

    for (const [colKey, valueText] of Object.entries(sample.vals)) {
      const colId = colIdByKey[colKey];
      if (!colId) continue;
      db.prepare(
        `INSERT INTO record_values (id, record_id, column_id, value_text, is_closed, updated_at)
         VALUES (?, ?, ?, ?, 0, ?)`
      ).run(crypto.randomUUID(), recId, colId, valueText, nowIso);
    }
  });

  db.prepare("INSERT OR REPLACE INTO _app_meta (key, value) VALUES ('demo_seeded', '1')").run();
}

// ============================================================
// PROFILE & ACCESS HELPERS
// ============================================================

export interface InternalProfileRow {
  id: string;
  username: string;
  email: string;
  full_name: string;
  password_hash: string;
  role: UserRole;
  access_scope: AccessScope;
  active: number;
  session_version: number;
  created_at: string;
  last_login: string | null;
}

export function mapProfile(row: InternalProfileRow, grants?: UserAccessGrant[]): UserProfile {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    full_name: row.full_name,
    role: row.role,
    access_scope: row.access_scope,
    active: Boolean(row.active),
    created_at: row.created_at,
    last_login: row.last_login,
    ...(grants ? { access_grants: grants } : {}),
  };
}

export function countProfiles(): number {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) as cnt FROM profiles').get() as { cnt: number };
  return row.cnt;
}

export function getInternalProfileById(id: string): InternalProfileRow | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as
    | InternalProfileRow
    | undefined;
  return row ?? null;
}

export function getInternalProfileByUsername(username: string): InternalProfileRow | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM profiles WHERE LOWER(username) = LOWER(?)')
    .get(username.trim()) as InternalProfileRow | undefined;
  return row ?? null;
}

export function getUserAccessGrants(userId: string): UserAccessGrant[] {
  const db = getDb();
  return db
    .prepare('SELECT id, user_id, master_table_id, record_id FROM user_access WHERE user_id = ?')
    .all(userId) as unknown as UserAccessGrant[];
}

export function listProfilesWithGrants(): UserProfile[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM profiles ORDER BY created_at ASC')
    .all() as unknown as InternalProfileRow[];
  const allGrants = db
    .prepare('SELECT id, user_id, master_table_id, record_id FROM user_access')
    .all() as unknown as UserAccessGrant[];
  const grantsByUser = new Map<string, UserAccessGrant[]>();
  for (const g of allGrants) {
    const arr = grantsByUser.get(g.user_id) ?? [];
    arr.push(g);
    grantsByUser.set(g.user_id, arr);
  }
  return rows.map((r) => mapProfile(r, grantsByUser.get(r.id) ?? []));
}

export function createProfile(input: {
  username: string;
  email: string;
  full_name: string;
  password: string;
  role: UserRole;
  access_scope: AccessScope;
  grants?: Array<{ master_table_id: string; record_id?: string | null }>;
}): UserProfile {
  const db = getDb();
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const normalizedUsername = input.username.trim();
  const normalizedEmail = input.email.trim().toLowerCase();
  const scope: AccessScope = input.role === 'super_admin' ? 'all' : input.access_scope;

  db.prepare(
    `INSERT INTO profiles
      (id, username, email, full_name, password_hash, role, access_scope, active, session_version, created_at, last_login)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, NULL)`
  ).run(
    id,
    normalizedUsername,
    normalizedEmail,
    input.full_name.trim(),
    hashPassword(input.password),
    input.role,
    scope,
    nowIso
  );

  if (scope !== 'all' && input.grants && input.grants.length > 0) {
    replaceUserGrants(id, scope, input.grants);
  }

  return mapProfile(getInternalProfileById(id)!, getUserAccessGrants(id));
}

export function replaceUserGrants(
  userId: string,
  scope: AccessScope,
  grants: Array<{ master_table_id: string; record_id?: string | null }>
): void {
  const db = getDb();
  db.prepare('DELETE FROM user_access WHERE user_id = ?').run(userId);
  if (scope === 'all') return;

  const insertStmt = db.prepare(
    'INSERT OR IGNORE INTO user_access (id, user_id, master_table_id, record_id) VALUES (?, ?, ?, ?)'
  );
  for (const g of grants) {
    const recId = scope === 'tables' ? null : g.record_id ?? null;
    insertStmt.run(crypto.randomUUID(), userId, g.master_table_id, recId);
  }
}

export function updateProfileAccess(
  userId: string,
  input: {
    full_name?: string;
    email?: string;
    role?: UserRole;
    access_scope?: AccessScope;
    active?: boolean;
    grants?: Array<{ master_table_id: string; record_id?: string | null }>;
  }
): UserProfile {
  const db = getDb();
  const current = getInternalProfileById(userId);
  if (!current) throw new Error('User tidak ditemukan.');

  const nextRole = input.role ?? current.role;
  const nextActive = input.active !== undefined ? (input.active ? 1 : 0) : current.active;

  // Protect the last active Super Admin from losing super_admin role or being deactivated
  if (current.role === 'super_admin' && current.active === 1) {
    const stillActiveSuper = nextRole === 'super_admin' && nextActive === 1;
    if (!stillActiveSuper) {
      const otherActiveSupers = (
        db
          .prepare(
            "SELECT COUNT(*) as cnt FROM profiles WHERE role = 'super_admin' AND active = 1 AND id != ?"
          )
          .get(userId) as { cnt: number }
      ).cnt;
      if (otherActiveSupers === 0) {
        throw new Error('Tidak dapat menonaktifkan atau menurunkan role Super Admin aktif terakhir.');
      }
    }
  }

  const nextScope: AccessScope =
    nextRole === 'super_admin' ? 'all' : input.access_scope ?? current.access_scope;

  // Bump session_version if deactivated so existing sessions are immediately invalidated
  const nextSessionVersion = nextActive === 0 ? current.session_version + 1 : current.session_version;

  db.prepare(
    `UPDATE profiles
     SET full_name = ?, email = ?, role = ?, access_scope = ?, active = ?, session_version = ?
     WHERE id = ?`
  ).run(
    input.full_name !== undefined ? input.full_name.trim() : current.full_name,
    input.email !== undefined ? input.email.trim().toLowerCase() : current.email,
    nextRole,
    nextScope,
    nextActive,
    nextSessionVersion,
    userId
  );

  if (nextScope === 'all') {
    replaceUserGrants(userId, 'all', []);
  } else if (input.grants !== undefined) {
    replaceUserGrants(userId, nextScope, input.grants);
  }

  return mapProfile(getInternalProfileById(userId)!, getUserAccessGrants(userId));
}

export function resetProfilePassword(userId: string, newPassword: string): void {
  const db = getDb();
  const current = getInternalProfileById(userId);
  if (!current) throw new Error('User tidak ditemukan.');
  // Increment session_version to immediately invalidate all active sessions of this user
  db.prepare(
    'UPDATE profiles SET password_hash = ?, session_version = session_version + 1 WHERE id = ?'
  ).run(hashPassword(newPassword), userId);
}

export function recordLastLogin(userId: string): void {
  const db = getDb();
  db.prepare('UPDATE profiles SET last_login = ? WHERE id = ?').run(
    new Date().toISOString(),
    userId
  );
}

// ============================================================
// BRUTE-FORCE LOCKOUT (5 failed attempts = 15 minutes lock)
// ============================================================

const MAX_FAILED_LOGINS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

export function checkLoginLockout(username: string): {
  locked: boolean;
  lockedUntil: string | null;
  remainingMinutes: number;
} {
  const db = getDb();
  const key = username.trim().toLowerCase();
  const row = db
    .prepare('SELECT fail_count, locked_until FROM login_attempts WHERE username = ?')
    .get(key) as { fail_count: number; locked_until: string | null } | undefined;
  if (!row?.locked_until) {
    return { locked: false, lockedUntil: null, remainingMinutes: 0 };
  }
  const lockedMs = new Date(row.locked_until).getTime();
  const nowMs = Date.now();
  if (lockedMs > nowMs) {
    return {
      locked: true,
      lockedUntil: row.locked_until,
      remainingMinutes: Math.max(1, Math.ceil((lockedMs - nowMs) / 60000)),
    };
  }
  // Expired lockout -> reset
  db.prepare('DELETE FROM login_attempts WHERE username = ?').run(key);
  return { locked: false, lockedUntil: null, remainingMinutes: 0 };
}

export function registerFailedLogin(username: string): {
  failCount: number;
  locked: boolean;
  lockedUntil: string | null;
} {
  const db = getDb();
  const key = username.trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const existing = db
    .prepare('SELECT fail_count FROM login_attempts WHERE username = ?')
    .get(key) as { fail_count: number } | undefined;
  const nextCount = (existing?.fail_count ?? 0) + 1;
  const lockedUntil =
    nextCount >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_DURATION_MS).toISOString() : null;

  db.prepare(
    `INSERT INTO login_attempts (username, fail_count, locked_until, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(username) DO UPDATE SET
       fail_count = excluded.fail_count,
       locked_until = excluded.locked_until,
       updated_at = excluded.updated_at`
  ).run(key, nextCount, lockedUntil, nowIso);

  return {
    failCount: nextCount,
    locked: Boolean(lockedUntil),
    lockedUntil,
  };
}

export function clearLoginAttempts(username: string): void {
  const db = getDb();
  db.prepare('DELETE FROM login_attempts WHERE username = ?').run(username.trim().toLowerCase());
}

// ============================================================
// RBAC / RLS EQUIVALENT ACCESS CHECKS
// ============================================================

export function canAccessTable(user: UserProfile, tableId: string): boolean {
  if (!user.active) return false;
  if (user.role === 'super_admin' || user.access_scope === 'all') return true;
  const grants = user.access_grants ?? getUserAccessGrants(user.id);
  if (user.access_scope === 'tables') {
    return grants.some((g) => g.master_table_id === tableId && g.record_id === null);
  }
  // custom: allowed to see table if granted table-level or at least 1 record in it
  return grants.some((g) => g.master_table_id === tableId);
}

export function canAccessRecord(user: UserProfile, tableId: string, recordId: string): boolean {
  if (!user.active) return false;
  if (user.role === 'super_admin' || user.access_scope === 'all') return true;
  const grants = user.access_grants ?? getUserAccessGrants(user.id);
  if (user.access_scope === 'tables') {
    return grants.some((g) => g.master_table_id === tableId && g.record_id === null);
  }
  return grants.some(
    (g) => g.master_table_id === tableId && (g.record_id === null || g.record_id === recordId)
  );
}

export function canCreateRecords(user: UserProfile, tableId: string): boolean {
  if (user.role === 'super_admin') return true;
  if (user.role !== 'editor') return false;
  return canAccessTable(user, tableId);
}

export function canEditRecord(user: UserProfile, tableId: string, recordId: string): boolean {
  if (user.role === 'super_admin') return true;
  if (user.role !== 'editor') return false;
  return canAccessRecord(user, tableId, recordId);
}

// ============================================================
// MASTER TABLES CRUD
// ============================================================

interface RawMasterTableRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  primary_col_label: string;
  sort_order: number;
  is_default: number;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

function mapMasterTable(row: RawMasterTableRow, recordCount?: number): MasterTable {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    primary_col_label: row.primary_col_label,
    sort_order: row.sort_order,
    is_default: Boolean(row.is_default),
    is_demo: Boolean(row.is_demo),
    created_at: row.created_at,
    updated_at: row.updated_at,
    ...(recordCount !== undefined ? { record_count: recordCount } : {}),
  };
}

export function listMasterTablesForUser(user: UserProfile): MasterTable[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM master_tables ORDER BY sort_order ASC, created_at ASC')
    .all() as unknown as RawMasterTableRow[];

  const grants = user.access_grants ?? getUserAccessGrants(user.id);
  const visibleRows = rows.filter((r) => canAccessTable({ ...user, access_grants: grants }, r.id));

  return visibleRows.map((row) => {
    const records = listRecordsForTable(user, row.id);
    return mapMasterTable(row, records.length);
  });
}

export function getMasterTableById(tableId: string): MasterTable | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM master_tables WHERE id = ?').get(tableId) as
    | RawMasterTableRow
    | undefined;
  return row ? mapMasterTable(row) : null;
}

export function createMasterTable(input: {
  name: string;
  description?: string;
  primary_col_label?: string;
  template: TemplateKey;
  source_table_id?: string | null;
  is_default?: boolean;
}): { table: MasterTable; columns: TableColumn[] } {
  const db = getDb();
  const name = input.name.trim();
  if (!name) throw new Error('Nama Master Table wajib diisi.');

  const primaryLabel = (input.primary_col_label ?? '').trim() || 'Nama Item';
  const baseSlug = normalizeSlug(name);
  let slug = baseSlug;
  let suffix = 2;
  while (db.prepare('SELECT 1 FROM master_tables WHERE slug = ?').get(slug)) {
    slug = `${baseSlug}_${suffix++}`;
  }

  const maxSort = (
    db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM master_tables').get() as { m: number }
  ).m;

  let columnDrafts: ColumnDraft[] = [];
  if (input.template === 'duplicate') {
    if (!input.source_table_id) {
      throw new Error('Pilih Master Table sumber untuk duplikasi struktur.');
    }
    const sourceCols = listColumnsForTable(input.source_table_id);
    columnDrafts = sourceCols.map((c) => ({
      col_key: c.col_key,
      label: c.label,
      col_type: c.col_type,
      is_visible: c.is_visible,
      show_in_gantt: c.show_in_gantt,
    }));
  } else {
    columnDrafts = getTemplateColumns(input.template);
  }

  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();

  if (input.is_default) {
    db.prepare('UPDATE master_tables SET is_default = 0').run();
  }

  db.prepare(
    `INSERT INTO master_tables
      (id, slug, name, description, primary_col_label, sort_order, is_default, is_demo, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    id,
    slug,
    name,
    (input.description ?? '').trim(),
    primaryLabel,
    maxSort + 1,
    input.is_default ? 1 : 0,
    nowIso,
    nowIso
  );

  columnDrafts.forEach((col, idx) => {
    db.prepare(
      `INSERT INTO table_columns
        (id, master_table_id, col_key, label, col_type, sort_order, is_visible, show_in_gantt, is_core, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      crypto.randomUUID(),
      id,
      col.col_key,
      col.label,
      col.col_type,
      idx,
      col.is_visible ? 1 : 0,
      col.show_in_gantt ? 1 : 0,
      nowIso,
      nowIso
    );
  });

  return {
    table: getMasterTableById(id)!,
    columns: listColumnsForTable(id),
  };
}

export function updateMasterTable(
  tableId: string,
  input: {
    name?: string;
    description?: string;
    primary_col_label?: string;
    is_default?: boolean;
  }
): MasterTable {
  const db = getDb();
  const current = getMasterTableById(tableId);
  if (!current) throw new Error('Master Table tidak ditemukan.');

  const nextName = input.name !== undefined ? input.name.trim() : current.name;
  if (!nextName) throw new Error('Nama Master Table tidak boleh kosong.');

  const nextPrimary =
    input.primary_col_label !== undefined
      ? input.primary_col_label.trim() || 'Nama Item'
      : current.primary_col_label;

  if (input.is_default) {
    db.prepare('UPDATE master_tables SET is_default = 0').run();
  }

  db.prepare(
    `UPDATE master_tables
     SET name = ?, description = ?, primary_col_label = ?, is_default = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextName,
    input.description !== undefined ? input.description.trim() : current.description,
    nextPrimary,
    input.is_default !== undefined ? (input.is_default ? 1 : 0) : current.is_default ? 1 : 0,
    new Date().toISOString(),
    tableId
  );

  return getMasterTableById(tableId)!;
}

export function reorderMasterTables(orderedIds: string[]): void {
  const db = getDb();
  const stmt = db.prepare('UPDATE master_tables SET sort_order = ?, updated_at = ? WHERE id = ?');
  const nowIso = new Date().toISOString();
  orderedIds.forEach((id, idx) => {
    stmt.run(idx, nowIso, id);
  });
}

export function deleteMasterTable(tableId: string): void {
  const db = getDb();
  const total = (
    db.prepare('SELECT COUNT(*) as cnt FROM master_tables').get() as { cnt: number }
  ).cnt;
  if (total <= 1) {
    throw new Error('Minimal 1 Master Table harus tetap dipertahankan.');
  }
  const target = getMasterTableById(tableId);
  if (!target) throw new Error('Master Table tidak ditemukan.');

  db.prepare('DELETE FROM master_tables WHERE id = ?').run(tableId);

  if (target.is_default) {
    const first = db
      .prepare('SELECT id FROM master_tables ORDER BY sort_order ASC, created_at ASC LIMIT 1')
      .get() as { id: string } | undefined;
    if (first) {
      db.prepare('UPDATE master_tables SET is_default = 1 WHERE id = ?').run(first.id);
    }
  }
}

// ============================================================
// TABLE COLUMNS CRUD (ZERO LOCKED COLUMNS — ALL EDITABLE/DELETABLE)
// ============================================================

interface RawColumnRow {
  id: string;
  master_table_id: string;
  col_key: string;
  label: string;
  col_type: ColumnType;
  sort_order: number;
  is_visible: number;
  show_in_gantt: number;
  is_core: number;
  created_at: string;
  updated_at: string;
}

function mapColumn(row: RawColumnRow): TableColumn {
  return {
    id: row.id,
    master_table_id: row.master_table_id,
    col_key: row.col_key,
    label: row.label,
    col_type: row.col_type,
    sort_order: row.sort_order,
    is_visible: Boolean(row.is_visible),
    show_in_gantt: Boolean(row.show_in_gantt),
    is_core: false, // All columns are unlocked by specification
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function listColumnsForTable(tableId: string): TableColumn[] {
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT * FROM table_columns WHERE master_table_id = ? ORDER BY sort_order ASC, created_at ASC'
    )
    .all(tableId) as unknown as RawColumnRow[];
  return rows.map(mapColumn);
}

export function getColumnById(columnId: string): TableColumn | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM table_columns WHERE id = ?').get(columnId) as
    | RawColumnRow
    | undefined;
  return row ? mapColumn(row) : null;
}

export function createColumn(input: {
  master_table_id: string;
  label: string;
  col_key?: string;
  col_type: ColumnType;
  is_visible?: boolean;
  show_in_gantt?: boolean;
}): TableColumn {
  const db = getDb();
  const label = input.label.trim();
  if (!label) throw new Error('Label kolom wajib diisi.');

  const baseKey = normalizeSlug(input.col_key?.trim() || label);
  let colKey = baseKey;
  let suffix = 2;
  while (
    db
      .prepare('SELECT 1 FROM table_columns WHERE master_table_id = ? AND col_key = ?')
      .get(input.master_table_id, colKey)
  ) {
    colKey = `${baseKey}_${suffix++}`;
  }

  const maxSort = (
    db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM table_columns WHERE master_table_id = ?')
      .get(input.master_table_id) as { m: number }
  ).m;

  const isDateType =
    input.col_type === 'date' ||
    input.col_type === 'deadline_date' ||
    input.col_type === 'reminder_date';
  const showInGantt = isDateType ? Boolean(input.show_in_gantt) : false;

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO table_columns
      (id, master_table_id, col_key, label, col_type, sort_order, is_visible, show_in_gantt, is_core, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    id,
    input.master_table_id,
    colKey,
    label,
    input.col_type,
    maxSort + 1,
    input.is_visible !== false ? 1 : 0,
    showInGantt ? 1 : 0,
    nowIso,
    nowIso
  );

  return getColumnById(id)!;
}

export function updateColumn(
  columnId: string,
  input: {
    label?: string;
    col_type?: ColumnType;
    is_visible?: boolean;
    show_in_gantt?: boolean;
  }
): TableColumn {
  const db = getDb();
  const current = getColumnById(columnId);
  if (!current) throw new Error('Kolom tidak ditemukan.');

  const nextLabel = input.label !== undefined ? input.label.trim() : current.label;
  if (!nextLabel) throw new Error('Label kolom tidak boleh kosong.');

  const nextType = input.col_type ?? current.col_type;
  const isDateType =
    nextType === 'date' || nextType === 'deadline_date' || nextType === 'reminder_date';
  const nextShowInGantt = isDateType
    ? input.show_in_gantt !== undefined
      ? input.show_in_gantt
      : current.show_in_gantt
    : false;

  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE table_columns
     SET label = ?, col_type = ?, is_visible = ?, show_in_gantt = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextLabel,
    nextType,
    input.is_visible !== undefined ? (input.is_visible ? 1 : 0) : current.is_visible ? 1 : 0,
    nextShowInGantt ? 1 : 0,
    nowIso,
    columnId
  );

  // Tolerantly normalize existing record values when column type changes live
  if (nextType !== current.col_type) {
    const existingVals = db
      .prepare('SELECT id, value_text FROM record_values WHERE column_id = ?')
      .all(columnId) as Array<{ id: string; value_text: string | null }>;
    const updStmt = db.prepare(
      'UPDATE record_values SET value_text = ?, updated_at = ? WHERE id = ?'
    );
    for (const row of existingVals) {
      const normalized = normalizeValueForType(row.value_text, nextType);
      updStmt.run(normalized, nowIso, row.id);
    }
  }

  return getColumnById(columnId)!;
}

export function reorderColumns(masterTableId: string, orderedColumnIds: string[]): void {
  const db = getDb();
  const stmt = db.prepare(
    'UPDATE table_columns SET sort_order = ?, updated_at = ? WHERE id = ? AND master_table_id = ?'
  );
  const nowIso = new Date().toISOString();
  orderedColumnIds.forEach((colId, idx) => {
    stmt.run(idx, nowIso, colId, masterTableId);
  });
}

export function deleteColumn(columnId: string): TableColumn {
  const db = getDb();
  const existing = getColumnById(columnId);
  if (!existing) throw new Error('Kolom tidak ditemukan.');
  // Every column is freely deletable — even down to 0 columns without error
  db.prepare('DELETE FROM table_columns WHERE id = ?').run(columnId);
  return existing;
}

// ============================================================
// RECORDS & VALUES CRUD
// ============================================================

interface RawRecordRow {
  id: string;
  master_table_id: string;
  title: string;
  row_highlight: RowHighlight;
  is_closed: number;
  closed_date: string | null;
  closed_note: string;
  sort_order: number;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

interface RawRecordValueRow {
  id: string;
  record_id: string;
  column_id: string;
  value_text: string | null;
  is_closed: number;
  updated_at: string;
}

export function listRecordsForTable(user: UserProfile, masterTableId: string): RecordItem[] {
  const db = getDb();
  if (!canAccessTable(user, masterTableId)) return [];

  const recRows = db
    .prepare(
      'SELECT * FROM records WHERE master_table_id = ? ORDER BY sort_order ASC, created_at ASC'
    )
    .all(masterTableId) as unknown as RawRecordRow[];

  const grants = user.access_grants ?? getUserAccessGrants(user.id);
  const userWithGrants = { ...user, access_grants: grants };

  const visibleRecs = recRows.filter((r) => canAccessRecord(userWithGrants, masterTableId, r.id));
  if (visibleRecs.length === 0) return [];

  const recIds = visibleRecs.map((r) => r.id);
  const placeholders = recIds.map(() => '?').join(',');
  const valRows = db
    .prepare(`SELECT * FROM record_values WHERE record_id IN (${placeholders})`)
    .all(...recIds) as unknown as RawRecordValueRow[];

  const valsByRecord = new Map<
    string,
    Record<string, { value_text: string | null; is_closed: boolean }>
  >();
  for (const v of valRows) {
    const map = valsByRecord.get(v.record_id) ?? {};
    map[v.column_id] = { value_text: v.value_text, is_closed: Boolean(v.is_closed) };
    valsByRecord.set(v.record_id, map);
  }

  return visibleRecs.map((r) => ({
    id: r.id,
    master_table_id: r.master_table_id,
    title: r.title,
    row_highlight: r.row_highlight,
    is_closed: Boolean(r.is_closed),
    closed_date: r.closed_date,
    closed_note: r.closed_note,
    sort_order: r.sort_order,
    is_demo: Boolean(r.is_demo),
    created_at: r.created_at,
    updated_at: r.updated_at,
    values: valsByRecord.get(r.id) ?? {},
  }));
}

export function listAllRecordsSimpleForAdmin(): Array<{
  id: string;
  master_table_id: string;
  title: string;
}> {
  const db = getDb();
  return db
    .prepare('SELECT id, master_table_id, title FROM records ORDER BY sort_order ASC, created_at ASC')
    .all() as Array<{ id: string; master_table_id: string; title: string }>;
}

export function getRecordById(recordId: string): RecordItem | null {
  const db = getDb();
  const r = db.prepare('SELECT * FROM records WHERE id = ?').get(recordId) as
    | RawRecordRow
    | undefined;
  if (!r) return null;

  const valRows = db
    .prepare('SELECT * FROM record_values WHERE record_id = ?')
    .all(recordId) as unknown as RawRecordValueRow[];

  const values: Record<string, { value_text: string | null; is_closed: boolean }> = {};
  for (const v of valRows) {
    values[v.column_id] = { value_text: v.value_text, is_closed: Boolean(v.is_closed) };
  }

  return {
    id: r.id,
    master_table_id: r.master_table_id,
    title: r.title,
    row_highlight: r.row_highlight,
    is_closed: Boolean(r.is_closed),
    closed_date: r.closed_date,
    closed_note: r.closed_note,
    sort_order: r.sort_order,
    is_demo: Boolean(r.is_demo),
    created_at: r.created_at,
    updated_at: r.updated_at,
    values,
  };
}

export function createRecord(input: {
  master_table_id: string;
  title: string;
  row_highlight?: RowHighlight;
  is_closed?: boolean;
  closed_date?: string | null;
  closed_note?: string;
  values?: Record<string, { value_text?: string | null; is_closed?: boolean }>;
  is_demo?: boolean;
}): RecordItem {
  const db = getDb();
  const title = input.title.trim();
  if (!title) throw new Error('Kolom utama wajib diisi.');

  const columns = listColumnsForTable(input.master_table_id);
  const validation = validateAndNormalizeRecordValues(columns, input.values ?? {});
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Data tidak valid.');
  }

  const maxSort = (
    db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM records WHERE master_table_id = ?')
      .get(input.master_table_id) as { m: number }
  ).m;

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO records
      (id, master_table_id, title, row_highlight, is_closed, closed_date, closed_note, sort_order, is_demo, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.master_table_id,
    title,
    input.row_highlight ?? '',
    input.is_closed ? 1 : 0,
    input.is_closed ? input.closed_date ?? getTodayIso() : null,
    input.closed_note ?? '',
    maxSort + 1,
    input.is_demo ? 1 : 0,
    nowIso,
    nowIso
  );

  const insertVal = db.prepare(
    `INSERT INTO record_values (id, record_id, column_id, value_text, is_closed, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const col of columns) {
    const norm = validation.normalizedValues[col.id];
    if (norm && (norm.value_text !== null || norm.is_closed)) {
      insertVal.run(
        crypto.randomUUID(),
        id,
        col.id,
        norm.value_text,
        norm.is_closed ? 1 : 0,
        nowIso
      );
    }
  }

  return getRecordById(id)!;
}

export function updateRecord(
  recordId: string,
  input: {
    title?: string;
    row_highlight?: RowHighlight;
    is_closed?: boolean;
    closed_date?: string | null;
    closed_note?: string;
    values?: Record<string, { value_text?: string | null; is_closed?: boolean }>;
  }
): RecordItem {
  const db = getDb();
  const current = getRecordById(recordId);
  if (!current) throw new Error('Data tidak ditemukan.');

  const nextTitle = input.title !== undefined ? input.title.trim() : current.title;
  if (!nextTitle) throw new Error('Kolom utama tidak boleh kosong.');

  const columns = listColumnsForTable(current.master_table_id);

  // Merge existing values with patched values before running payment conditional validation
  const mergedRaw: Record<string, { value_text?: string | null; is_closed?: boolean }> = {};
  for (const col of columns) {
    const prev = current.values[col.id];
    const patch = input.values?.[col.id];
    mergedRaw[col.id] = {
      value_text: patch !== undefined && 'value_text' in patch ? patch.value_text : prev?.value_text ?? null,
      is_closed: patch !== undefined && 'is_closed' in patch ? patch.is_closed : prev?.is_closed ?? false,
    };
  }

  const validation = validateAndNormalizeRecordValues(columns, mergedRaw);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Data tidak valid.');
  }

  const nextClosed = input.is_closed !== undefined ? input.is_closed : current.is_closed;
  const nextClosedDate = nextClosed
    ? input.closed_date !== undefined
      ? input.closed_date
      : current.closed_date ?? getTodayIso()
    : null;
  const nextClosedNote = nextClosed
    ? input.closed_note !== undefined
      ? input.closed_note
      : current.closed_note
    : '';

  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE records
     SET title = ?, row_highlight = ?, is_closed = ?, closed_date = ?, closed_note = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextTitle,
    input.row_highlight !== undefined ? input.row_highlight : current.row_highlight,
    nextClosed ? 1 : 0,
    nextClosedDate,
    nextClosedNote,
    nowIso,
    recordId
  );

  const upsertVal = db.prepare(
    `INSERT INTO record_values (id, record_id, column_id, value_text, is_closed, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(record_id, column_id) DO UPDATE SET
       value_text = excluded.value_text,
       is_closed = excluded.is_closed,
       updated_at = excluded.updated_at`
  );

  for (const col of columns) {
    const norm = validation.normalizedValues[col.id];
    upsertVal.run(
      crypto.randomUUID(),
      recordId,
      col.id,
      norm?.value_text ?? null,
      norm?.is_closed ? 1 : 0,
      nowIso
    );
  }

  return getRecordById(recordId)!;
}

export function deleteRecord(recordId: string): RecordItem {
  const db = getDb();
  const existing = getRecordById(recordId);
  if (!existing) throw new Error('Data tidak ditemukan.');
  db.prepare('DELETE FROM records WHERE id = ?').run(recordId);
  return existing;
}

// ============================================================
// AUDIT LOGS & AUTO-PURGE
// ============================================================

export function writeAuditLog(entry: {
  username: string;
  role: string;
  master_table_name?: string;
  action: string;
  target?: string;
  detail?: string;
  ip?: string;
  timestamp?: string;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO audit_logs
      (timestamp, username, role, master_table_name, action, target, detail, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.timestamp ?? new Date().toISOString(),
    entry.username,
    entry.role,
    entry.master_table_name ?? '',
    entry.action,
    entry.target ?? '',
    entry.detail ?? '',
    entry.ip ?? ''
  );
}

export function queryAuditLogs(filters: {
  master_table_name?: string;
  action?: string;
  username?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}): { items: AuditLog[]; total: number; page: number; pageSize: number } {
  const db = getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (filters.master_table_name?.trim()) {
    conditions.push('master_table_name = ?');
    params.push(filters.master_table_name.trim());
  }
  if (filters.action?.trim()) {
    conditions.push('action = ?');
    params.push(filters.action.trim());
  }
  if (filters.username?.trim()) {
    conditions.push('LOWER(username) LIKE LOWER(?)');
    params.push(`%${filters.username.trim()}%`);
  }
  if (filters.date_from?.trim()) {
    conditions.push('timestamp >= ?');
    params.push(`${filters.date_from.trim()}T00:00:00.000Z`);
  }
  if (filters.date_to?.trim()) {
    conditions.push('timestamp <= ?');
    params.push(`${filters.date_to.trim()}T23:59:59.999Z`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(10, filters.page_size ?? 25));
  const offset = (page - 1) * pageSize;

  const total = (
    db.prepare(`SELECT COUNT(*) as cnt FROM audit_logs ${where}`).get(...params) as { cnt: number }
  ).cnt;

  const items = db
    .prepare(
      `SELECT id, timestamp, username, role, master_table_name, action, target, detail, ip
       FROM audit_logs ${where}
       ORDER BY timestamp DESC, id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset) as unknown as AuditLog[];

  return { items, total, page, pageSize };
}

export function purgeOldAuditLogs(retentionDays?: number): number {
  const db = getDb();
  const days = Math.max(
    1,
    retentionDays ?? Number(process.env.APP_AUDIT_RETENTION_DAYS || '180')
  );
  const cutoffIso = new Date(Date.now() - days * 86400 * 1000).toISOString();
  const result = db.prepare('DELETE FROM audit_logs WHERE timestamp < ?').run(cutoffIso);
  return Number(result.changes ?? 0);
}

// ============================================================
// DEMO DATA PURGE (SAFE — NEVER TOUCHES REAL DATA)
// ============================================================

export function purgeDemoData(): { deletedRecords: number; deletedTables: number } {
  const db = getDb();
  const recRes = db.prepare('DELETE FROM records WHERE is_demo = 1').run();
  const deletedRecords = Number(recRes.changes ?? 0);

  let deletedTables = 0;
  const demoTables = db
    .prepare('SELECT id, is_default FROM master_tables WHERE is_demo = 1')
    .all() as Array<{ id: string; is_default: number }>;

  for (const dt of demoTables) {
    const realRecCount = (
      db
        .prepare('SELECT COUNT(*) as cnt FROM records WHERE master_table_id = ? AND is_demo = 0')
        .get(dt.id) as { cnt: number }
    ).cnt;
    const totalTables = (
      db.prepare('SELECT COUNT(*) as cnt FROM master_tables').get() as { cnt: number }
    ).cnt;

    if (realRecCount === 0 && totalTables > 1) {
      db.prepare('DELETE FROM master_tables WHERE id = ?').run(dt.id);
      deletedTables += 1;
    } else {
      // Keep the table (either contains real records or is the only table) and clear demo flag
      db.prepare('UPDATE master_tables SET is_demo = 0 WHERE id = ?').run(dt.id);
    }
  }

  return { deletedRecords, deletedTables };
}
