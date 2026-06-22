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
import { eq, and, inArray } from "drizzle-orm";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { convertToImp, calculateCrossImps } from "../utils/bridgeScoring.js";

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
  isFinished: boolean;
  standings: StandingEntry[];
}

router.get("/tournaments/:id/standings", requireAuth, async (req, res) => {
  const { id } = req.params;

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, id));

  if (!tournament) {
    res.status(404).json({ error: "Turniej nie znaleziony" });
    return;
  }

  if (tournament.scoringMode !== "imp_table") {
    res.status(422).json({ error: "Ranking IMP jest dostępny tylko dla turniejów z punktacją IMP" });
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
    .where(eq(boardResultsTable.tournamentId, id));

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

  // ── Cross-IMP calculation ───────────────────────────────────────────────────
  // For each board (absoluteBoardNumber), compare every table's NS score
  // against all other tables' NS scores → Cross-IMP (average of pairwise IMPs).
  // Key: `${roundNumber}-${tableNumber}-${absoluteBoardNumber}` → Cross-IMP value
  const crossImpMap = new Map<string, number>();

  const boardResultMap = new Map<number, typeof results>();
  for (const result of results) {
    const arr = boardResultMap.get(result.absoluteBoardNumber) ?? [];
    arr.push(result);
    boardResultMap.set(result.absoluteBoardNumber, arr);
  }

  for (const [boardNum, boardResults] of boardResultMap) {
    const nsScores = boardResults.map((r) => r.nsScore);
    const crossImps = calculateCrossImps(nsScores);
    for (let i = 0; i < boardResults.length; i++) {
      const r = boardResults[i];
      crossImpMap.set(`${r.roundNumber}-${r.tableNumber}-${boardNum}`, crossImps[i]);
    }
  }

  // ── Individual format ───────────────────────────────────────────────────────
  if (tournament.format === "individual") {
    const playerImps = new Map<string, { totalImps: number; boardsPlayed: number }>();
    for (const p of tournamentPlayerRows) {
      if (!playerImps.has(p.playerId)) {
        playerImps.set(p.playerId, { totalImps: 0, boardsPlayed: 0 });
      }
    }

    for (const result of results) {
      const crossImp = crossImpMap.get(`${result.roundNumber}-${result.tableNumber}-${result.absoluteBoardNumber}`) ?? 0;
      const key = `${result.roundNumber}-${result.tableNumber}`;
      const assignment = assignmentMap.get(key);
      if (!assignment) continue;

      for (const pid of [assignment.nsPlayer1Id, assignment.nsPlayer2Id]) {
        if (pid) {
          const entry = playerImps.get(pid) ?? { totalImps: 0, boardsPlayed: 0 };
          entry.totalImps += crossImp;
          entry.boardsPlayed += 1;
          playerImps.set(pid, entry);
        }
      }

      for (const pid of [assignment.ewPlayer1Id, assignment.ewPlayer2Id]) {
        if (pid) {
          const entry = playerImps.get(pid) ?? { totalImps: 0, boardsPlayed: 0 };
          entry.totalImps += -crossImp;
          entry.boardsPlayed += 1;
          playerImps.set(pid, entry);
        }
      }
    }

    const playerInfoMap = new Map(tournamentPlayerRows.map((p) => [p.playerId, p]));
    const standingsUnsorted: StandingEntry[] = [];

    for (const [pid, stats] of playerImps) {
      const info = playerInfoMap.get(pid);
      if (!info) continue;
      standingsUnsorted.push({
        rank: 0,
        pairId: pid,
        side: "individual",
        playerId: pid,
        players: [{ fullName: info.fullName, nickname: info.nickname }],
        totalImps: Math.round(stats.totalImps * 10) / 10,
        boardsPlayed: stats.boardsPlayed,
      });
    }

    standingsUnsorted.sort((a, b) => b.totalImps - a.totalImps);
    let rank = 1;
    for (let i = 0; i < standingsUnsorted.length; i++) {
      if (i > 0 && standingsUnsorted[i].totalImps === standingsUnsorted[i - 1].totalImps) {
        standingsUnsorted[i].rank = standingsUnsorted[i - 1].rank;
      } else {
        standingsUnsorted[i].rank = rank;
      }
      rank++;
    }

    res.json({
      tournamentId: id,
      format: tournament.format,
      movementType: tournament.movementType ?? "mitchell",
      isFinished: tournament.status === "finished",
      standings: standingsUnsorted,
    } satisfies TournamentStandingsResponse);
    return;
  }

  // ── Pairs format (Mitchell or Howell) ───────────────────────────────────────
  // Build playerid → pairId map from initial assignment
  const playerToPairId = new Map<string, string>();
  for (const p of tournamentPlayerRows) {
    if (p.tableNumber != null && p.side != null) {
      playerToPairId.set(p.playerId, `${p.side.toLowerCase()}-${p.tableNumber}`);
    }
  }

  const pairImps = new Map<string, { totalImps: number; boardsPlayed: number }>();

  // Pre-initialise all pairs at 0 so they appear in standings even before playing
  for (let t = 1; t <= tournament.tableCount; t++) {
    pairImps.set(`ns-${t}`, { totalImps: 0, boardsPlayed: 0 });
    pairImps.set(`ew-${t}`, { totalImps: 0, boardsPlayed: 0 });
  }

  for (const result of results) {
    const crossImp = crossImpMap.get(`${result.roundNumber}-${result.tableNumber}-${result.absoluteBoardNumber}`) ?? 0;
    const assignKey = `${result.roundNumber}-${result.tableNumber}`;
    const assignment = assignmentMap.get(assignKey);
    if (!assignment) continue;

    // Identify NS pair from round assignment → player → initial pairId
    const nsPlayerIds = [assignment.nsPlayer1Id, assignment.nsPlayer2Id].filter((pid): pid is string => !!pid);
    const ewPlayerIds = [assignment.ewPlayer1Id, assignment.ewPlayer2Id].filter((pid): pid is string => !!pid);

    const nsPairIds = new Set(nsPlayerIds.map((pid) => playerToPairId.get(pid)).filter((id): id is string => !!id));
    const ewPairIds = new Set(ewPlayerIds.map((pid) => playerToPairId.get(pid)).filter((id): id is string => !!id));

    for (const pairId of nsPairIds) {
      const entry = pairImps.get(pairId) ?? { totalImps: 0, boardsPlayed: 0 };
      entry.totalImps += crossImp;
      entry.boardsPlayed += 1;
      pairImps.set(pairId, entry);
    }

    for (const pairId of ewPairIds) {
      const entry = pairImps.get(pairId) ?? { totalImps: 0, boardsPlayed: 0 };
      entry.totalImps += -crossImp;
      entry.boardsPlayed += 1;
      pairImps.set(pairId, entry);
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

  const standingsUnsorted: StandingEntry[] = [];

  for (const [pairId, stats] of pairImps) {
    const [side, tableStr] = pairId.split("-") as ["ns" | "ew", string];
    const homeTable = parseInt(tableStr, 10);
    const sideUpper = side === "ns" ? "NS" : ("EW" as const);
    const players = side === "ns"
      ? (nsPairPlayers.get(homeTable) ?? [])
      : (ewPairPlayers.get(homeTable) ?? []);

    standingsUnsorted.push({
      rank: 0,
      pairId,
      side: sideUpper,
      homeTable,
      players,
      totalImps: Math.round(stats.totalImps * 10) / 10,
      boardsPlayed: stats.boardsPlayed,
    });
  }

  standingsUnsorted.sort((a, b) => b.totalImps - a.totalImps);

  let rank = 1;
  for (let i = 0; i < standingsUnsorted.length; i++) {
    if (i > 0 && standingsUnsorted[i].totalImps === standingsUnsorted[i - 1].totalImps) {
      standingsUnsorted[i].rank = standingsUnsorted[i - 1].rank;
    } else {
      standingsUnsorted[i].rank = rank;
    }
    rank++;
  }

  res.json({
    tournamentId: id,
    format: tournament.format,
    movementType: tournament.movementType ?? "mitchell",
    isFinished: tournament.status === "finished",
    standings: standingsUnsorted,
  } satisfies TournamentStandingsResponse);
});

export default router;
