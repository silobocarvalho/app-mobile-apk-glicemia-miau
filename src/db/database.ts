import * as SQLite from 'expo-sqlite';

const DB_NAME = 'glicemia_miau.db';
const DB_VERSION = 1;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

const INITIAL_PRESETS = [
  { id: 'preset-insulina', name: 'Insulina', defaultDose: '1.0 UI', sortOrder: 0 },
  { id: 'preset-dapa', name: 'Dapa', defaultDose: '2,5mg', sortOrder: 1 },
  { id: 'preset-antifungico', name: 'Antifúngico', defaultDose: '', sortOrder: 2 },
];

async function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);

  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS readings (
      id TEXT PRIMARY KEY NOT NULL,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      measured_at INTEGER NOT NULL,
      glucose_mg_dl INTEGER NOT NULL,
      medications_json TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      sync_status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_readings_measured_at
      ON readings (measured_at DESC);

    CREATE INDEX IF NOT EXISTS idx_readings_sync_status
      ON readings (sync_status);

    CREATE TABLE IF NOT EXISTS medication_presets (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      default_dose TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `);

  const seededRow = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_meta WHERE key = ?',
    'presets_seeded'
  );

  if (!seededRow) {
    const countRow = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM medication_presets'
    );
    const now = Date.now();
    if (!countRow || countRow.count === 0) {
      await db.withTransactionAsync(async () => {
        for (const preset of INITIAL_PRESETS) {
          await db.runAsync(
            `INSERT OR IGNORE INTO medication_presets
             (id, name, default_dose, active, sort_order, updated_at, deleted_at)
             VALUES (?, ?, ?, 1, ?, ?, NULL)`,
            preset.id,
            preset.name,
            preset.defaultDose,
            preset.sortOrder,
            now
          );
        }
        await db.runAsync(
          'INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)',
          'presets_seeded',
          '1'
        );
      });
    } else {
      await db.runAsync(
        'INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)',
        'presets_seeded',
        '1'
      );
    }
  }

  await db.execAsync(`PRAGMA user_version = ${DB_VERSION};`);
  return db;
}

export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = initDatabase().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}
