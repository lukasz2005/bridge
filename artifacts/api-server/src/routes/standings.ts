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
import { calculateTableImps } from "../utils/bridgeScoring.js";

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
    res.status(422).json({ error: "Ranking IMP jest dostępny tylko dla turniejów z punktacją IMP stołowych" });
    return;
  }

  // Check access: organizer or participant (player in the tournament)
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

  // Fetch all board results
  const results = await db
    .select()
    .from(boardResultsTable)
    .where(eq(boardResultsTable.tournamentId, id));

  // Fetch tournament players with their home table assignments and player info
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

  // Fetch round assignments so we can map (roundNumber, tableNumber) → ewSourceTable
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

  // Create lookup: roundNumber → tableNumber → assignment
  const roundNumberById = new Map(rounds.map((r) => [r.id, r.roundNumber]));
  const assignmentMap = new Map<string, typeof allAssignments[0]>();
  for (const a of allAssignments) {
    const roundNum = roundNumberById.get(a.roundId);
    if (roundNum != null) {
      assignmentMap.set(`${roundNum}-${a.tableNumber}`, a);
    }
  }

  if (tournament.format === "individual") {
    // Individual: each player accumulates IMPs from boards they played
    const playerImps = new Map<string, { totalImps: number; boardsPlayed: number }>();

    // Initialize all tournament players
    for (const p of tournamentPlayerRows) {
      if (!playerImps.has(p.playerId)) {
        playerImps.set(p.playerId, { totalImps: 0, boardsPlayed: 0 });
      }
    }

    for (const result of results) {
      // ewScore is always the opposite of nsScore in duplicate bridge
      const imp = calculateTableImps(result.nsScore, -result.nsScore);
      const key = `${result.roundNumber}-${result.tableNumber}`;
      const assignment = assignmentMap.get(key);
      if (!assignment) continue;

      // NS positions (nsPlayer1 = North, nsPlayer2 = South) get +imp
      for (const pid of [assignment.nsPlayer1Id, assignment.nsPlayer2Id]) {
        if (pid) {
          const entry = playerImps.get(pid) ?? { totalImps: 0, boardsPlayed: 0 };
          entry.totalImps += imp;
          entry.boardsPlayed += 1;
          playerImps.set(pid, entry);
        }
      }

      // EW positions (ewPlayer1 = East, ewPlayer2 = West) get -imp
      for (const pid of [assignment.ewPlayer1Id, assignment.ewPlayer2Id]) {
        if (pid) {
          const entry = playerImps.get(pid) ?? { totalImps: 0, boardsPlayed: 0 };
          entry.totalImps += -imp;
          entry.boardsPlayed += 1;
          playerImps.set(pid, entry);
        }
      }
    }

    // Build standings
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
        totalImps: stats.totalImps,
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

    const response: TournamentStandingsResponse = {
      tournamentId: id,
      format: tournament.format,
      isFinished: tournament.status === "finished",
      standings: standingsUnsorted,
    };
    res.json(response);
    return;
  }

  // Pairs format: group by (homeTable, side)
  const pairImps = new Map<string, { totalImps: number; boardsPlayed: number }>();

  // Pre-initialize all pairs at 0 so they appear in standings even before playing
  for (let t = 1; t <= tournament.tableCount; t++) {
    pairImps.set(`ns-${t}`, { totalImps: 0, boardsPlayed: 0 });
    pairImps.set(`ew-${t}`, { totalImps: 0, boardsPlayed: 0 });
  }

  for (const result of results) {
    // ewScore is always the opposite of nsScore in duplicate bridge
    const imp = calculateTableImps(result.nsScore, -result.nsScore);
    const key = `${result.roundNumber}-${result.tableNumber}`;
    const assignment = assignmentMap.get(key);

    // NS pair at this result's table is always the home NS pair
    const nsPairId = `ns-${result.tableNumber}`;
    const nsCurrent = pairImps.get(nsPairId) ?? { totalImps: 0, boardsPlayed: 0 };
    nsCurrent.totalImps += imp;
    nsCurrent.boardsPlayed += 1;
    pairImps.set(nsPairId, nsCurrent);

    // EW pair: find their home table via ewSourceTable
    if (assignment && !assignment.isByeEw && assignment.ewSourceTable) {
      const ewPairId = `ew-${assignment.ewSourceTable}`;
      const ewCurrent = pairImps.get(ewPairId) ?? { totalImps: 0, boardsPlayed: 0 };
      ewCurrent.totalImps += -imp;
      ewCurrent.boardsPlayed += 1;
      pairImps.set(ewPairId, ewCurrent);
    }
  }

  // Build player info per pair (home table + side)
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
      totalImps: stats.totalImps,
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

  const response: TournamentStandingsResponse = {
    tournamentId: id,
    format: tournament.format,
    isFinished: tournament.status === "finished",
    standings: standingsUnsorted,
  };
  res.json(response);
});

export default router;
