import { sql } from "drizzle-orm";
import { pgTable, varchar, integer, jsonb, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const duplicateBoardsTable = pgTable("duplicate_boards", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tournamentId: varchar("tournament_id").notNull(),
  boardNumber: integer("board_number").notNull(),
  dealer: varchar("dealer", { enum: ["N", "S", "E", "W"] }).notNull(),
  vulnerability: varchar("vulnerability", { enum: ["none", "ns", "ew", "both"] }).notNull(),
  hands: jsonb("hands").$type<Record<"N" | "S" | "E" | "W", string[]>>().notNull(),
}, t => [unique("duplicate_board_number").on(t.tournamentId, t.boardNumber)]);

export const duplicateResultsTable = pgTable("duplicate_results", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tournamentId: varchar("tournament_id").notNull(),
  boardId: varchar("board_id").notNull(),
  tableNumber: integer("table_number").notNull(),
  roundNumber: integer("round_number").notNull(),
  status: varchar("status", { enum: ["played", "passed_out", "interrupted"] }).notNull(),
  level: integer("level"),
  suit: varchar("suit", { enum: ["C", "D", "H", "S", "NT"] }),
  doubled: varchar("doubled", { enum: ["none", "doubled", "redoubled"] }),
  declarer: varchar("declarer", { enum: ["N", "S", "E", "W"] }),
  tricks: integer("tricks"),
  nsScore: integer("ns_score"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, t => [unique("duplicate_result_board_table").on(t.tournamentId, t.boardId, t.tableNumber)]);

export const duplicateBoardInputSchema = z.object({
  dealer: z.enum(["N", "S", "E", "W"]),
  vulnerability: z.enum(["none", "ns", "ew", "both"]),
  hands: z.object({ N: z.array(z.string()).length(13), S: z.array(z.string()).length(13), E: z.array(z.string()).length(13), W: z.array(z.string()).length(13) }),
});
export const insertDuplicateBoardSchema = createInsertSchema(duplicateBoardsTable).omit({ id: true });
export const insertDuplicateResultSchema = createInsertSchema(duplicateResultsTable).omit({ id: true, updatedAt: true });
export type DuplicateBoard = typeof duplicateBoardsTable.$inferSelect;
export type DuplicateResult = typeof duplicateResultsTable.$inferSelect;
