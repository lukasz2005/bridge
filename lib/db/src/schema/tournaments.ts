import { sql } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, timestamp, unique, varchar } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export type VulnerabilityValue = "none" | "ns" | "ew" | "both";
export type VulnerabilityMap = Record<string, VulnerabilityValue>;

export const tournamentsTable = pgTable("tournaments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name").notNull(),
  format: varchar("format", { enum: ["pairs", "individual", "mixed"] }).notNull().default("pairs"),
  movementType: varchar("movement_type", { enum: ["mitchell", "howell", "individual_whist"] }).notNull().default("mitchell"),
  status: varchar("status", { enum: ["draft", "active", "finished"] }).notNull().default("draft"),
  tableCount: integer("table_count").notNull(),
  roundCount: integer("round_count").notNull(),
  dealsPerRound: integer("deals_per_round").notNull().default(4),
  scoringMode: varchar("scoring_mode", { enum: ["imp_table", "matchpoints", "rubber", "cross_imp"] }).notNull().default("imp_table"),
  vulnerabilityMode: varchar("vulnerability_mode", {
    enum: ["standard", "all_none", "ns_first", "ew_first", "both_first", "manual", "random"],
  })
    .notNull()
    .default("standard"),
  customVulnerabilityMap: jsonb("custom_vulnerability_map").$type<VulnerabilityMap>().default({}).notNull(),
  joinCode: varchar("join_code").unique().notNull(),
  organizerId: varchar("organizer_id").notNull(),
  tableNames: jsonb("table_names").$type<Record<string, string>>().default({}).notNull(),
  currentRound: integer("current_round"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const tournamentPlayersTable = pgTable("tournament_players", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tournamentId: varchar("tournament_id").notNull(),
  playerId: varchar("player_id").notNull(),
  tableNumber: integer("table_number"),
  side: varchar("side", { enum: ["NS", "EW"] }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tournamentRoundsTable = pgTable("tournament_rounds", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tournamentId: varchar("tournament_id").notNull(),
  roundNumber: integer("round_number").notNull(),
  pausedEwPlayer1Id: varchar("paused_ew_player1_id"),
  pausedEwPlayer2Id: varchar("paused_ew_player2_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const roundTableAssignmentsTable = pgTable("round_table_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  roundId: varchar("round_id").notNull(),
  tableNumber: integer("table_number").notNull(),
  nsPlayer1Id: varchar("ns_player1_id"),
  nsPlayer2Id: varchar("ns_player2_id"),
  ewPlayer1Id: varchar("ew_player1_id"),
  ewPlayer2Id: varchar("ew_player2_id"),
  ewSourceTable: integer("ew_source_table"),
  isByeEw: boolean("is_bye_ew").notNull().default(false),
});

export const insertTournamentSchema = createInsertSchema(tournamentsTable).omit({
  id: true,
  joinCode: true,
  createdAt: true,
  updatedAt: true,
});

export const createTournamentSchema = z.object({
  name: z.string().min(2),
  format: z.enum(["pairs", "individual", "mixed"]),
  movementType: z.enum(["mitchell", "howell", "individual_whist"]).optional().default("individual_whist"),
  tableCount: z.number().int().min(1).max(20),
  roundCount: z.number().int().min(1).max(30),
  dealsPerRound: z.number().int().min(1).max(16),
  scoringMode: z.literal("cross_imp"),
  vulnerabilityMode: z
    .enum(["standard", "all_none", "ns_first", "ew_first", "both_first", "manual", "random"])
    .optional()
    .default("standard"),
});

export const boardResultsTable = pgTable(
  "board_results",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tournamentId: varchar("tournament_id").notNull(),
    roundNumber: integer("round_number").notNull(),
    tableNumber: integer("table_number").notNull(),
    absoluteBoardNumber: integer("absolute_board_number").notNull(),
    level: integer("level").notNull(),
    suit: varchar("suit", { enum: ["C", "D", "H", "S", "NT"] }).notNull(),
    doubled: varchar("doubled", { enum: ["none", "doubled", "redoubled"] }).notNull().default("none"),
    declarer: varchar("declarer", { enum: ["N", "S", "E", "W"] }).notNull(),
    result: integer("result").notNull(),
    nsScore: integer("ns_score").notNull(),
    nsBelowLine: integer("ns_below_line"),
    enteredByTable: boolean("entered_by_table").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [
    unique("board_results_unique_per_board").on(
      t.tournamentId,
      t.roundNumber,
      t.tableNumber,
      t.absoluteBoardNumber,
    ),
  ],
);

export const boardResultChangesTable = pgTable("board_result_changes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  resultId: varchar("result_id").notNull(),
  tournamentId: varchar("tournament_id").notNull(),
  roundNumber: integer("round_number").notNull(),
  tableNumber: integer("table_number").notNull(),
  absoluteBoardNumber: integer("absolute_board_number").notNull(),
  changedByUserId: varchar("changed_by_user_id").notNull(),
  changedByLabel: varchar("changed_by_label"),
  reason: varchar("reason").notNull(),
  oldData: jsonb("old_data").notNull(),
  newData: jsonb("new_data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Tournament = typeof tournamentsTable.$inferSelect;
export type TournamentPlayer = typeof tournamentPlayersTable.$inferSelect;
export type TournamentRound = typeof tournamentRoundsTable.$inferSelect;
export type RoundTableAssignment = typeof roundTableAssignmentsTable.$inferSelect;
export type BoardResult = typeof boardResultsTable.$inferSelect;
export type BoardResultChange = typeof boardResultChangesTable.$inferSelect;
