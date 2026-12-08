import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createPool, withTransaction } from './db.js';

async function migrate() {
  const directory = join(__dirname, '..', 'migrations');
  const files = (await readdir(directory)).filter((name) => /^\d+_[\w-]+\.sql$/.test(name)).sort();
  if (!files.length) throw new Error(`No SQL migrations found in ${directory}.`);
  const pool = createPool(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL);
  try {
    const applied = await withTransaction(pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(914375926)');
      await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
      const { rows } = await client.query<{ filename: string }>('SELECT filename FROM schema_migrations');
      const installed = new Set(rows.map((row) => row.filename));
      const pending = files.filter((name) => !installed.has(name));
      for (const name of pending) {
        await client.query(await readFile(join(directory, name), 'utf8'));
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [name]);
      }
      return pending;
    });
    console.log(applied.length ? `Applied migrations: ${applied.join(', ')}` : 'Database is up to date.');
  } finally {
    await pool.end();
  }
}

migrate().catch((error: unknown) => {
  console.error('Migration failed:', error);
  process.exitCode = 1;
});
