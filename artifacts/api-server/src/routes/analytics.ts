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

type Suit = "C" | "D" | "H" | "S" | "NT";
type Direction = "N" | "S" | "E" | "W";

interface Position {
  pairId: string;          // ns-1, ew-3, or playerId for individual
  side: "NS" | "EW" | "individual";
  homeTable?: number;
  playerId?: string;
  label: string;           // human-readable name(s)
}

interface ContractStat {
  contract: string;        // e.g. "3NT", "4S"
  count: number;
  made: number;
  totalImps: number;
}

interface EntityStats {
  pairId: string;
  side: string;
  homeTable?: number;
  label: string;
  boardsPlayed: number;
  totalImps: number;
  avgImpsPerBoard: number;
  declared: number;
  declaredMade: number;
  declaredSetRate: number;     // share of contracts that went down when declaring
  defended: number;
  defendedSet: number;         // when defending, opp went down
  defendedSetRate: number;
  ntCount: number;
  ntImps: number;
  suitsCount: number;
  suitsImps: number;
  slamsBid: number;
  slamsMade: number;
  doubledFor: number;          // they were declarer in doubled contract
  doubledAgainst: number;      // they doubled the opponents
  redoubledCount: number;
  bigSwings: number;           // |IMP| >= 10
  zeroBoards: number;          // 0-impact boards
  favoriteContract?: string;   // most-played contract level+strain
  bestRoundDelta: number;      // best single-round IMP delta
  worstRoundDelta: number;
  stabilityStdev: number;      // stdev of per-board imp
  aggressionScore: number;     // mix of slams + doubles + bold contracts
  defenseScore: number;        // imps gained when defending
  comebackScore: number;       // last 1/3 vs first 1/3 delta
}

interface AnalyticsResponse {
  tournamentId: string;
  format: string;
  status: string;
  scoringMode: string;
  totals: {
    boards: number;
    pairs: number;
    avgImpsPerBoard: number;
  };
  entities: EntityStats[];
  rankings: {
    aggression: Array<{ pairId: string; label: string; value: number }>;
    stability: Array<{ pairId: string; label: string; value: number }>;
    defense: Array<{ pairId: string; label: string; value: number }>;
    slams: Array<{ pairId: string; label: string; value: number }>;
    comeback: Array<{ pairId: string; label: string; value: number }>;
  };
}

function contractStrain(level: number, suit: Suit) {
  const sym: Record<Suit, string> = { C: "♣", D: "♦", H: "♥", S: "♠", NT: "BA" };
  return `${level}${sym[suit]}`;
}

function stdev(arr: number[]): number {
  if (arr.length === 0) return 0;
  const mean = arr.reduce((s, v) => s + v, 0) / arr.length;
  const variance = arr.reduce((s, v) => s + (v - mean) ** 2, 0) / arr.length;
  return Math.sqrt(variance);
}

async function loadTournamentContext(id: string) {
  const [tournament] = await db.select().from(tournamentsTable).where(eq(tournamentsTable.id, id));
  if (!tournament) return null;

  const results = await db.select().from(boardResultsTable).where(eq(boardResultsTable.tournamentId, id));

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

  return { tournament, results, tournamentPlayerRows, assignmentMap };
}

async function checkAccess(req: any, tournamentId: string, organizerId: string): Promise<boolean> {
  const userId = req.user!.id;
  if (organizerId === userId) return true;
  const rows = await db
    .select({ id: tournamentPlayersTable.id })
    .from(tournamentPlayersTable)
    .innerJoin(playersTable, eq(playersTable.id, tournamentPlayersTable.playerId))
    .where(and(eq(tournamentPlayersTable.tournamentId, tournamentId), eq(playersTable.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

/**
 * Compute the per-position stats for a tournament.
 * For pairs format: positions are NS/EW pairs by home table.
 * For individual: positions are players.
 */
function computeEntities(
  tournament: { format: string; tableCount: number },
  results: Array<typeof boardResultsTable.$inferSelect>,
  tournamentPlayerRows: Array<{ playerId: string; tableNumber: number | null; side: string | null; fullName: string; nickname: string | null }>,
  assignmentMap: Map<string, any>,
): EntityStats[] {
  const isIndividual = tournament.format === "individual";

  // Build positions
  const positions = new Map<string, Position>();

  if (isIndividual) {
    for (const p of tournamentPlayerRows) {
      const label = p.nickname ? `${p.fullName} (${p.nickname})` : p.fullName;
      positions.set(p.playerId, {
        pairId: p.playerId,
        side: "individual",
        playerId: p.playerId,
        label,
      });
    }
  } else {
    const byPair = new Map<string, Array<{ fullName: string; nickname: string | null }>>();
    for (const p of tournamentPlayerRows) {
      if (p.tableNumber == null || !p.side) continue;
      const id = `${p.side.toLowerCase()}-${p.tableNumber}`;
      const arr = byPair.get(id) ?? [];
      arr.push({ fullName: p.fullName, nickname: p.nickname });
      byPair.set(id, arr);
    }
    for (let t = 1; t <= tournament.tableCount; t++) {
      for (const side of ["ns", "ew"] as const) {
        const id = `${side}-${t}`;
        const players = byPair.get(id) ?? [];
        const label = players.length > 0
          ? players.map((p) => p.fullName).join(" / ")
          : `${side.toUpperCase()} • Stół ${t}`;
        positions.set(id, {
          pairId: id,
          side: side === "ns" ? "NS" : "EW",
          homeTable: t,
          label,
        });
      }
    }
  }

  // Per-position aggregator
  interface Bucket {
    pos: Position;
    boardsPlayed: number;
    totalImps: number;
    declared: number;
    declaredMade: number;
    defended: number;
    defendedSet: number;
    ntCount: number;
    ntImps: number;
    suitsCount: number;
    suitsImps: number;
    slamsBid: number;
    slamsMade: number;
    doubledFor: number;
    doubledAgainst: number;
    redoubledCount: number;
    bigSwings: number;
    zeroBoards: number;
    contractCounts: Map<string, number>;
    perBoardImps: number[];
    roundDeltas: Map<number, number>;
  }

  const buckets = new Map<string, Bucket>();
  for (const [id, pos] of positions) {
    buckets.set(id, {
      pos,
      boardsPlayed: 0,
      totalImps: 0,
      declared: 0,
      declaredMade: 0,
      defended: 0,
      defendedSet: 0,
      ntCount: 0,
      ntImps: 0,
      suitsCount: 0,
      suitsImps: 0,
      slamsBid: 0,
      slamsMade: 0,
      doubledFor: 0,
      doubledAgainst: 0,
      redoubledCount: 0,
      bigSwings: 0,
      zeroBoards: 0,
      contractCounts: new Map(),
      perBoardImps: [],
      roundDeltas: new Map(),
    });
  }

  /** Distribute a board result to the relevant positions. */
  for (const r of results) {
    const imp = calculateTableImps(r.nsScore);
    const decl = r.declarer as Direction;
    const declaringSide: "NS" | "EW" = decl === "N" || decl === "S" ? "NS" : "EW";
    const made = r.result >= 0;
    const isSlam = r.level >= 6;
    const isNT = r.suit === "NT";
    const contractStr = contractStrain(r.level, r.suit as Suit);

    const key = `${r.roundNumber}-${r.tableNumber}`;
    const assignment = assignmentMap.get(key);

    let nsTargets: string[] = [];
    let ewTargets: string[] = [];

    if (isIndividual) {
      if (assignment) {
        nsTargets = [assignment.nsPlayer1Id, assignment.nsPlayer2Id].filter((x: any) => !!x);
        ewTargets = [assignment.ewPlayer1Id, assignment.ewPlayer2Id].filter((x: any) => !!x);
      }
    } else {
      nsTargets = [`ns-${r.tableNumber}`];
      if (assignment && !assignment.isByeEw && assignment.ewSourceTable) {
        ewTargets = [`ew-${assignment.ewSourceTable}`];
      }
    }

    const apply = (targetIds: string[], sideAtTable: "NS" | "EW", impForThem: number) => {
      for (const tid of targetIds) {
        const b = buckets.get(tid);
        if (!b) continue;
        b.boardsPlayed++;
        b.totalImps += impForThem;
        b.perBoardImps.push(impForThem);
        b.roundDeltas.set(r.roundNumber, (b.roundDeltas.get(r.roundNumber) ?? 0) + impForThem);
        if (Math.abs(impForThem) >= 10) b.bigSwings++;
        if (impForThem === 0) b.zeroBoards++;

        const isDeclaring = sideAtTable === declaringSide;
        if (isDeclaring) {
          b.declared++;
          b.contractCounts.set(contractStr, (b.contractCounts.get(contractStr) ?? 0) + 1);
          if (made) b.declaredMade++;
          if (isNT) {
            b.ntCount++;
            b.ntImps += impForThem;
          } else {
            b.suitsCount++;
            b.suitsImps += impForThem;
          }
          if (isSlam) {
            b.slamsBid++;
            if (made) b.slamsMade++;
          }
          if (r.doubled === "doubled") b.doubledFor++;
          if (r.doubled === "redoubled") b.redoubledCount++;
        } else {
          b.defended++;
          if (!made) b.defendedSet++;
          // they "doubled the opponents" if contract was doubled and they're defending
          if (r.doubled === "doubled") b.doubledAgainst++;
        }
      }
    };

    apply(nsTargets, "NS", imp);
    apply(ewTargets, "EW", -imp);
  }

  // Build EntityStats
  const entities: EntityStats[] = [];
  for (const b of buckets.values()) {
    const favorite = [...b.contractCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const deltas = [...b.roundDeltas.values()];
    const bestRoundDelta = deltas.length > 0 ? Math.max(...deltas) : 0;
    const worstRoundDelta = deltas.length > 0 ? Math.min(...deltas) : 0;

    // Comeback: compare last third of rounds vs first third
    const sortedRounds = [...b.roundDeltas.keys()].sort((a, b) => a - b);
    let comebackScore = 0;
    if (sortedRounds.length >= 3) {
      const third = Math.max(1, Math.floor(sortedRounds.length / 3));
      const firstThirdRounds = sortedRounds.slice(0, third);
      const lastThirdRounds = sortedRounds.slice(-third);
      const sumFirst = firstThirdRounds.reduce((s, rn) => s + (b.roundDeltas.get(rn) ?? 0), 0);
      const sumLast = lastThirdRounds.reduce((s, rn) => s + (b.roundDeltas.get(rn) ?? 0), 0);
      comebackScore = sumLast - sumFirst;
    }

    // Aggression: slams + doubles + redoubles + games declared
    const aggressionScore = b.slamsBid * 3 + b.doubledFor * 1 + b.redoubledCount * 2 + b.bigSwings * 0.5;
    // Defense: imps gained on defended boards (use defendedSet count for now since we don't track per-side imps)
    const defenseScore = b.defendedSet * 2 + b.doubledAgainst * 2;

    entities.push({
      pairId: b.pos.pairId,
      side: b.pos.side,
      homeTable: b.pos.homeTable,
      label: b.pos.label,
      boardsPlayed: b.boardsPlayed,
      totalImps: b.totalImps,
      avgImpsPerBoard: b.boardsPlayed > 0 ? +(b.totalImps / b.boardsPlayed).toFixed(2) : 0,
      declared: b.declared,
      declaredMade: b.declaredMade,
      declaredSetRate: b.declared > 0 ? +((b.declared - b.declaredMade) / b.declared).toFixed(3) : 0,
      defended: b.defended,
      defendedSet: b.defendedSet,
      defendedSetRate: b.defended > 0 ? +(b.defendedSet / b.defended).toFixed(3) : 0,
      ntCount: b.ntCount,
      ntImps: b.ntImps,
      suitsCount: b.suitsCount,
      suitsImps: b.suitsImps,
      slamsBid: b.slamsBid,
      slamsMade: b.slamsMade,
      doubledFor: b.doubledFor,
      doubledAgainst: b.doubledAgainst,
      redoubledCount: b.redoubledCount,
      bigSwings: b.bigSwings,
      zeroBoards: b.zeroBoards,
      favoriteContract: favorite,
      bestRoundDelta,
      worstRoundDelta,
      stabilityStdev: +stdev(b.perBoardImps).toFixed(2),
      aggressionScore: +aggressionScore.toFixed(1),
      defenseScore: +defenseScore.toFixed(1),
      comebackScore: +comebackScore.toFixed(1),
    });
  }

  return entities;
}

function rankBy<T>(arr: EntityStats[], picker: (e: EntityStats) => number, take = 5) {
  return [...arr]
    .filter((e) => e.boardsPlayed > 0)
    .sort((a, b) => picker(b) - picker(a))
    .slice(0, take)
    .map((e) => ({ pairId: e.pairId, label: e.label, value: picker(e) }));
}

router.get("/tournaments/:id/analytics", requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const ctx = await loadTournamentContext(id);
  if (!ctx) {
    res.status(404).json({ error: "Tournament not found" });
    return;
  }
  if (!(await checkAccess(req, id, ctx.tournament.organizerId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const entities = computeEntities(
    ctx.tournament,
    ctx.results,
    ctx.tournamentPlayerRows,
    ctx.assignmentMap,
  );

  const totalImps = entities.reduce((s, e) => s + Math.abs(e.totalImps), 0);
  const totalBoards = entities.reduce((s, e) => s + e.boardsPlayed, 0);

  const response: AnalyticsResponse = {
    tournamentId: id,
    format: ctx.tournament.format,
    status: ctx.tournament.status,
    scoringMode: ctx.tournament.scoringMode,
    totals: {
      boards: ctx.results.length,
      pairs: entities.filter((e) => e.boardsPlayed > 0).length,
      avgImpsPerBoard: totalBoards > 0 ? +(totalImps / totalBoards).toFixed(2) : 0,
    },
    entities: entities.sort((a, b) => b.totalImps - a.totalImps),
    rankings: {
      aggression: rankBy(entities, (e) => e.aggressionScore),
      stability: rankBy(entities, (e) => -e.stabilityStdev), // lower stdev = more stable, invert for sort
      defense: rankBy(entities, (e) => e.defenseScore),
      slams: rankBy(entities, (e) => e.slamsBid * 10 + e.slamsMade),
      comeback: rankBy(entities, (e) => e.comebackScore),
    },
  };

  // Re-positivize stability values for display (invert back)
  response.rankings.stability = response.rankings.stability.map((r) => ({
    ...r,
    value: -r.value,
  }));

  res.json(response);
});

// ─── Export ────────────────────────────────────────────────────────────────

router.get("/tournaments/:id/export", requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const format = ((req.query.format as string) ?? "json").toLowerCase();
  const ctx = await loadTournamentContext(id);
  if (!ctx) {
    res.status(404).json({ error: "Tournament not found" });
    return;
  }
  if (!(await checkAccess(req, id, ctx.tournament.organizerId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const safeName = ctx.tournament.name.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60) || "tournament";

  if (format === "csv") {
    const header = [
      "round",
      "table",
      "board",
      "level",
      "suit",
      "doubled",
      "declarer",
      "result",
      "ns_score",
      "table_imps_ns",
    ].join(",");
    // CSV-safe formatter: quote any value, double internal quotes,
    // and prefix risky leading characters (=, +, -, @, tab, CR) with a single quote
    // to neutralize spreadsheet formula injection.
    const csv = (v: unknown): string => {
      let s = v === null || v === undefined ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = ctx.results
      .sort((a, b) => a.roundNumber - b.roundNumber || a.tableNumber - b.tableNumber || a.absoluteBoardNumber - b.absoluteBoardNumber)
      .map((r) => {
      const imp = calculateTableImps(r.nsScore);
        return [
          r.roundNumber, r.tableNumber, r.absoluteBoardNumber, r.level,
          r.suit, r.doubled, r.declarer, r.result, r.nsScore, imp,
        ].map(csv).join(",");
      });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.csv"`);
    res.send([header, ...lines].join("\n"));
    return;
  }

  // JSON archive — full snapshot
  const entities = computeEntities(ctx.tournament, ctx.results, ctx.tournamentPlayerRows, ctx.assignmentMap);
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", `attachment; filename="${safeName}.json"`);
  res.json({
    exportedAt: new Date().toISOString(),
    tournament: {
      id: ctx.tournament.id,
      name: ctx.tournament.name,
      format: ctx.tournament.format,
      status: ctx.tournament.status,
      tableCount: ctx.tournament.tableCount,
      roundCount: ctx.tournament.roundCount,
      dealsPerRound: ctx.tournament.dealsPerRound,
      scoringMode: ctx.tournament.scoringMode,
      vulnerabilityMode: ctx.tournament.vulnerabilityMode,
      createdAt: ctx.tournament.createdAt,
    },
    players: ctx.tournamentPlayerRows,
    results: ctx.results,
    analytics: entities,
  });
});

export default router;
