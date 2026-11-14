import type { SQLiteDatabase } from 'expo-sqlite';
import type { Storage } from './storage';

export function sqliteStorage(db: Pick<SQLiteDatabase, 'execSync' | 'getFirstSync' | 'runSync'>): Storage {
  db.execSync('CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY NOT NULL, data TEXT NOT NULL)');
  return {
    read: () => db.getFirstSync<{ data: string }>('SELECT data FROM app_state WHERE id = 1')?.data ?? null,
    write: (value) => {
      db.runSync('INSERT INTO app_state (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data', value);
    },
  };
}
