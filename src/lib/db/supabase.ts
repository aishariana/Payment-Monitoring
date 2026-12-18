import {
  getTodayIso,
  normalizeValueForType,
  validateAndNormalizeRecordValues,
} from '../calculations';
import { normalizeSlug } from '../security';
import { getSupabaseAdminClient } from '../supabase/server';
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

function shiftIsoDate(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

let seedChecked = false;

async function ensureSeededDemo(): Promise<void> {
  if (seedChecked) return;
  const sb = getSupabaseAdminClient();
  const { count, error } = await sb
    .from('master_tables')
    .select('id', { count: 'exact', head: true });
  if (error) {
    // Table might not be migrated yet; let caller surface clear error if needed
    return;
  }
  seedChecked = true;
  if ((count ?? 0) > 0) return;

  const todayIso = getTodayIso();
  const { data: createdTable, error: tErr } = await sb
    .from('master_tables')
    .insert({
      slug: 'tagihan_invoice_hotel',
      name: 'Tagihan & Invoice Hotel',
      description: 'Pemantauan tagihan dan invoice operasional properti hotel',
      primary_col_label: 'Nama Entitas',
      sort_order: 0,
      is_default: true,
      is_demo: true,
    })
    .select('*')
    .single();

  if (tErr || !createdTable) return;

  const { data: createdCols } = await sb
    .from('table_columns')
    .insert(
      HOTEL_INVOICE_COLUMNS.map((col, idx) => ({
        master_table_id: createdTable.id,
        col_key: col.col_key,
        label: col.label,
        col_type: col.col_type,
        sort_order: idx,
        is_visible: col.is_visible,
        show_in_gantt: col.show_in_gantt,
        is_core: false,
      }))
    )
    .select('id, col_key');

  const colIdByKey = Object.fromEntries(
    (createdCols ?? []).map((c: { id: string; col_key: string }) => [c.col_key, c.id])
  );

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

  for (let idx = 0; idx < sampleRows.length; idx++) {
    const sample = sampleRows[idx];
    const { data: rec } = await sb
      .from('records')
      .insert({
        master_table_id: createdTable.id,
        title: sample.title,
        row_highlight: sample.highlight,
        is_closed: false,
        closed_date: null,
        closed_note: '',
        sort_order: idx,
        is_demo: true,
      })
      .select('id')
      .single();

    if (!rec) continue;
    const valInserts = Object.entries(sample.vals)
      .map(([colKey, valueText]) => {
        const colId = colIdByKey[colKey];
        if (!colId) return null;
        return {
          record_id: rec.id,
          column_id: colId,
          value_text: valueText,
          is_closed: false,
        };
      })
      .filter(
      (
        x
      ): x is {
        record_id: string;
        column_id: string;
        value_text: string | null;
        is_closed: boolean;
      } => x !== null
    );

    if (valInserts.length > 0) {
      await sb.from('record_values').insert(valInserts);
    }
  }
}

// ============================================================
// PROFILES & ACCESS
// ============================================================

export async function countProfiles(): Promise<number> {
  const sb = getSupabaseAdminClient();
  const { count, error } = await sb
    .from('profiles')
    .select('id', { count: 'exact', head: true });
  if (error) {
    throw new Error(`Supabase profiles error: ${error.message}`);
  }
  return count ?? 0;
}

export async function getUserAccessGrants(userId: string): Promise<UserAccessGrant[]> {
  const sb = getSupabaseAdminClient();
  const { data } = await sb
    .from('user_access')
    .select('id, user_id, master_table_id, record_id')
    .eq('user_id', userId);
  return (data ?? []) as UserAccessGrant[];
}

export async function getProfileById(id: string): Promise<(UserProfile & { session_version: number }) | null> {
  const sb = getSupabaseAdminClient();
  const { data, error } = await sb
    .from('profiles')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return null;
  const grants = await getUserAccessGrants(data.id);
  return {
    ...(data as UserProfile & { session_version: number }),
    session_version: Number(data.session_version ?? 1),
    access_grants: grants,
  };
}

export async function getProfileByUsername(
  username: string
): Promise<(UserProfile & { session_version: number }) | null> {
  const sb = getSupabaseAdminClient();
  const { data, error } = await sb
    .from('profiles')
    .select('*')
    .ilike('username', username.trim())
    .maybeSingle();
  if (error || !data) return null;
  const grants = await getUserAccessGrants(data.id);
  return {
    ...(data as UserProfile & { session_version: number }),
    session_version: Number(data.session_version ?? 1),
    access_grants: grants,
  };
}

export async function listProfilesWithGrants(): Promise<UserProfile[]> {
  const sb = getSupabaseAdminClient();
  const [{ data: profiles }, { data: allGrants }] = await Promise.all([
    sb.from('profiles').select('*').order('created_at', { ascending: true }),
    sb.from('user_access').select('id, user_id, master_table_id, record_id'),
  ]);

  const grantsByUser = new Map<string, UserAccessGrant[]>();
  for (const g of (allGrants ?? []) as UserAccessGrant[]) {
    const arr = grantsByUser.get(g.user_id) ?? [];
    arr.push(g);
    grantsByUser.set(g.user_id, arr);
  }

  return ((profiles ?? []) as UserProfile[]).map((p) => ({
    ...p,
    access_grants: grantsByUser.get(p.id) ?? [],
  }));
}

export async function replaceUserGrants(
  userId: string,
  scope: AccessScope,
  grants: Array<{ master_table_id: string; record_id?: string | null }>
): Promise<void> {
  const sb = getSupabaseAdminClient();
  await sb.from('user_access').delete().eq('user_id', userId);
  if (scope === 'all' || grants.length === 0) return;

  const rows = grants.map((g) => ({
    user_id: userId,
    master_table_id: g.master_table_id,
    record_id: scope === 'tables' ? null : g.record_id ?? null,
  }));

  // Deduplicate before insert
  const seen = new Set<string>();
  const uniqueRows = rows.filter((r) => {
    const k = `${r.master_table_id}::${r.record_id ?? 'NULL'}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  if (uniqueRows.length > 0) {
    await sb.from('user_access').insert(uniqueRows);
  }
}

export async function createSupabaseUserProfile(input: {
  username: string;
  email: string;
  full_name: string;
  password: string;
  role: UserRole;
  access_scope: AccessScope;
  grants?: Array<{ master_table_id: string; record_id?: string | null }>;
}): Promise<UserProfile> {
  const sb = getSupabaseAdminClient();
  const normalizedUsername = input.username.trim();
  const normalizedEmail = input.email.trim().toLowerCase();
  const scope: AccessScope = input.role === 'super_admin' ? 'all' : input.access_scope;

  // Check duplicate username first for clean message
  const existingUsername = await getProfileByUsername(normalizedUsername);
  if (existingUsername) {
    throw new Error('Username sudah terdaftar.');
  }

  const { data: authData, error: authErr } = await sb.auth.admin.createUser({
    email: normalizedEmail,
    password: input.password,
    email_confirm: true,
    user_metadata: {
      username: normalizedUsername,
      full_name: input.full_name.trim(),
      session_version: 1,
    },
  });

  if (authErr || !authData.user) {
    const msg = authErr?.message || 'Gagal membuat akun Supabase Auth.';
    if (/already.*registered|exists/i.test(msg)) {
      throw new Error('Email sudah terdaftar.');
    }
    throw new Error(msg);
  }

  const userId = authData.user.id;
  const { error: profErr } = await sb.from('profiles').insert({
    id: userId,
    username: normalizedUsername,
    email: normalizedEmail,
    full_name: input.full_name.trim(),
    role: input.role,
    access_scope: scope,
    active: true,
    session_version: 1,
  });

  if (profErr) {
    await sb.auth.admin.deleteUser(userId).catch(() => undefined);
    throw new Error(profErr.message);
  }

  if (scope !== 'all' && input.grants && input.grants.length > 0) {
    await replaceUserGrants(userId, scope, input.grants);
  }

  return (await getProfileById(userId))!;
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
  const sb = getSupabaseAdminClient();
  const current = await getProfileById(userId);
  if (!current) throw new Error('User tidak ditemukan.');

  const nextRole = input.role ?? current.role;
  const nextActive = input.active !== undefined ? input.active : current.active;

  if (current.role === 'super_admin' && current.active) {
    const stillActiveSuper = nextRole === 'super_admin' && nextActive;
    if (!stillActiveSuper) {
      const { count } = await sb
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'super_admin')
        .eq('active', true)
        .neq('id', userId);
      if ((count ?? 0) === 0) {
        throw new Error('Tidak dapat menonaktifkan atau menurunkan role Super Admin aktif terakhir.');
      }
    }
  }

  const nextScope: AccessScope =
    nextRole === 'super_admin' ? 'all' : input.access_scope ?? current.access_scope;
  const nextEmail = input.email !== undefined ? input.email.trim().toLowerCase() : current.email;
  const nextSessionVersion = !nextActive ? current.session_version + 1 : current.session_version;

  if (input.email && nextEmail !== current.email) {
    const { error: eErr } = await sb.auth.admin.updateUserById(userId, { email: nextEmail });
    if (eErr) throw new Error(eErr.message);
  }

  if (!nextActive) {
    await sb.auth.admin.signOut(userId).catch(() => undefined);
  }

  const { error: upErr } = await sb
    .from('profiles')
    .update({
      full_name: input.full_name !== undefined ? input.full_name.trim() : current.full_name,
      email: nextEmail,
      role: nextRole,
      access_scope: nextScope,
      active: nextActive,
      session_version: nextSessionVersion,
    })
    .eq('id', userId);

  if (upErr) throw new Error(upErr.message);

  if (nextScope === 'all') {
    await replaceUserGrants(userId, 'all', []);
  } else if (input.grants !== undefined) {
    await replaceUserGrants(userId, nextScope, input.grants);
  }

  return (await getProfileById(userId))!;
}

export async function resetProfilePassword(userId: string, newPassword: string): Promise<void> {
  const sb = getSupabaseAdminClient();
  const current = await getProfileById(userId);
  if (!current) throw new Error('User tidak ditemukan.');

  const { error } = await sb.auth.admin.updateUserById(userId, {
    password: newPassword,
  });
  if (error) throw new Error(error.message);

  await sb
    .from('profiles')
    .update({ session_version: current.session_version + 1 })
    .eq('id', userId);

  await sb.auth.admin.signOut(userId).catch(() => undefined);
}

export async function recordLastLogin(userId: string): Promise<void> {
  const sb = getSupabaseAdminClient();
  await sb
    .from('profiles')
    .update({ last_login: new Date().toISOString() })
    .eq('id', userId);
}

// ============================================================
// BRUTE-FORCE LOCKOUT
// ============================================================

const MAX_FAILED_LOGINS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

export async function checkLoginLockout(username: string): Promise<{
  locked: boolean;
  lockedUntil: string | null;
  remainingMinutes: number;
}> {
  const sb = getSupabaseAdminClient();
  const key = username.trim().toLowerCase();
  const { data } = await sb
    .from('login_attempts')
    .select('fail_count, locked_until')
    .eq('username', key)
    .maybeSingle();

  if (!data?.locked_until) {
    return { locked: false, lockedUntil: null, remainingMinutes: 0 };
  }
  const lockedMs = new Date(data.locked_until).getTime();
  const nowMs = Date.now();
  if (lockedMs > nowMs) {
    return {
      locked: true,
      lockedUntil: data.locked_until,
      remainingMinutes: Math.max(1, Math.ceil((lockedMs - nowMs) / 60000)),
    };
  }
  await sb.from('login_attempts').delete().eq('username', key);
  return { locked: false, lockedUntil: null, remainingMinutes: 0 };
}

export async function registerFailedLogin(username: string): Promise<{
  failCount: number;
  locked: boolean;
  lockedUntil: string | null;
}> {
  const sb = getSupabaseAdminClient();
  const key = username.trim().toLowerCase();
  const { data: existing } = await sb
    .from('login_attempts')
    .select('fail_count')
    .eq('username', key)
    .maybeSingle();

  const nextCount = (existing?.fail_count ?? 0) + 1;
  const lockedUntil =
    nextCount >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_DURATION_MS).toISOString() : null;

  await sb.from('login_attempts').upsert(
    {
      username: key,
      fail_count: nextCount,
      locked_until: lockedUntil,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'username' }
  );

  return {
    failCount: nextCount,
    locked: Boolean(lockedUntil),
    lockedUntil,
  };
}

export async function clearLoginAttempts(username: string): Promise<void> {
  const sb = getSupabaseAdminClient();
  await sb.from('login_attempts').delete().eq('username', username.trim().toLowerCase());
}

// ============================================================
// RBAC ACCESS CHECKS
// ============================================================

export async function canAccessTable(user: UserProfile, tableId: string): Promise<boolean> {
  if (!user.active) return false;
  if (user.role === 'super_admin' || user.access_scope === 'all') return true;
  const grants = user.access_grants ?? (await getUserAccessGrants(user.id));
  if (user.access_scope === 'tables') {
    return grants.some((g) => g.master_table_id === tableId && g.record_id === null);
  }
  return grants.some((g) => g.master_table_id === tableId);
}

export async function canAccessRecord(
  user: UserProfile,
  tableId: string,
  recordId: string
): Promise<boolean> {
  if (!user.active) return false;
  if (user.role === 'super_admin' || user.access_scope === 'all') return true;
  const grants = user.access_grants ?? (await getUserAccessGrants(user.id));
  if (user.access_scope === 'tables') {
    return grants.some((g) => g.master_table_id === tableId && g.record_id === null);
  }
  return grants.some(
    (g) => g.master_table_id === tableId && (g.record_id === null || g.record_id === recordId)
  );
}

export async function canCreateRecords(user: UserProfile, tableId: string): Promise<boolean> {
  if (user.role === 'super_admin') return true;
  if (user.role !== 'editor') return false;
  return canAccessTable(user, tableId);
}

export async function canEditRecord(
  user: UserProfile,
  tableId: string,
  recordId: string
): Promise<boolean> {
  if (user.role === 'super_admin') return true;
  if (user.role !== 'editor') return false;
  return canAccessRecord(user, tableId, recordId);
}

// ============================================================
// MASTER TABLES CRUD
// ============================================================

export async function listMasterTablesForUser(user: UserProfile): Promise<MasterTable[]> {
  await ensureSeededDemo();
  const sb = getSupabaseAdminClient();
  const { data: rows } = await sb
    .from('master_tables')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  const grants = user.access_grants ?? (await getUserAccessGrants(user.id));
  const userWithGrants = { ...user, access_grants: grants };

  const visibleTables: MasterTable[] = [];
  for (const row of (rows ?? []) as MasterTable[]) {
    if (await canAccessTable(userWithGrants, row.id)) {
      const records = await listRecordsForTable(userWithGrants, row.id);
      visibleTables.push({ ...row, record_count: records.length });
    }
  }
  return visibleTables;
}

export async function getMasterTableById(tableId: string): Promise<MasterTable | null> {
  await ensureSeededDemo();
  const sb = getSupabaseAdminClient();
  const { data } = await sb
    .from('master_tables')
    .select('*')
    .eq('id', tableId)
    .maybeSingle();
  return (data as MasterTable | null) ?? null;
}

export async function createMasterTable(input: {
  name: string;
  description?: string;
  primary_col_label?: string;
  template: TemplateKey;
  source_table_id?: string | null;
  is_default?: boolean;
}): Promise<{ table: MasterTable; columns: TableColumn[] }> {
  const sb = getSupabaseAdminClient();
  const name = input.name.trim();
  if (!name) throw new Error('Nama Master Table wajib diisi.');

  const primaryLabel = (input.primary_col_label ?? '').trim() || 'Nama Item';
  const baseSlug = normalizeSlug(name);
  let slug = baseSlug;
  let suffix = 2;
  while (true) {
    const { data: exists } = await sb
      .from('master_tables')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (!exists) break;
    slug = `${baseSlug}_${suffix++}`;
  }

  const { data: maxRow } = await sb
    .from('master_tables')
    .select('sort_order')
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextSort = ((maxRow as { sort_order?: number } | null)?.sort_order ?? -1) + 1;

  let columnDrafts: ColumnDraft[] = [];
  if (input.template === 'duplicate') {
    if (!input.source_table_id) {
      throw new Error('Pilih Master Table sumber untuk duplikasi struktur.');
    }
    const sourceCols = await listColumnsForTable(input.source_table_id);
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

  if (input.is_default) {
    await sb.from('master_tables').update({ is_default: false }).neq('id', '00000000-0000-0000-0000-000000000000');
  }

  const { data: table, error } = await sb
    .from('master_tables')
    .insert({
      slug,
      name,
      description: (input.description ?? '').trim(),
      primary_col_label: primaryLabel,
      sort_order: nextSort,
      is_default: Boolean(input.is_default),
      is_demo: false,
    })
    .select('*')
    .single();

  if (error || !table) {
    throw new Error(error?.message || 'Gagal membuat Master Table.');
  }

  if (columnDrafts.length > 0) {
    await sb.from('table_columns').insert(
      columnDrafts.map((col, idx) => ({
        master_table_id: table.id,
        col_key: col.col_key,
        label: col.label,
        col_type: col.col_type,
        sort_order: idx,
        is_visible: col.is_visible,
        show_in_gantt: col.show_in_gantt,
        is_core: false,
      }))
    );
  }

  return {
    table: table as MasterTable,
    columns: await listColumnsForTable(table.id),
  };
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
  const sb = getSupabaseAdminClient();
  const current = await getMasterTableById(tableId);
  if (!current) throw new Error('Master Table tidak ditemukan.');

  const nextName = input.name !== undefined ? input.name.trim() : current.name;
  if (!nextName) throw new Error('Nama Master Table tidak boleh kosong.');

  const nextPrimary =
    input.primary_col_label !== undefined
      ? input.primary_col_label.trim() || 'Nama Item'
      : current.primary_col_label;

  if (input.is_default) {
    await sb.from('master_tables').update({ is_default: false }).neq('id', tableId);
  }

  const { data, error } = await sb
    .from('master_tables')
    .update({
      name: nextName,
      description: input.description !== undefined ? input.description.trim() : current.description,
      primary_col_label: nextPrimary,
      is_default: input.is_default !== undefined ? input.is_default : current.is_default,
      updated_at: new Date().toISOString(),
    })
    .eq('id', tableId)
    .select('*')
    .single();

  if (error || !data) throw new Error(error?.message || 'Gagal memperbarui Master Table.');
  return data as MasterTable;
}

export async function reorderMasterTables(orderedIds: string[]): Promise<void> {
  const sb = getSupabaseAdminClient();
  const nowIso = new Date().toISOString();
  await Promise.all(
    orderedIds.map((id, idx) =>
      sb.from('master_tables').update({ sort_order: idx, updated_at: nowIso }).eq('id', id)
    )
  );
}

export async function deleteMasterTable(tableId: string): Promise<void> {
  const sb = getSupabaseAdminClient();
  const { count } = await sb
    .from('master_tables')
    .select('id', { count: 'exact', head: true });
  if ((count ?? 0) <= 1) {
    throw new Error('Minimal 1 Master Table harus tetap dipertahankan.');
  }

  const target = await getMasterTableById(tableId);
  if (!target) throw new Error('Master Table tidak ditemukan.');

  await sb.from('master_tables').delete().eq('id', tableId);

  if (target.is_default) {
    const { data: first } = await sb
      .from('master_tables')
      .select('id')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (first?.id) {
      await sb.from('master_tables').update({ is_default: true }).eq('id', first.id);
    }
  }
}

// ============================================================
// TABLE COLUMNS CRUD (ZERO LOCKED COLUMNS)
// ============================================================

export async function listColumnsForTable(tableId: string): Promise<TableColumn[]> {
  const sb = getSupabaseAdminClient();
  const { data } = await sb
    .from('table_columns')
    .select('*')
    .eq('master_table_id', tableId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  return ((data ?? []) as TableColumn[]).map((c) => ({ ...c, is_core: false }));
}

export async function getColumnById(columnId: string): Promise<TableColumn | null> {
  const sb = getSupabaseAdminClient();
  const { data } = await sb
    .from('table_columns')
    .select('*')
    .eq('id', columnId)
    .maybeSingle();
  return data ? { ...(data as TableColumn), is_core: false } : null;
}

export async function createColumn(input: {
  master_table_id: string;
  label: string;
  col_key?: string;
  col_type: ColumnType;
  is_visible?: boolean;
  show_in_gantt?: boolean;
}): Promise<TableColumn> {
  const sb = getSupabaseAdminClient();
  const label = input.label.trim();
  if (!label) throw new Error('Label kolom wajib diisi.');

  const baseKey = normalizeSlug(input.col_key?.trim() || label);
  let colKey = baseKey;
  let suffix = 2;
  while (true) {
    const { data: exists } = await sb
      .from('table_columns')
      .select('id')
      .eq('master_table_id', input.master_table_id)
      .eq('col_key', colKey)
      .maybeSingle();
    if (!exists) break;
    colKey = `${baseKey}_${suffix++}`;
  }

  const { data: maxRow } = await sb
    .from('table_columns')
    .select('sort_order')
    .eq('master_table_id', input.master_table_id)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextSort = ((maxRow as { sort_order?: number } | null)?.sort_order ?? -1) + 1;

  const isDateType =
    input.col_type === 'date' ||
    input.col_type === 'deadline_date' ||
    input.col_type === 'reminder_date';
  const showInGantt = isDateType ? Boolean(input.show_in_gantt) : false;

  const { data, error } = await sb
    .from('table_columns')
    .insert({
      master_table_id: input.master_table_id,
      col_key: colKey,
      label,
      col_type: input.col_type,
      sort_order: nextSort,
      is_visible: input.is_visible !== false,
      show_in_gantt: showInGantt,
      is_core: false,
    })
    .select('*')
    .single();

  if (error || !data) throw new Error(error?.message || 'Gagal menambah kolom.');
  return { ...(data as TableColumn), is_core: false };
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
  const sb = getSupabaseAdminClient();
  const current = await getColumnById(columnId);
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
  const { data, error } = await sb
    .from('table_columns')
    .update({
      label: nextLabel,
      col_type: nextType,
      is_visible: input.is_visible !== undefined ? input.is_visible : current.is_visible,
      show_in_gantt: nextShowInGantt,
      updated_at: nowIso,
    })
    .eq('id', columnId)
    .select('*')
    .single();

  if (error || !data) throw new Error(error?.message || 'Gagal memperbarui kolom.');

  if (nextType !== current.col_type) {
    const { data: existingVals } = await sb
      .from('record_values')
      .select('id, value_text')
      .eq('column_id', columnId);
    for (const row of (existingVals ?? []) as Array<{ id: string; value_text: string | null }>) {
      const normalized = normalizeValueForType(row.value_text, nextType);
      await sb
        .from('record_values')
        .update({ value_text: normalized, updated_at: nowIso })
        .eq('id', row.id);
    }
  }

  return { ...(data as TableColumn), is_core: false };
}

export async function reorderColumns(
  masterTableId: string,
  orderedColumnIds: string[]
): Promise<void> {
  const sb = getSupabaseAdminClient();
  const nowIso = new Date().toISOString();
  await Promise.all(
    orderedColumnIds.map((colId, idx) =>
      sb
        .from('table_columns')
        .update({ sort_order: idx, updated_at: nowIso })
        .eq('id', colId)
        .eq('master_table_id', masterTableId)
    )
  );
}

export async function deleteColumn(columnId: string): Promise<TableColumn> {
  const sb = getSupabaseAdminClient();
  const existing = await getColumnById(columnId);
  if (!existing) throw new Error('Kolom tidak ditemukan.');
  await sb.from('table_columns').delete().eq('id', columnId);
  return existing;
}

// ============================================================
// RECORDS & VALUES CRUD
// ============================================================

export async function listRecordsForTable(
  user: UserProfile,
  masterTableId: string
): Promise<RecordItem[]> {
  if (!(await canAccessTable(user, masterTableId))) return [];
  const sb = getSupabaseAdminClient();

  const { data: recRows } = await sb
    .from('records')
    .select('*')
    .eq('master_table_id', masterTableId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  const grants = user.access_grants ?? (await getUserAccessGrants(user.id));
  const userWithGrants = { ...user, access_grants: grants };

  const visibleRecs: Array<Omit<RecordItem, 'values'>> = [];
  for (const r of (recRows ?? []) as Array<Omit<RecordItem, 'values'>>) {
    if (await canAccessRecord(userWithGrants, masterTableId, r.id)) {
      visibleRecs.push(r);
    }
  }
  if (visibleRecs.length === 0) return [];

  const recIds = visibleRecs.map((r) => r.id);
  const valsByRecord = new Map<
    string,
    Record<string, { value_text: string | null; is_closed: boolean }>
  >();

  // Fetch record_values in chunks of 200 record IDs to avoid URL query limits
  for (let i = 0; i < recIds.length; i += 200) {
    const chunk = recIds.slice(i, i + 200);
    const { data: valRows } = await sb
      .from('record_values')
      .select('record_id, column_id, value_text, is_closed')
      .in('record_id', chunk);

    for (const v of (valRows ?? []) as Array<{
      record_id: string;
      column_id: string;
      value_text: string | null;
      is_closed: boolean;
    }>) {
      const map = valsByRecord.get(v.record_id) ?? {};
      map[v.column_id] = { value_text: v.value_text, is_closed: Boolean(v.is_closed) };
      valsByRecord.set(v.record_id, map);
    }
  }

  return visibleRecs.map((r) => ({
    ...r,
    values: valsByRecord.get(r.id) ?? {},
  }));
}

export async function listAllRecordsSimpleForAdmin(): Promise<
  Array<{ id: string; master_table_id: string; title: string }>
> {
  const sb = getSupabaseAdminClient();
  const { data } = await sb
    .from('records')
    .select('id, master_table_id, title')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  return (data ?? []) as Array<{ id: string; master_table_id: string; title: string }>;
}

export async function getRecordById(recordId: string): Promise<RecordItem | null> {
  const sb = getSupabaseAdminClient();
  const { data: r } = await sb
    .from('records')
    .select('*')
    .eq('id', recordId)
    .maybeSingle();
  if (!r) return null;

  const { data: valRows } = await sb
    .from('record_values')
    .select('column_id, value_text, is_closed')
    .eq('record_id', recordId);

  const values: Record<string, { value_text: string | null; is_closed: boolean }> = {};
  for (const v of (valRows ?? []) as Array<{
    column_id: string;
    value_text: string | null;
    is_closed: boolean;
  }>) {
    values[v.column_id] = { value_text: v.value_text, is_closed: Boolean(v.is_closed) };
  }

  return { ...(r as Omit<RecordItem, 'values'>), values };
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
  const sb = getSupabaseAdminClient();
  const title = input.title.trim();
  if (!title) throw new Error('Kolom utama wajib diisi.');

  const columns = await listColumnsForTable(input.master_table_id);
  const validation = validateAndNormalizeRecordValues(columns, input.values ?? {});
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Data tidak valid.');
  }

  const { data: maxRow } = await sb
    .from('records')
    .select('sort_order')
    .eq('master_table_id', input.master_table_id)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextSort = ((maxRow as { sort_order?: number } | null)?.sort_order ?? -1) + 1;

  const { data: rec, error } = await sb
    .from('records')
    .insert({
      master_table_id: input.master_table_id,
      title,
      row_highlight: input.row_highlight ?? '',
      is_closed: Boolean(input.is_closed),
      closed_date: input.is_closed ? input.closed_date ?? getTodayIso() : null,
      closed_note: input.closed_note ?? '',
      sort_order: nextSort,
      is_demo: Boolean(input.is_demo),
    })
    .select('id')
    .single();

  if (error || !rec) throw new Error(error?.message || 'Gagal menambah data.');

  const valRows = columns
    .map((col) => {
      const norm = validation.normalizedValues[col.id];
      if (!norm || (norm.value_text === null && !norm.is_closed)) return null;
      return {
        record_id: rec.id,
        column_id: col.id,
        value_text: norm.value_text,
        is_closed: Boolean(norm.is_closed),
      };
    })
    .filter(
      (
        x
      ): x is {
        record_id: string;
        column_id: string;
        value_text: string | null;
        is_closed: boolean;
      } => x !== null
    );

  if (valRows.length > 0) {
    await sb.from('record_values').insert(valRows);
  }

  return (await getRecordById(rec.id))!;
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
  const sb = getSupabaseAdminClient();
  const current = await getRecordById(recordId);
  if (!current) throw new Error('Data tidak ditemukan.');

  const nextTitle = input.title !== undefined ? input.title.trim() : current.title;
  if (!nextTitle) throw new Error('Kolom utama tidak boleh kosong.');

  const columns = await listColumnsForTable(current.master_table_id);

  const mergedRaw: Record<string, { value_text?: string | null; is_closed?: boolean }> = {};
  for (const col of columns) {
    const prev = current.values[col.id];
    const patch = input.values?.[col.id];
    mergedRaw[col.id] = {
      value_text:
        patch !== undefined && 'value_text' in patch
          ? patch.value_text
          : prev?.value_text ?? null,
      is_closed:
        patch !== undefined && 'is_closed' in patch
          ? patch.is_closed
          : prev?.is_closed ?? false,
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
  const { error } = await sb
    .from('records')
    .update({
      title: nextTitle,
      row_highlight: input.row_highlight !== undefined ? input.row_highlight : current.row_highlight,
      is_closed: nextClosed,
      closed_date: nextClosedDate,
      closed_note: nextClosedNote,
      updated_at: nowIso,
    })
    .eq('id', recordId);

  if (error) throw new Error(error.message);

  const upserts = columns.map((col) => {
    const norm = validation.normalizedValues[col.id];
    return {
      record_id: recordId,
      column_id: col.id,
      value_text: norm?.value_text ?? null,
      is_closed: Boolean(norm?.is_closed),
      updated_at: nowIso,
    };
  });

  if (upserts.length > 0) {
    await sb
      .from('record_values')
      .upsert(upserts, { onConflict: 'record_id,column_id' });
  }

  return (await getRecordById(recordId))!;
}

export async function deleteRecord(recordId: string): Promise<RecordItem> {
  const sb = getSupabaseAdminClient();
  const existing = await getRecordById(recordId);
  if (!existing) throw new Error('Data tidak ditemukan.');
  await sb.from('records').delete().eq('id', recordId);
  return existing;
}

// ============================================================
// AUDIT LOGS & AUTO-PURGE
// ============================================================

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
  const sb = getSupabaseAdminClient();
  await sb.from('audit_logs').insert({
    timestamp: entry.timestamp ?? new Date().toISOString(),
    username: entry.username,
    role: entry.role,
    master_table_name: entry.master_table_name ?? '',
    action: entry.action,
    target: entry.target ?? '',
    detail: entry.detail ?? '',
    ip: entry.ip ?? '',
  });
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
  const sb = getSupabaseAdminClient();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(10, filters.page_size ?? 25));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = sb
    .from('audit_logs')
    .select('*', { count: 'exact' })
    .order('timestamp', { ascending: false })
    .order('id', { ascending: false });

  if (filters.master_table_name?.trim()) {
    query = query.eq('master_table_name', filters.master_table_name.trim());
  }
  if (filters.action?.trim()) {
    query = query.eq('action', filters.action.trim());
  }
  if (filters.username?.trim()) {
    query = query.ilike('username', `%${filters.username.trim()}%`);
  }
  if (filters.date_from?.trim()) {
    query = query.gte('timestamp', `${filters.date_from.trim()}T00:00:00.000Z`);
  }
  if (filters.date_to?.trim()) {
    query = query.lte('timestamp', `${filters.date_to.trim()}T23:59:59.999Z`);
  }

  const [{ data: items, count }, { data: metaRows }] = await Promise.all([
    query.range(from, to),
    sb.from('audit_logs').select('master_table_name, action').limit(1000),
  ]);

  const masterTables = Array.from(
    new Set(
      ((metaRows ?? []) as Array<{ master_table_name: string }>)
        .map((r) => r.master_table_name)
        .filter(Boolean)
    )
  ).sort();
  const actions = Array.from(
    new Set(((metaRows ?? []) as Array<{ action: string }>).map((r) => r.action).filter(Boolean))
  ).sort();

  return {
    items: (items ?? []) as AuditLog[],
    total: count ?? 0,
    page,
    pageSize,
    masterTables,
    actions,
  };
}

export async function purgeOldAuditLogs(retentionDays?: number): Promise<number> {
  const sb = getSupabaseAdminClient();
  const days = Math.max(
    1,
    retentionDays ?? Number(process.env.APP_AUDIT_RETENTION_DAYS || '180')
  );
  const cutoffIso = new Date(Date.now() - days * 86400 * 1000).toISOString();
  const { data } = await sb
    .from('audit_logs')
    .delete()
    .lt('timestamp', cutoffIso)
    .select('id');
  return (data ?? []).length;
}

export async function purgeDemoData(): Promise<{
  deletedRecords: number;
  deletedTables: number;
}> {
  const sb = getSupabaseAdminClient();
  const { data: deletedRecs } = await sb
    .from('records')
    .delete()
    .eq('is_demo', true)
    .select('id');
  const deletedRecords = (deletedRecs ?? []).length;

  let deletedTables = 0;
  const { data: demoTables } = await sb
    .from('master_tables')
    .select('id')
    .eq('is_demo', true);

  for (const dt of (demoTables ?? []) as Array<{ id: string }>) {
    const [{ count: realRecCount }, { count: totalTables }] = await Promise.all([
      sb
        .from('records')
        .select('id', { count: 'exact', head: true })
        .eq('master_table_id', dt.id)
        .eq('is_demo', false),
      sb.from('master_tables').select('id', { count: 'exact', head: true }),
    ]);

    if ((realRecCount ?? 0) === 0 && (totalTables ?? 0) > 1) {
      await sb.from('master_tables').delete().eq('id', dt.id);
      deletedTables += 1;
    } else {
      await sb.from('master_tables').update({ is_demo: false }).eq('id', dt.id);
    }
  }

  return { deletedRecords, deletedTables };
}
