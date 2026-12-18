import path from 'node:path';
import fs from 'node:fs';

const dbPath = process.env.LOCAL_DB_PATH || path.join(process.cwd(), 'data', 'payment-monitoring.db');

if (!fs.existsSync(dbPath)) {
  console.log('Database lokal belum dibuat di:', dbPath);
  process.exit(0);
}

const sqlite = process.getBuiltinModule('node:sqlite');
const db = new sqlite.DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = ON;');

const recRes = db.prepare('DELETE FROM records WHERE is_demo = 1').run();
let deletedTables = 0;

const demoTables = db.prepare('SELECT id FROM master_tables WHERE is_demo = 1').all();
for (const dt of demoTables) {
  const realCount = db
    .prepare('SELECT COUNT(*) as cnt FROM records WHERE master_table_id = ? AND is_demo = 0')
    .get(dt.id).cnt;
  const totalTables = db.prepare('SELECT COUNT(*) as cnt FROM master_tables').get().cnt;
  if (realCount === 0 && totalTables > 1) {
    db.prepare('DELETE FROM master_tables WHERE id = ?').run(dt.id);
    deletedTables += 1;
  } else {
    db.prepare('UPDATE master_tables SET is_demo = 0 WHERE id = ?').run(dt.id);
  }
}

db.close();
console.log(
  `Pembersihan data contoh selesai: ${recRes.changes} baris contoh dihapus, ${deletedTables} tabel contoh dihapus. Data asli tetap aman.`
);
