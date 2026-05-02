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
    const imp = calculateTableImps(r.nsScore, -r.nsScore);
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
  const { id } = req.params;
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
  const { id } = req.params;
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
        const imp = calculateTableImps(r.nsScore, -r.nsScore);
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

// ─── AI features ───────────────────────────────────────────────────────────

async function callClaude(systemPrompt: string, userPrompt: string, maxTokens = 800): Promise<string> {
  const baseUrl = process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL;
  const apiKey = process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY;
  if (!baseUrl || !apiKey) {
    throw new Error("Anthropic AI integration not configured");
  }
  const url = `${baseUrl.replace(/\/$/, "")}/v1/messages`;
  const r = await fetch(url, {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5",
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    }),
  });
  if (!r.ok) {
    const text = await r.text();
    throw new Error(`Anthropic ${r.status}: ${text.slice(0, 300)}`);
  }
  const data: any = await r.json();
  const text = (data.content ?? []).map((c: any) => c.text ?? "").join("").trim();
  return text || "(brak odpowiedzi)";
}

router.post("/tournaments/:id/ai/summary", requireAuth, async (req, res) => {
  const { id } = req.params;
  const lang = ((req.body?.lang as string) ?? "pl").toLowerCase() === "en" ? "en" : "pl";
  const ctx = await loadTournamentContext(id);
  if (!ctx) {
    res.status(404).json({ error: "Tournament not found" });
    return;
  }
  if (!(await checkAccess(req, id, ctx.tournament.organizerId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const entities = computeEntities(ctx.tournament, ctx.results, ctx.tournamentPlayerRows, ctx.assignmentMap);
  const top = entities.slice(0, 5).map((e) => ({
    name: e.label,
    imps: e.totalImps,
    boards: e.boardsPlayed,
    fav: e.favoriteContract,
  }));

  const sys = lang === "en"
    ? "You are a friendly bridge tournament commentator. Keep it warm, concise, max 5 short paragraphs. Reply in English."
    : "Jesteś sympatycznym komentatorem turnieju brydżowego. Pisz ciepło, zwięźle, maks. 5 krótkich akapitów. Odpowiedz po polsku.";

  const user = JSON.stringify({
    name: ctx.tournament.name,
    format: ctx.tournament.format,
    status: ctx.tournament.status,
    rounds: ctx.tournament.roundCount,
    boardsEntered: ctx.results.length,
    top,
    rankings: {
      slams: entities.filter((e) => e.slamsBid > 0).slice(0, 3).map((e) => ({ name: e.label, slamsBid: e.slamsBid, slamsMade: e.slamsMade })),
      aggression: [...entities].sort((a, b) => b.aggressionScore - a.aggressionScore).slice(0, 3).map((e) => ({ name: e.label, score: e.aggressionScore })),
      stability: [...entities].filter((e) => e.boardsPlayed > 3).sort((a, b) => a.stabilityStdev - b.stabilityStdev).slice(0, 3).map((e) => ({ name: e.label, stdev: e.stabilityStdev })),
    },
  });

  try {
    const text = await callClaude(sys, user, 700);
    res.json({ summary: text });
  } catch (e: any) {
    res.status(502).json({ error: e.message ?? "AI error" });
  }
});

router.post("/tournaments/:id/ai/suspicious", requireAuth, async (req, res) => {
  const { id } = req.params;
  const lang = ((req.body?.lang as string) ?? "pl").toLowerCase() === "en" ? "en" : "pl";
  const ctx = await loadTournamentContext(id);
  if (!ctx) {
    res.status(404).json({ error: "Tournament not found" });
    return;
  }
  if (ctx.tournament.organizerId !== req.user!.id) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  // Heuristic candidates first — feed only suspicious ones to AI
  const candidates: Array<{ row: any; reasons: string[] }> = [];
  for (const r of ctx.results) {
    const reasons: string[] = [];
    // grand slam doubled redoubled?
    if (r.level === 7 && r.doubled !== "none") reasons.push("Wielki szlem z kontrą/rekontrą");
    // big undertricks (>= 5)
    if (r.result <= -5) reasons.push(`Bardzo duży wpadek (${r.result})`);
    // 7-level made non-vul, no NT, may want check
    if (r.level === 7 && r.result >= 0) reasons.push("Wielki szlem zrealizowany — warto potwierdzić");
    // overtrick beyond 7 (validation should block, but keep)
    if (r.result + r.level > 7 && r.result > 0) reasons.push("Nadróbka przekraczająca 7 lew");
    // huge swing
    const imp = calculateTableImps(r.nsScore, -r.nsScore);
    if (Math.abs(imp) >= 22) reasons.push(`Bardzo duże IMP-y na rozdaniu (${imp})`);
    // doubled partscore (1- or 2-level made with redouble)
    if (r.level <= 2 && r.doubled === "redoubled") reasons.push("Częściówka z rekontrą");
    if (reasons.length > 0) candidates.push({ row: r, reasons });
  }

  if (candidates.length === 0) {
    res.json({
      flagged: [],
      summary: lang === "en"
        ? "No suspicious entries detected by heuristics."
        : "Heurystyki nie wykryły podejrzanych wpisów.",
    });
    return;
  }

  const sys = lang === "en"
    ? "You are a bridge data quality reviewer. Given suspicious board entries, briefly explain (1 short sentence each) why each looks unusual and whether to verify. Plain text. Reply in English."
    : "Jesteś recenzentem jakości danych w brydżu. Dla podejrzanych wpisów rozdań krótko (po 1 zdaniu) wyjaśnij, dlaczego są nietypowe i czy warto je zweryfikować. Czysty tekst. Odpowiedz po polsku.";

  const userPayload = candidates.slice(0, 25).map((c) => ({
    round: c.row.roundNumber,
    table: c.row.tableNumber,
    board: c.row.absoluteBoardNumber,
    contract: `${c.row.level}${c.row.suit}${c.row.doubled === "doubled" ? "X" : c.row.doubled === "redoubled" ? "XX" : ""} by ${c.row.declarer}`,
    result: c.row.result,
    nsScore: c.row.nsScore,
    flags: c.reasons,
  }));

  try {
    const text = await callClaude(sys, JSON.stringify(userPayload), 800);
    res.json({
      flagged: candidates.map((c) => ({
        resultId: c.row.id,
        round: c.row.roundNumber,
        table: c.row.tableNumber,
        board: c.row.absoluteBoardNumber,
        reasons: c.reasons,
      })),
      summary: text,
    });
  } catch (e: any) {
    res.status(502).json({ error: e.message ?? "AI error" });
  }
});

router.post("/tournaments/:id/ai/coaching", requireAuth, async (req, res) => {
  const { id } = req.params;
  const lang = ((req.body?.lang as string) ?? "pl").toLowerCase() === "en" ? "en" : "pl";
  const pairId = (req.body?.pairId as string) ?? null;
  const ctx = await loadTournamentContext(id);
  if (!ctx) {
    res.status(404).json({ error: "Tournament not found" });
    return;
  }
  if (!(await checkAccess(req, id, ctx.tournament.organizerId))) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const entities = computeEntities(ctx.tournament, ctx.results, ctx.tournamentPlayerRows, ctx.assignmentMap);
  const target = pairId ? entities.find((e) => e.pairId === pairId) : entities[0];
  if (!target) {
    res.status(404).json({ error: "No data" });
    return;
  }

  const sys = lang === "en"
    ? "You are a friendly bridge coach. Based on the player's stats from one tournament, give 3-5 short bullet tips on what to work on. Direct, encouraging, technical when relevant. Reply in English."
    : "Jesteś sympatycznym trenerem brydża. Na podstawie statystyk z jednego turnieju podaj 3–5 krótkich wskazówek (lista), nad czym warto pracować. Bezpośrednio, motywująco, technicznie gdy trzeba. Odpowiedz po polsku.";

  try {
    const text = await callClaude(sys, JSON.stringify(target), 600);
    res.json({ pairId: target.pairId, label: target.label, tips: text });
  } catch (e: any) {
    res.status(502).json({ error: e.message ?? "AI error" });
  }
});

export default router;
