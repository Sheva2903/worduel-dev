import { createPool } from './db.js';
import { createWorduelServer } from './server.js';

async function main() {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
  const pool = createPool();
  try {
    await pool.query('SELECT id FROM rooms LIMIT 0');
  } catch (error) {
    await pool.end();
    throw error;
  }
  const { server, io } = createWorduelServer(pool);
  const host = process.env.HOST ?? '127.0.0.1';
  server.listen(port, host, () => console.log(`Worduel server listening on ${host}:${port}`));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, async () => {
      await io.close();
      await pool.end();
    });
  }
}

main().catch((error: unknown) => {
  console.error('Could not start Worduel:', error);
  process.exitCode = 1;
});
