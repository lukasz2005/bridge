/** Additive startup migrations also run when publishing against an existing DB. */
export async function migrateDuplicateTables(client: { query(sql:string):Promise<unknown> }) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS duplicate_boards (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tournament_id varchar NOT NULL,
      board_number integer NOT NULL,
      dealer varchar NOT NULL,
      vulnerability varchar NOT NULL,
      hands jsonb NOT NULL,
      CONSTRAINT duplicate_board_number UNIQUE (tournament_id, board_number)
    )
  `);
  await client.query(`
    CREATE TABLE IF NOT EXISTS duplicate_results (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tournament_id varchar NOT NULL,
      board_id varchar NOT NULL,
      table_number integer NOT NULL,
      round_number integer NOT NULL,
      status varchar NOT NULL,
      level integer,
      suit varchar,
      doubled varchar,
      declarer varchar,
      tricks integer,
      ns_score integer,
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT duplicate_result_board_table UNIQUE (tournament_id, board_id, table_number)
    )
  `);
  await client.query(`
    CREATE TABLE IF NOT EXISTS board_result_changes (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      result_id varchar NOT NULL,
      tournament_id varchar NOT NULL,
      round_number integer NOT NULL,
      table_number integer NOT NULL,
      absolute_board_number integer NOT NULL,
      changed_by_user_id varchar NOT NULL,
      changed_by_label varchar,
      reason varchar NOT NULL,
      old_data jsonb NOT NULL,
      new_data jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
}
