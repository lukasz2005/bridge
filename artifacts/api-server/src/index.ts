import app from "./app";
import { logger } from "./lib/logger";
import { pool } from "@workspace/db";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function runMigrations() {
  const client = await pool.connect();
  try {
    await client.query(`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS table_names jsonb NOT NULL DEFAULT '{}'::jsonb`);
    await client.query(`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS current_round integer`);
    await client.query(`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS vulnerability_mode varchar NOT NULL DEFAULT 'standard'`);
    logger.info("Migrations applied");
  } catch (err) {
    logger.warn({ err }, "Migration warning (non-fatal)");
  } finally {
    client.release();
  }
}

runMigrations().then(() => {
  app.listen(port, () => {
    logger.info({ port }, "Server listening");
  });
});
