import { Router, type IRouter } from "express";
import {
  db,
  tournamentsTable,
  boardResultsTable,
  tournamentPlayersTable,
  playersTable,
} from "@workspace/db";
import { eq, and, SQL } from "drizzle-orm";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { calculateBridgeScore } from "../utils/bridgeScoring.js";
import { z } from "zod/v4";

const VULNERABILITY_STANDARD: Array<"none" | "ns" | "ew" | "both"> = [
  "none", "ns", "ew", "both",
  "ns", "ew", "both", "none",
  "ew", "both", "none", "ns",
  "both", "none", "ns", "ew",
];

function getBoardVulnerability(
  absoluteBoardNumber: number,
  vulnerabilityMode: string,
): "none" | "ns" | "ew" | "both" {
  if (vulnerabilityMode === "all_none") return "none";
  const idx = (absoluteBoardNumber - 1) % 16;
  return VULNERABILITY_STANDARD[idx];
}

/**
 * Find the table number the user is assigned to in a tournament (via their userId → player → tournamentPlayer).
 * Returns null if the user is not a participant.
 */
async function getParticipantTableNumber(
  tournamentId: string,
  userId: string,
): Promise<number | null> {
  const rows = await db
    .select({ tableNumber: tournamentPlayersTable.tableNumber })
    .from(tournamentPlayersTable)
    .innerJoin(playersTable, eq(playersTable.id, tournamentPlayersTable.playerId))
    .where(
      and(
        eq(tournamentPlayersTable.tournamentId, tournamentId),
        eq(playersTable.userId, userId),
      ),
    )
    .limit(1);
  if (rows.length === 0 || rows[0].tableNumber == null) return null;
  return rows[0].tableNumber;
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
  const userId = req.user!.id;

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

  if (tournament.status === "finished") {
    res.status(409).json({ error: "Turniej zakończony — wyniki są zamrożone i nie mogą być zmieniane" });
    return;
  }

  // Determine caller's role
  const isOrganizer = tournament.organizerId === userId;
  let callerTableNumber: number | null = null;

  if (!isOrganizer) {
    callerTableNumber = await getParticipantTableNumber(id, userId);
    if (callerTableNumber === null) {
      res.status(403).json({ error: "Brak uprawnień do wpisywania wyników w tym turnieju" });
      return;
    }
  }

  const parsed = submitResultSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join(", ") });
    return;
  }

  const { roundNumber, tableNumber, absoluteBoardNumber, level, suit, doubled, declarer, result } = parsed.data;

  // Non-organizer participants may only submit for their own table
  if (!isOrganizer && tableNumber !== callerTableNumber) {
    res
      .status(403)
      .json({ error: `Możesz wpisywać wyniki tylko dla swojego stołu (stół ${callerTableNumber})` });
    return;
  }

  // Validate round number is within tournament bounds
  if (roundNumber < 1 || roundNumber > tournament.roundCount) {
    res.status(400).json({ error: `Nieprawidłowy numer rundy (turniej ma ${tournament.roundCount} rundy)` });
    return;
  }

  // Validate table number is within tournament bounds
  if (tableNumber < 1 || tableNumber > tournament.tableCount) {
    res.status(400).json({ error: `Nieprawidłowy numer stołu (turniej ma ${tournament.tableCount} stołów)` });
    return;
  }

  // Validate the absolute board number belongs to this round/table combination
  const minBoard = (roundNumber - 1) * tournament.dealsPerRound + 1;
  const maxBoard = roundNumber * tournament.dealsPerRound;
  if (absoluteBoardNumber < minBoard || absoluteBoardNumber > maxBoard) {
    res.status(400).json({
      error: `Rozdanie #${absoluteBoardNumber} nie należy do rundy ${roundNumber} (rozdania ${minBoard}–${maxBoard})`,
    });
    return;
  }

  // Validate overtricks: result + level must not exceed 7 (max 7 tricks made)
  if (result > 0 && result + level > 7) {
    res.status(400).json({
      error: `Zbyt wiele nadróbek: kontrakt ${level} + ${result} nadróbek przekracza 7`,
    });
    return;
  }

  // Validate undertricks: cannot go down more tricks than are possible
  // To make a level-N contract you need N+6 tricks; taking 0 tricks means -N-6 at most
  if (result < 0 && Math.abs(result) > level + 6) {
    res.status(400).json({
      error: `Zbyt wiele lewek w dół: kontrakt ${level} może być w dół maksymalnie ${level + 6}`,
    });
    return;
  }

  const vulnerability = getBoardVulnerability(absoluteBoardNumber, tournament.vulnerabilityMode);
  const nsScore = calculateBridgeScore(level, suit, doubled, declarer, result, vulnerability);
  const enteredByTable = !isOrganizer;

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
      .set({ level, suit, doubled, declarer, result, nsScore, enteredByTable })
      .where(eq(boardResultsTable.id, existing[0].id))
      .returning();
  } else {
    [savedResult] = await db
      .insert(boardResultsTable)
      .values({
        tournamentId: id,
        roundNumber,
        tableNumber,
        absoluteBoardNumber,
        level,
        suit,
        doubled,
        declarer,
        result,
        nsScore,
        enteredByTable,
      })
      .returning();
  }

  res.status(200).json(savedResult);
});

router.get("/tournaments/:id/results", requireAuth, async (req, res) => {
  const { id } = req.params;
  const userId = req.user!.id;

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, id));

  if (!tournament) {
    res.status(404).json({ error: "Turniej nie znaleziony" });
    return;
  }

  // Check access: organizer or registered participant
  const isOrganizer = tournament.organizerId === userId;
  if (!isOrganizer) {
    const participantTable = await getParticipantTableNumber(id, userId);
    if (participantTable === null) {
      res.status(403).json({ error: "Brak uprawnień do przeglądania wyników tego turnieju" });
      return;
    }
  }

  // Optional query-param filters
  const roundFilter = req.query.roundNumber ? parseInt(req.query.roundNumber as string, 10) : null;
  const tableFilter = req.query.tableNumber ? parseInt(req.query.tableNumber as string, 10) : null;

  const conditions: SQL[] = [eq(boardResultsTable.tournamentId, id)];
  if (roundFilter !== null && !isNaN(roundFilter)) {
    conditions.push(eq(boardResultsTable.roundNumber, roundFilter));
  }
  if (tableFilter !== null && !isNaN(tableFilter)) {
    conditions.push(eq(boardResultsTable.tableNumber, tableFilter));
  }

  const results = await db
    .select()
    .from(boardResultsTable)
    .where(and(...conditions));

  const totalBoards = tournament.roundCount * tournament.dealsPerRound * tournament.tableCount;

  res.json({
    tournamentId: id,
    results,
    progress: {
      entered: results.length,
      total: totalBoards,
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

  if (tournament.status === "finished") {
    res.status(409).json({ error: "Turniej zakończony — wyniki są zamrożone i nie mogą być usuwane" });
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
