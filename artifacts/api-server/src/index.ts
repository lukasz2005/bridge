import app from "./app";
import { logger } from "./lib/logger";
import { pool } from "@workspace/db";
import { migrateDuplicateTables } from "./lib/duplicate-migrations.js";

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
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(824071)");
    await client.query(`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS table_names jsonb NOT NULL DEFAULT '{}'::jsonb`);
    await client.query(`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS current_round integer`);
    await client.query(`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS vulnerability_mode varchar NOT NULL DEFAULT 'standard'`);
    await client.query(`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS custom_vulnerability_map jsonb NOT NULL DEFAULT '{}'::jsonb`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS tournament_rounds (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        tournament_id varchar NOT NULL,
        round_number integer NOT NULL,
        paused_ew_player1_id varchar,
        paused_ew_player2_id varchar,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query(`ALTER TABLE tournament_rounds ADD COLUMN IF NOT EXISTS paused_ew_player1_id varchar`);
    await client.query(`ALTER TABLE tournament_rounds ADD COLUMN IF NOT EXISTS paused_ew_player2_id varchar`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS round_table_assignments (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        round_id varchar NOT NULL,
        table_number integer NOT NULL,
        ns_player1_id varchar,
        ns_player2_id varchar,
        ew_player1_id varchar,
        ew_player2_id varchar,
        ew_source_table integer,
        is_bye_ew boolean NOT NULL DEFAULT false
      )
    `);
    await migrateDuplicateTables(client);
    await client.query("COMMIT");
    logger.info("Migrations applied");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

runMigrations().then(() => {
  app.listen(port, () => {
    logger.info({ port }, "Server listening");
  });
}).catch(err=>{
  logger.error({err},"Database migration failed; refusing to serve an incomplete schema");
  process.exit(1);
});
