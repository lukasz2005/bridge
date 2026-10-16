import { Router, type IRouter } from "express";
import {
  db,
  tournamentsTable,
  boardResultsTable,
  tournamentPlayersTable,
  playersTable,
  tournamentRoundsTable,
  roundTableAssignmentsTable,
} from "@workspace/db";
import { eq, and, inArray, asc } from "drizzle-orm";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { calculateTableImps, computeRubberStandings } from "../utils/bridgeScoring.js";

const router: IRouter = Router();

export interface StandingEntry {
  rank: number;
  pairId: string;
  side: "NS" | "EW" | "individual";
  homeTable?: number;
  playerId?: string;
  players: Array<{ fullName: string; nickname?: string | null }>;
  totalImps: number;
  boardsPlayed: number;
}

export interface TournamentStandingsResponse {
  tournamentId: string;
  format: string;
  movementType: string;
  scoringMode: string;
  isFinished: boolean;
  standings: StandingEntry[];
}

router.get("/tournaments/:id/standings", requireAuth, async (req, res) => {
  const id = String(req.params.id);

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, id));

  if (!tournament) {
    res.status(404).json({ error: "Turniej nie znaleziony" });
    return;
  }

  if (tournament.scoringMode === "matchpoints") {
    res.status(422).json({ error: "Ranking jest dostępny tylko dla turniejów z punktacją IMP lub robrową" });
    return;
  }

  const userId = req.user!.id;
  if (tournament.organizerId !== userId) {
    const participantRows = await db
      .select({ id: tournamentPlayersTable.id })
      .from(tournamentPlayersTable)
      .innerJoin(playersTable, eq(playersTable.id, tournamentPlayersTable.playerId))
      .where(
        and(
          eq(tournamentPlayersTable.tournamentId, id),
          eq(playersTable.userId, userId),
        ),
      )
      .limit(1);

    if (participantRows.length === 0) {
      res.status(403).json({ error: "Brak uprawnień do przeglądania rankingu" });
      return;
    }
  }

  const results = await db
    .select()
    .from(boardResultsTable)
    .where(eq(boardResultsTable.tournamentId, id))
    .orderBy(asc(boardResultsTable.absoluteBoardNumber));

  const tournamentPlayerRows = await db
    .select({
      playerId: tournamentPlayersTable.playerId,
      tableNumber: tournamentPlayersTable.tableNumber,
      side: tournamentPlayersTable.side,
      fullName: playersTable.fullName,
      nickname: playersTable.nickname,
    })
    .from(tournamentPlayersTable)
    .innerJoin(playersTable, eq(playersTable.id, tournamentPlayersTable.playerId))
    .where(eq(tournamentPlayersTable.tournamentId, id));

  const rounds = await db
    .select()
    .from(tournamentRoundsTable)
    .where(eq(tournamentRoundsTable.tournamentId, id));

  const roundIds = rounds.map((r) => r.id);
  const allAssignments =
    roundIds.length > 0
      ? await db
          .select()
          .from(roundTableAssignmentsTable)
          .where(inArray(roundTableAssignmentsTable.roundId, roundIds))
      : [];

  const roundNumberById = new Map(rounds.map((r) => [r.id, r.roundNumber]));
  const assignmentMap = new Map<string, typeof allAssignments[0]>();
  for (const a of allAssignments) {
    const roundNum = roundNumberById.get(a.roundId);
    if (roundNum != null) {
      assignmentMap.set(`${roundNum}-${a.tableNumber}`, a);
    }
  }

  // playerToPairId: player → home pair based on initial assignment
  const playerToPairId = new Map<string, string>();
  for (const p of tournamentPlayerRows) {
    if (p.tableNumber != null && p.side != null) {
      playerToPairId.set(p.playerId, `${p.side.toLowerCase()}-${p.tableNumber}`);
    }
  }

  // ── Individual format ───────────────────────────────────────────────────────
  if (tournament.format === "individual") {
    const playerScores = new Map<string, { total: number; boardsPlayed: number }>();
    for (const p of tournamentPlayerRows) {
      if (!playerScores.has(p.playerId)) playerScores.set(p.playerId, { total: 0, boardsPlayed: 0 });
    }

    for (const result of results) {
      const score =
        tournament.scoringMode === "rubber"
          ? result.nsScore
          : calculateTableImps(result.nsScore);

      const assignment = assignmentMap.get(`${result.roundNumber}-${result.tableNumber}`);
      if (!assignment) continue;

      for (const pid of [assignment.nsPlayer1Id, assignment.nsPlayer2Id]) {
        if (pid) {
          const e = playerScores.get(pid) ?? { total: 0, boardsPlayed: 0 };
          e.total += score;
          e.boardsPlayed += 1;
          playerScores.set(pid, e);
        }
      }
      for (const pid of [assignment.ewPlayer1Id, assignment.ewPlayer2Id]) {
        if (pid) {
          const e = playerScores.get(pid) ?? { total: 0, boardsPlayed: 0 };
          e.total += -score;
          e.boardsPlayed += 1;
          playerScores.set(pid, e);
        }
      }
    }

    const playerInfoMap = new Map(tournamentPlayerRows.map((p) => [p.playerId, p]));
    const unsorted: StandingEntry[] = [];
    for (const [pid, stats] of playerScores) {
      const info = playerInfoMap.get(pid);
      if (!info) continue;
      unsorted.push({
        rank: 0,
        pairId: pid,
        side: "individual",
        playerId: pid,
        players: [{ fullName: info.fullName, nickname: info.nickname }],
        totalImps: Math.round(stats.total * 10) / 10,
        boardsPlayed: stats.boardsPlayed,
      });
    }
    rankEntries(unsorted);
    res.json(buildResponse(tournament, unsorted));
    return;
  }

  // ── Pairs format ────────────────────────────────────────────────────────────

  // Pre-initialise all pairs at 0
  const pairScores = new Map<string, { total: number; boardsPlayed: number }>();
  for (let t = 1; t <= tournament.tableCount; t++) {
    pairScores.set(`ns-${t}`, { total: 0, boardsPlayed: 0 });
    pairScores.set(`ew-${t}`, { total: 0, boardsPlayed: 0 });
  }

  if (tournament.scoringMode === "rubber") {
    // Group all boards by table, ordered by absoluteBoardNumber (already sorted)
    const boardsByTable = new Map<number, typeof results>();
    for (const r of results) {
      const arr = boardsByTable.get(r.tableNumber) ?? [];
      arr.push(r);
      boardsByTable.set(r.tableNumber, arr);
    }

    for (const [tableNum, tableBoards] of boardsByTable) {
      const { nsTotal } = computeRubberStandings(
        tableBoards.map((b) => ({ nsBelowLine: b.nsBelowLine ?? 0, nsScore: b.nsScore })),
      );

      // Find the NS and EW home pairs at this table via round assignments
      // For each board, trace back to the home pair
      const nsPairIds = new Set<string>();
      const ewPairIds = new Set<string>();
      for (const board of tableBoards) {
        const assignment = assignmentMap.get(`${board.roundNumber}-${board.tableNumber}`);
        if (!assignment) continue;
        for (const pid of [assignment.nsPlayer1Id, assignment.nsPlayer2Id]) {
          if (pid) { const p = playerToPairId.get(pid); if (p) nsPairIds.add(p); }
        }
        for (const pid of [assignment.ewPlayer1Id, assignment.ewPlayer2Id]) {
          if (pid) { const p = playerToPairId.get(pid); if (p) ewPairIds.add(p); }
        }
      }

      // If we can't identify the pairs, fall back to home table
      const nsPairId = nsPairIds.size > 0 ? [...nsPairIds][0] : `ns-${tableNum}`;
      const ewPairId = ewPairIds.size > 0 ? [...ewPairIds][0] : `ew-${tableNum}`;

      const nsEntry = pairScores.get(nsPairId) ?? { total: 0, boardsPlayed: 0 };
      nsEntry.total = nsTotal;
      nsEntry.boardsPlayed = tableBoards.length;
      pairScores.set(nsPairId, nsEntry);

      const ewEntry = pairScores.get(ewPairId) ?? { total: 0, boardsPlayed: 0 };
      ewEntry.total = -nsTotal;
      ewEntry.boardsPlayed = tableBoards.length;
      pairScores.set(ewPairId, ewEntry);
    }
  } else {
    // imp_table mode: table IMP per board
    for (const result of results) {
      const imp = calculateTableImps(result.nsScore);
      const assignment = assignmentMap.get(`${result.roundNumber}-${result.tableNumber}`);
      if (!assignment) continue;

      const nsPairIds = new Set<string>();
      const ewPairIds = new Set<string>();
      for (const pid of [assignment.nsPlayer1Id, assignment.nsPlayer2Id]) {
        if (pid) { const p = playerToPairId.get(pid); if (p) nsPairIds.add(p); }
      }
      for (const pid of [assignment.ewPlayer1Id, assignment.ewPlayer2Id]) {
        if (pid) { const p = playerToPairId.get(pid); if (p) ewPairIds.add(p); }
      }

      for (const pairId of nsPairIds) {
        const e = pairScores.get(pairId) ?? { total: 0, boardsPlayed: 0 };
        e.total += imp;
        e.boardsPlayed += 1;
        pairScores.set(pairId, e);
      }
      for (const pairId of ewPairIds) {
        const e = pairScores.get(pairId) ?? { total: 0, boardsPlayed: 0 };
        e.total += -imp;
        e.boardsPlayed += 1;
        pairScores.set(pairId, e);
      }
    }
  }

  // Build player info per pair
  const nsPairPlayers = new Map<number, Array<{ fullName: string; nickname?: string | null }>>();
  const ewPairPlayers = new Map<number, Array<{ fullName: string; nickname?: string | null }>>();
  for (const p of tournamentPlayerRows) {
    if (p.tableNumber == null) continue;
    if (p.side === "NS") {
      const arr = nsPairPlayers.get(p.tableNumber) ?? [];
      arr.push({ fullName: p.fullName, nickname: p.nickname });
      nsPairPlayers.set(p.tableNumber, arr);
    } else if (p.side === "EW") {
      const arr = ewPairPlayers.get(p.tableNumber) ?? [];
      arr.push({ fullName: p.fullName, nickname: p.nickname });
      ewPairPlayers.set(p.tableNumber, arr);
    }
  }

  const unsorted: StandingEntry[] = [];
  for (const [pairId, stats] of pairScores) {
    const [side, tableStr] = pairId.split("-") as ["ns" | "ew", string];
    const homeTable = parseInt(tableStr, 10);
    const sideUpper = side === "ns" ? "NS" : ("EW" as const);
    const players = side === "ns" ? (nsPairPlayers.get(homeTable) ?? []) : (ewPairPlayers.get(homeTable) ?? []);
    unsorted.push({
      rank: 0,
      pairId,
      side: sideUpper,
      homeTable,
      players,
      totalImps: Math.round(stats.total * 10) / 10,
      boardsPlayed: stats.boardsPlayed,
    });
  }

  rankEntries(unsorted);
  res.json(buildResponse(tournament, unsorted));
});

function rankEntries(entries: StandingEntry[]) {
  entries.sort((a, b) => b.totalImps - a.totalImps);
  let rank = 1;
  for (let i = 0; i < entries.length; i++) {
    if (i > 0 && entries[i].totalImps === entries[i - 1].totalImps) {
      entries[i].rank = entries[i - 1].rank;
    } else {
      entries[i].rank = rank;
    }
    rank++;
  }
}

function buildResponse(tournament: { id: string; format: string; movementType: string; scoringMode: string; status: string }, entries: StandingEntry[]): TournamentStandingsResponse {
  return {
    tournamentId: tournament.id,
    format: tournament.format,
    movementType: tournament.movementType ?? "mitchell",
    scoringMode: tournament.scoringMode,
    isFinished: tournament.status === "finished",
    standings: entries,
  };
}

export default router;
