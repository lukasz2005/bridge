import { Router, type IRouter } from "express";
import {
  db,
  tournamentsTable,
  boardResultsTable,
  boardResultChangesTable,
  tournamentPlayersTable,
  playersTable,
} from "@workspace/db";
import { eq, and, asc, SQL } from "drizzle-orm";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { calculateBridgeScore, calculateRubberBridgeScore, computeRubberGameState } from "../utils/bridgeScoring.js";
import { vulnerabilityForBoard } from "../services/vulnerability.js";
import { z } from "zod/v4";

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
  reason: z.string().trim().min(3).max(280).optional(),
});

const router: IRouter = Router();

router.post("/tournaments/:id/results", requireAuth, async (req, res) => {
  const id = String(req.params.id);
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

  const { roundNumber, tableNumber, absoluteBoardNumber, level, suit, doubled, declarer, result, reason } = parsed.data;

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

  let nsScore: number;
  let nsBelowLine: number | undefined;
  const enteredByTable = !isOrganizer;

  if (tournament.scoringMode === "rubber") {
    // Compute current game state for this table to determine dynamic vulnerability
    const prevBoards = await db
      .select({ nsBelowLine: boardResultsTable.nsBelowLine, absoluteBoardNumber: boardResultsTable.absoluteBoardNumber })
      .from(boardResultsTable)
      .where(
        and(
          eq(boardResultsTable.tournamentId, id),
          eq(boardResultsTable.tableNumber, tableNumber),
        ),
      )
      .orderBy(asc(boardResultsTable.absoluteBoardNumber));

    const belowLineScores = prevBoards
      .filter((b) => b.absoluteBoardNumber !== absoluteBoardNumber)
      .map((b) => b.nsBelowLine ?? 0);

    const gameState = computeRubberGameState(belowLineScores);
    const rubberVulnerability = gameState.vulnerability;

    const rubber = calculateRubberBridgeScore(level, suit, doubled, declarer, result, rubberVulnerability);
    nsScore = rubber.total;
    nsBelowLine = rubber.belowLine;
  } else {
    const vulnerability = vulnerabilityForBoard(absoluteBoardNumber, tournament.vulnerabilityMode);
    nsScore = calculateBridgeScore(level, suit, doubled, declarer, result, vulnerability);
  }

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
    const prev = existing[0];
    const noChange =
      prev.level === level &&
      prev.suit === suit &&
      prev.doubled === doubled &&
      prev.declarer === declarer &&
      prev.result === result;

    if (!noChange && (!reason || reason.trim().length < 3)) {
      res.status(400).json({
        error: "Edycja istniejącego wyniku wymaga podania powodu (min. 3 znaki).",
        code: "REASON_REQUIRED",
      });
      return;
    }

    [savedResult] = await db
      .update(boardResultsTable)
      .set({ level, suit, doubled, declarer, result, nsScore, nsBelowLine: nsBelowLine ?? null, enteredByTable })
      .where(eq(boardResultsTable.id, prev.id))
      .returning();

    if (!noChange) {
      const labelCandidates = [
        req.user!.fullName?.trim(),
        req.user!.username?.trim(),
        req.user!.email?.trim(),
      ].filter((s): s is string => !!s && s.length > 0);
      await db.insert(boardResultChangesTable).values({
        resultId: prev.id,
        tournamentId: id,
        roundNumber,
        tableNumber,
        absoluteBoardNumber,
        changedByUserId: userId,
        changedByLabel: labelCandidates[0] ?? null,
        reason: reason!.trim(),
        oldData: {
          level: prev.level,
          suit: prev.suit,
          doubled: prev.doubled,
          declarer: prev.declarer,
          result: prev.result,
          nsScore: prev.nsScore,
        },
        newData: { level, suit, doubled, declarer, result, nsScore },
      });
    }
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
        nsBelowLine: nsBelowLine ?? null,
        enteredByTable,
      })
      .returning();
  }

  res.status(200).json(savedResult);
});

router.get("/tournaments/:id/results/:resultId/history", requireAuth, async (req, res) => {
  const { id, resultId } = req.params as Record<string, string>;
  const userId = req.user!.id;

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, id));

  if (!tournament) {
    res.status(404).json({ error: "Turniej nie znaleziony" });
    return;
  }

  // Fetch the underlying result so we can scope access by tableNumber for non-organizers.
  const [result] = await db
    .select({ id: boardResultsTable.id, tableNumber: boardResultsTable.tableNumber })
    .from(boardResultsTable)
    .where(
      and(
        eq(boardResultsTable.id, resultId),
        eq(boardResultsTable.tournamentId, id),
      ),
    );

  if (!result) {
    res.status(404).json({ error: "Wynik nie znaleziony" });
    return;
  }

  const isOrganizer = tournament.organizerId === userId;
  if (!isOrganizer) {
    const participantTable = await getParticipantTableNumber(id, userId);
    if (participantTable === null) {
      res.status(403).json({ error: "Brak uprawnień do przeglądania historii zmian" });
      return;
    }
    // Participants may only view history for results from their own table.
    if (participantTable !== result.tableNumber) {
      res.status(403).json({ error: "Możesz przeglądać tylko historię swojego stołu" });
      return;
    }
  }

  const changes = await db
    .select()
    .from(boardResultChangesTable)
    .where(
      and(
        eq(boardResultChangesTable.tournamentId, id),
        eq(boardResultChangesTable.resultId, resultId),
      ),
    )
    .orderBy(asc(boardResultChangesTable.createdAt));

  res.json({ resultId, changes });
});

router.get("/tournaments/:id/results", requireAuth, async (req, res) => {
  const id = String(req.params.id);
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
  const { id, resultId } = req.params as Record<string, string>;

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
