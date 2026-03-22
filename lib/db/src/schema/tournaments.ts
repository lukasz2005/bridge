import { sql } from "drizzle-orm";
import { integer, jsonb, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const tournamentsTable = pgTable("tournaments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name").notNull(),
  format: varchar("format", { enum: ["pairs", "individual", "mixed"] }).notNull().default("pairs"),
  status: varchar("status", { enum: ["draft", "active", "finished"] }).notNull().default("draft"),
  tableCount: integer("table_count").notNull(),
  roundCount: integer("round_count").notNull(),
  dealsPerRound: integer("deals_per_round").notNull().default(4),
  scoringMode: varchar("scoring_mode", { enum: ["imp_table", "matchpoints"] }).notNull().default("imp_table"),
  vulnerabilityMode: varchar("vulnerability_mode", { enum: ["standard", "all_none"] }).notNull().default("standard"),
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

export const insertTournamentSchema = createInsertSchema(tournamentsTable).omit({
  id: true,
  joinCode: true,
  createdAt: true,
  updatedAt: true,
});

export const createTournamentSchema = z.object({
  name: z.string().min(2),
  format: z.enum(["pairs", "individual", "mixed"]),
  tableCount: z.number().int().min(1).max(20),
  roundCount: z.number().int().min(1).max(30),
  dealsPerRound: z.number().int().min(1).max(16),
  scoringMode: z.enum(["imp_table", "matchpoints"]),
});

export type Tournament = typeof tournamentsTable.$inferSelect;
export type TournamentPlayer = typeof tournamentPlayersTable.$inferSelect;
