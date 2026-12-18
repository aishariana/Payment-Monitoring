import { beforeEach, describe, expect, it } from 'vitest';
import {
  createSessionToken,
  resolveSessionUserFromToken,
} from '@/lib/auth';
import {
  canAccessRecord,
  canAccessTable,
  canCreateRecords,
  canEditRecord,
  checkLoginLockout,
  clearLoginAttempts,
  countProfiles,
  createMasterTable,
  createProfile,
  getInternalProfileById,
  listMasterTablesForUser,
  listRecordsForTable,
  purgeOldAuditLogs,
  queryAuditLogs,
  registerFailedLogin,
  resetDbForTesting,
  resetProfilePassword,
  updateProfileAccess,
  writeAuditLog,
} from '@/lib/db/sqlite';

describe('Security, Auth, Brute-Force Lockout, RBAC & Audit Retention', () => {
  beforeEach(() => {
    resetDbForTesting(':memory:');
  });

  it('tracks First-Time Setup state and protects the last active Super Admin', () => {
    expect(countProfiles()).toBe(0);

    const superAdmin = createProfile({
      username: 'superadmin',
      email: 'super@injourney.local',
      full_name: 'Super Admin',
      password: 'Password123!',
      role: 'super_admin',
      access_scope: 'all',
    });
    expect(countProfiles()).toBe(1);

    // Cannot deactivate or downgrade the sole active Super Admin
    expect(() => updateProfileAccess(superAdmin.id, { active: false })).toThrow(
      /Super Admin aktif terakhir/i
    );
    expect(() => updateProfileAccess(superAdmin.id, { role: 'editor' })).toThrow(
      /Super Admin aktif terakhir/i
    );
  });

  it('enforces brute-force lockout after 5 failed attempts and resets on success', () => {
    for (let i = 1; i <= 4; i++) {
      const res = registerFailedLogin('operator');
      expect(res.locked).toBe(false);
    }
    const fifth = registerFailedLogin('operator');
    expect(fifth.failCount).toBe(5);
    expect(fifth.locked).toBe(true);

    const status = checkLoginLockout('operator');
    expect(status.locked).toBe(true);
    expect(status.remainingMinutes).toBeGreaterThanOrEqual(1);

    clearLoginAttempts('operator');
    expect(checkLoginLockout('operator').locked).toBe(false);
  });

  it('enforces 3 roles and 3 access scopes (all, tables, custom) accurately', () => {
    const admin = createProfile({
      username: 'admin',
      email: 'admin@test.local',
      full_name: 'Admin',
      password: 'Password123!',
      role: 'super_admin',
      access_scope: 'all',
    });

    const table1 = listMasterTablesForUser(admin)[0];
    const table1Records = listRecordsForTable(admin, table1.id);
    const { table: table2 } = createMasterTable({
      name: 'Tabel Kontrak 2',
      primary_col_label: 'Kontrak',
      template: 'contract_vendor',
    });

    // Editor scoped only to table2
    const editorTables = createProfile({
      username: 'editor_t2',
      email: 'editor_t2@test.local',
      full_name: 'Editor T2',
      password: 'Password123!',
      role: 'editor',
      access_scope: 'tables',
      grants: [{ master_table_id: table2.id, record_id: null }],
    });

    expect(canAccessTable(editorTables, table1.id)).toBe(false);
    expect(canAccessTable(editorTables, table2.id)).toBe(true);
    expect(canCreateRecords(editorTables, table2.id)).toBe(true);
    expect(canCreateRecords(editorTables, table1.id)).toBe(false);
    expect(listMasterTablesForUser(editorTables).map((t) => t.id)).toEqual([table2.id]);

    // Viewer scoped to 1 custom record in table1
    const targetRecord = table1Records[0];
    const otherRecord = table1Records[1];
    const viewerCustom = createProfile({
      username: 'viewer_custom',
      email: 'viewer_custom@test.local',
      full_name: 'Viewer Custom',
      password: 'Password123!',
      role: 'viewer',
      access_scope: 'custom',
      grants: [{ master_table_id: table1.id, record_id: targetRecord.id }],
    });

    expect(canAccessTable(viewerCustom, table1.id)).toBe(true);
    expect(canAccessTable(viewerCustom, table2.id)).toBe(false);
    expect(canAccessRecord(viewerCustom, table1.id, targetRecord.id)).toBe(true);
    expect(canAccessRecord(viewerCustom, table1.id, otherRecord.id)).toBe(false);
    expect(canCreateRecords(viewerCustom, table1.id)).toBe(false);
    expect(canEditRecord(viewerCustom, table1.id, targetRecord.id)).toBe(false);
    expect(listRecordsForTable(viewerCustom, table1.id).map((r) => r.id)).toEqual([
      targetRecord.id,
    ]);
  });

  it('immediately invalidates active sessions on password reset or deactivation', () => {
    createProfile({
      username: 'admin',
      email: 'admin@test.local',
      full_name: 'Admin',
      password: 'Password123!',
      role: 'super_admin',
      access_scope: 'all',
    });

    const editor = createProfile({
      username: 'editor1',
      email: 'editor1@test.local',
      full_name: 'Editor 1',
      password: 'Password123!',
      role: 'editor',
      access_scope: 'all',
    });

    const internal1 = getInternalProfileById(editor.id)!;
    const token1 = createSessionToken(internal1.id, internal1.session_version);
    expect(resolveSessionUserFromToken(token1)?.id).toBe(editor.id);

    // Password reset bumps session_version -> old token immediately rejected!
    resetProfilePassword(editor.id, 'NewPassword456!');
    expect(resolveSessionUserFromToken(token1)).toBeNull();

    // Re-login with new session version works, then deactivation kills it immediately
    const internal2 = getInternalProfileById(editor.id)!;
    const token2 = createSessionToken(internal2.id, internal2.session_version);
    expect(resolveSessionUserFromToken(token2)?.id).toBe(editor.id);

    updateProfileAccess(editor.id, { active: false });
    expect(resolveSessionUserFromToken(token2)).toBeNull();
  });

  it('auto-purges audit logs older than retention period while keeping recent logs', () => {
    const oldDate = new Date(Date.now() - 200 * 86400 * 1000).toISOString();
    const recentDate = new Date().toISOString();

    writeAuditLog({
      username: 'admin',
      role: 'super_admin',
      action: 'Login',
      detail: 'Old login',
      timestamp: oldDate,
    });
    writeAuditLog({
      username: 'admin',
      role: 'super_admin',
      action: 'Login',
      detail: 'Recent login',
      timestamp: recentDate,
    });

    const purgedCount = purgeOldAuditLogs(180);
    expect(purgedCount).toBe(1);

    const remaining = queryAuditLogs({});
    expect(remaining.total).toBe(1);
    expect(remaining.items[0].detail).toBe('Recent login');
  });
});
