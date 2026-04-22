import { Router, type IRouter } from "express";
import { db, tournamentsTable, boardResultsTable, tournamentPlayersTable, playersTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { calculateBridgeScore } from "../utils/bridgeScoring.js";
import { z } from "zod/v4";

const VULNERABILITY_STANDARD: Array<"none" | "ns" | "ew" | "both"> = [
  "none", "ns", "ew", "both",
  "ns", "ew", "both", "none",
  "ew", "both", "none", "ns",
  "both", "none", "ns", "ew",
];

function getBoardVulnerability(absoluteBoardNumber: number, vulnerabilityMode: string): "none" | "ns" | "ew" | "both" {
  if (vulnerabilityMode === "all_none") return "none";
  const idx = (absoluteBoardNumber - 1) % 16;
  return VULNERABILITY_STANDARD[idx];
}

/**
 * Check if a user has access to a tournament (is organizer or registered participant).
 */
async function isTournamentParticipant(tournamentId: string, userId: string, organizerId: string): Promise<boolean> {
  if (organizerId === userId) return true;
  const rows = await db
    .select({ id: tournamentPlayersTable.id })
    .from(tournamentPlayersTable)
    .innerJoin(playersTable, eq(playersTable.id, tournamentPlayersTable.playerId))
    .where(
      and(
        eq(tournamentPlayersTable.tournamentId, tournamentId),
        eq(playersTable.userId, userId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

const submitResultSchema = z.object({
  roundNumber: z.number().int().min(1),
  tableNumber: z.number().int().min(1),
  absoluteBoardNumber: z.number().int().min(1),
  level: z.number().int().min(1).max(7),
  suit: z.enum(["C", "D", "H", "S", "NT"]),
  doubled: z.enum(["none", "doubled", "redoubled"]).default("none"),
  declarer: z.enum(["N", "S", "E", "W"]),
  result: z.number().int().min(-13).max(6),
});

const router: IRouter = Router();

router.post("/tournaments/:id/results", requireAuth, async (req, res) => {
  const { id } = req.params;

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, id));

  if (!tournament) {
    res.status(404).json({ error: "Turniej nie znaleziony" });
    return;
  }

  if (tournament.status === "draft") {
    res.status(409).json({ error: "Turniej jeszcze nie rozpoczęty" });
    return;
  }

  const userId = req.user!.id;
  const hasAccess = await isTournamentParticipant(id, userId, tournament.organizerId);
  if (!hasAccess) {
    res.status(403).json({ error: "Brak uprawnień do wpisywania wyników w tym turnieju" });
    return;
  }

  const parsed = submitResultSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join(", ") });
    return;
  }

  const { roundNumber, tableNumber, absoluteBoardNumber, level, suit, doubled, declarer, result } = parsed.data;

  const maxTricks = level + 6;
  if (result > 0 && result + level > 7) {
    res.status(400).json({ error: `Zbyt wiele nadróbek: kontrakt ${level} + ${result} nadróbek = ${level + result} > 7` });
    return;
  }
  if (Math.abs(result) > 13 - maxTricks) {
    res.status(400).json({ error: "Nieprawidłowa liczba lewek" });
    return;
  }

  const vulnerability = getBoardVulnerability(absoluteBoardNumber, tournament.vulnerabilityMode);
  const nsScore = calculateBridgeScore(level, suit, doubled, declarer, result, vulnerability);

  const existing = await db
    .select()
    .from(boardResultsTable)
    .where(
      and(
        eq(boardResultsTable.tournamentId, id),
        eq(boardResultsTable.roundNumber, roundNumber),
        eq(boardResultsTable.tableNumber, tableNumber),
        eq(boardResultsTable.absoluteBoardNumber, absoluteBoardNumber),
      ),
    )
    .limit(1);

  let savedResult;
  if (existing.length > 0) {
    [savedResult] = await db
      .update(boardResultsTable)
      .set({ level, suit, doubled, declarer, result, nsScore })
      .where(eq(boardResultsTable.id, existing[0].id))
      .returning();
  } else {
    [savedResult] = await db
      .insert(boardResultsTable)
      .values({ tournamentId: id, roundNumber, tableNumber, absoluteBoardNumber, level, suit, doubled, declarer, result, nsScore })
      .returning();
  }

  res.status(200).json(savedResult);
});

router.get("/tournaments/:id/results", requireAuth, async (req, res) => {
  const { id } = req.params;

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, id));

  if (!tournament) {
    res.status(404).json({ error: "Turniej nie znaleziony" });
    return;
  }

  const userId = req.user!.id;
  const hasAccess = await isTournamentParticipant(id, userId, tournament.organizerId);
  if (!hasAccess) {
    res.status(403).json({ error: "Brak uprawnień do przeglądania wyników tego turnieju" });
    return;
  }

  const results = await db
    .select()
    .from(boardResultsTable)
    .where(eq(boardResultsTable.tournamentId, id));

  const totalBoards = tournament.roundCount * tournament.dealsPerRound * tournament.tableCount;
  const waivedBoards = 0;

  res.json({
    tournamentId: id,
    results,
    progress: {
      entered: results.length,
      total: totalBoards - waivedBoards,
    },
  });
});

router.delete("/tournaments/:id/results/:resultId", requireAuth, async (req, res) => {
  const { id, resultId } = req.params;

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, id));

  if (!tournament) {
    res.status(404).json({ error: "Turniej nie znaleziony" });
    return;
  }

  if (tournament.organizerId !== req.user!.id) {
    res.status(403).json({ error: "Brak uprawnień" });
    return;
  }

  await db
    .delete(boardResultsTable)
    .where(
      and(
        eq(boardResultsTable.id, resultId),
        eq(boardResultsTable.tournamentId, id),
      ),
    );

  res.json({ success: true });
});

export default router;
