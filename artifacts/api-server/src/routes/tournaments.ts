import { Router, type IRouter } from "express";
import { db, tournamentsTable, tournamentPlayersTable, playersTable, tournamentRoundsTable, roundTableAssignmentsTable } from "@workspace/db";
import { eq, and, inArray, or } from "drizzle-orm";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { createTournamentSchema } from "@workspace/db";
import { z } from "zod/v4";
import { validateConfiguration, validatePairConfiguration } from "@workspace/bridge-core";

const router: IRouter = Router();

function generateJoinCode(): string {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

async function getTableOccupancy(tournamentId: string, tableNumber: number, excludePlayerId?: string) {
  const players = await db
    .select()
    .from(tournamentPlayersTable)
    .where(
      and(
        eq(tournamentPlayersTable.tournamentId, tournamentId),
        eq(tournamentPlayersTable.tableNumber, tableNumber),
      ),
    );
  return excludePlayerId ? players.filter((p) => p.playerId !== excludePlayerId) : players;
}

// Standard bridge vulnerability cycle for boards 1-16 (repeating)
const VULNERABILITY_STANDARD: Array<"none" | "ns" | "ew" | "both"> = [
  "none", "ns", "ew", "both",
  "ns", "ew", "both", "none",
  "ew", "both", "none", "ns",
  "both", "none", "ns", "ew",
];

const DEALERS: Array<"N" | "E" | "S" | "W"> = ["N", "E", "S", "W"];

/**
 * Vulnerability schemes:
 * - standard:   the WBF/BBO 16-deal cycle (none, ns, ew, both, ...)
 * - all_none:   every board is "obie po"
 * - ns_first:   shift the standard cycle so board #1 is "NS przed"
 * - ew_first:   shift the standard cycle so board #1 is "EW przed"
 * - both_first: shift the standard cycle so board #1 is "Obie przed"
 */
function vulnerabilityForBoard(
  absoluteBoardNumber: number,
  vulnerabilityMode: string,
): "none" | "ns" | "ew" | "both" {
  if (vulnerabilityMode === "all_none") return "none";
  const offset =
    vulnerabilityMode === "ns_first"
      ? 1
      : vulnerabilityMode === "ew_first"
        ? 2
        : vulnerabilityMode === "both_first"
          ? 3
          : 0;
  const idx = (absoluteBoardNumber - 1 + offset) % 16;
  return VULNERABILITY_STANDARD[idx];
}

function getDealInfo(absoluteBoardNumber: number, vulnerabilityMode: string) {
  const dealerIdx = (absoluteBoardNumber - 1) % 4;
  const vulnerability = vulnerabilityForBoard(absoluteBoardNumber, vulnerabilityMode);
  return {
    absoluteBoardNumber,
    dealer: DEALERS[dealerIdx],
    vulnerability,
  };
}

export { vulnerabilityForBoard };

function vulnerabilityLabel(v: string): string {
  if (v === "none") return "Obie po";
  if (v === "ns") return "NS przed";
  if (v === "ew") return "EW przed";
  if (v === "both") return "Obie przed";
  return v;
}

interface PlayerInfo { id: string; fullName: string; nickname?: string | null }

/**
 * Howell movement for 2N pairs across N tables.
 * Uses the polygon round-robin algorithm — all pairs move each round,
 * and each pair meets every other pair exactly once in 2N-1 rounds.
 *
 * Pair numbering (0-indexed internally):
 *   0..N-1  = initial NS pairs at tables 1..N
 *   N..2N-1 = initial EW pairs at tables 1..N
 *
 * The "pivot" is pair 0 (initial NS at table 1). It stays at table 1 each
 * round but alternates NS/EW. All other pairs rotate.
 */
function buildHowellSchedule(
  tableCount: number,
  roundCount: number,
  nsMap: Map<number, [string | null, string | null]>,
  ewMap: Map<number, [string | null, string | null]>,
): Array<Array<TableRound>> {
  const N = tableCount;
  const totalPairs = 2 * N;

  // Pair data: indices 0..N-1 = NS pairs at tables 1..N,  N..2N-1 = EW pairs at tables 1..N
  const pairData: Array<[string | null, string | null]> = [];
  for (let t = 1; t <= N; t++) pairData.push(nsMap.get(t) ?? [null, null]);
  for (let t = 1; t <= N; t++) pairData.push(ewMap.get(t) ?? [null, null]);

  // Rotating list: pairs 1..2N-1 (pair 0 is the fixed pivot)
  const rotating = Array.from({ length: totalPairs - 1 }, (_, i) => i + 1);
  const rotLen = rotating.length; // 2N-1

  const rounds: Array<Array<TableRound>> = [];

  for (let r = 0; r < roundCount; r++) {
    const rotated = rotating.map((_, i) => rotating[(i + r) % rotLen]);

    const tables: TableRound[] = [];

    // Table 1: pivot (pair 0) vs rotated[0]; pivot alternates NS/EW each round
    const pivotIsNs = r % 2 === 0;
    const p0 = pairData[0];
    const pr = pairData[rotated[0]];
    tables.push({
      tableNumber: 1,
      nsPlayer1Id: pivotIsNs ? p0[0] : pr[0],
      nsPlayer2Id: pivotIsNs ? p0[1] : pr[1],
      ewPlayer1Id: pivotIsNs ? pr[0] : p0[0],
      ewPlayer2Id: pivotIsNs ? pr[1] : p0[1],
      ewSourceTable: 0,
      isByeEw: false,
    });

    // Tables 2..N: rotated[t-1] vs rotated[2N-t]
    for (let t = 2; t <= N; t++) {
      const leftIdx = rotated[t - 1];
      const rightIdx = rotated[totalPairs - t]; // index 2N-t in rotated
      const pLeft = pairData[leftIdx];
      const pRight = pairData[rightIdx];
      const leftIsNs = (r + t) % 2 === 0;
      tables.push({
        tableNumber: t,
        nsPlayer1Id: leftIsNs ? pLeft[0] : pRight[0],
        nsPlayer2Id: leftIsNs ? pLeft[1] : pRight[1],
        ewPlayer1Id: leftIsNs ? pRight[0] : pLeft[0],
        ewPlayer2Id: leftIsNs ? pRight[1] : pLeft[1],
        ewSourceTable: 0,
        isByeEw: false,
      });
    }

    rounds.push(tables);
  }

  return rounds;
}

/**
 * Compute EW source table index for round R and real table T.
 * For even N: standard Mitchell bijection (no bye).
 * For odd N: uses N+1 rotation — one table per round gets a bye (no EW).
 *   Returns N+1 to indicate bye position.
 */
function ewSource(tableNumber: number, roundNumber: number, tableCount: number): number {
  if (tableCount % 2 === 0) {
    // Even N: ((T - R) % N + N) % N + 1, all N EW pairs play every round
    return ((tableNumber - roundNumber) % tableCount + tableCount) % tableCount + 1;
  } else {
    // Odd N: rotate through N+1 positions; source > N means bye
    const positions = tableCount + 1;
    const src = ((tableNumber - 1 - roundNumber) % positions + positions) % positions + 1;
    return src; // if src > tableCount → bye
  }
}

interface TableRound {
  tableNumber: number;
  nsPlayer1Id: string | null;
  nsPlayer2Id: string | null;
  ewPlayer1Id: string | null;
  ewPlayer2Id: string | null;
  ewSourceTable: number;
  isByeEw: boolean;
}

/**
 * Generate the full round schedule (in-memory), returning raw player ID assignments.
 * For odd N: one table per round has no EW pair (bye); sitting-out EW pair info
 * is captured via the bye flag.
 */
function buildRoundSchedule(
  tableCount: number,
  roundCount: number,
  nsMap: Map<number, [string | null, string | null]>,   // table → [player1Id, player2Id]
  ewMap: Map<number, [string | null, string | null]>,
): Array<Array<TableRound>> {
  const rounds: Array<Array<TableRound>> = [];

  for (let r = 1; r <= roundCount; r++) {
    const tables: TableRound[] = [];

    for (let t = 1; t <= tableCount; t++) {
      const src = ewSource(t, r, tableCount);
      const isByeEw = src > tableCount;
      const ewIds = isByeEw ? [null, null] : (ewMap.get(src) ?? [null, null]);
      const nsIds = nsMap.get(t) ?? [null, null];

      tables.push({
        tableNumber: t,
        nsPlayer1Id: nsIds[0],
        nsPlayer2Id: nsIds[1],
        ewPlayer1Id: ewIds[0],
        ewPlayer2Id: ewIds[1],
        ewSourceTable: isByeEw ? 0 : src,
        isByeEw,
      });
    }

    rounds.push(tables);
  }

  return rounds;
}

/**
 * Individual (solo) tournament schedule generator.
 *
 * Players are divided into 4 direction groups of T each:
 *   Group N (indices 0..T-1):   North players  – stay at home table
 *   Group S (indices T..2T-1):  South players  – rotate +1 table per round
 *   Group E (indices 2T..3T-1): East  players  – rotate +2 tables per round
 *   Group W (indices 3T..4T-1): West  players  – rotate -1 table per round
 *
 * This guarantees every player gets a different North/South partner each round
 * and different East/West opponents.  For T ≥ 3 the coverage is very good.
 */
function buildIndividualRoundSchedule(
  playerIds: string[],  // exactly 4*tableCount IDs, pre-shuffled
  tableCount: number,
  roundCount: number,
): Array<Array<TableRound>> {
  const T = tableCount;
  const groupN = playerIds.slice(0, T);
  const groupS = playerIds.slice(T, 2 * T);
  const groupE = playerIds.slice(2 * T, 3 * T);
  const groupW = playerIds.slice(3 * T, 4 * T);

  const rounds: Array<Array<TableRound>> = [];

  for (let r = 0; r < roundCount; r++) {
    const tables: TableRound[] = [];

    for (let t = 0; t < T; t++) {
      tables.push({
        tableNumber: t + 1,
        nsPlayer1Id: groupN[t],                              // North – stays
        nsPlayer2Id: groupS[(t + r) % T],                   // South – shifts +1/round
        ewPlayer1Id: groupE[(t + r * 2) % T],               // East  – shifts +2/round
        ewPlayer2Id: groupW[((t - r) % T + T) % T],         // West  – shifts -1/round
        ewSourceTable: 0,
        isByeEw: false,
      });
    }

    rounds.push(tables);
  }

  return rounds;
}

router.get("/join/:code", requireAuth, async (req, res) => {
  const code = String(req.params.code);

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.joinCode, code.toUpperCase()));

  if (!tournament) {
    res.status(404).json({ error: "Nie znaleziono turnieju o tym kodzie" });
    return;
  }

  const tournamentPlayers = await db
    .select({
      id: tournamentPlayersTable.id,
      tournamentId: tournamentPlayersTable.tournamentId,
      playerId: tournamentPlayersTable.playerId,
      tableNumber: tournamentPlayersTable.tableNumber,
      side: tournamentPlayersTable.side,
      player: {
        id: playersTable.id,
        fullName: playersTable.fullName,
        nickname: playersTable.nickname,
        email: playersTable.email,
        phone: playersTable.phone,
        userId: playersTable.userId,
        createdAt: playersTable.createdAt,
      },
    })
    .from(tournamentPlayersTable)
    .leftJoin(playersTable, eq(tournamentPlayersTable.playerId, playersTable.id))
    .where(eq(tournamentPlayersTable.tournamentId, tournament.id));

  const userId = req.user!.id;
  const userEmail = req.user!.email;

  const myEntry = tournamentPlayers.find(
    (tp) => tp.player?.userId === userId || (userEmail && tp.player?.email === userEmail),
  );

  const { organizerId, ...publicTournament } = tournament;
  res.json({
    ...publicTournament,
    players: tournamentPlayers,
    myPlayerId: myEntry?.playerId ?? null,
    myTableNumber: myEntry?.tableNumber ?? null,
    mySide: myEntry?.side ?? null,
  });
});

router.post("/join/:code/self", requireAuth, async (req, res) => {
  const code = String(req.params.code);
  const userId = req.user!.id;
  const userEmail = req.user!.email;
  const userFullName = req.user!.fullName;

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.joinCode, code.toUpperCase()));

  if (!tournament) {
    res.status(404).json({ error: "Nie znaleziono turnieju o tym kodzie" });
    return;
  }

  const existingPlayers = await db
    .select()
    .from(tournamentPlayersTable)
    .innerJoin(playersTable, eq(tournamentPlayersTable.playerId, playersTable.id))
    .where(
      and(
        eq(tournamentPlayersTable.tournamentId, tournament.id),
        or(eq(playersTable.userId, userId), userEmail ? eq(playersTable.email, userEmail) : eq(playersTable.userId, userId)),
      ),
    );

  if (existingPlayers.length > 0) {
    res.json({ success: true, alreadyJoined: true });
    return;
  }

  let [myPlayer] = await db
    .select()
    .from(playersTable)
    .where(or(eq(playersTable.userId, userId), userEmail ? eq(playersTable.email, userEmail) : eq(playersTable.userId, userId)))
    .limit(1);

  if (!myPlayer) {
    const [created] = await db
      .insert(playersTable)
      .values({
        fullName: userFullName,
        email: userEmail ?? undefined,
        userId,
        createdBy: userId,
      })
      .returning();
    myPlayer = created;
  } else if (!myPlayer.userId) {
    await db.update(playersTable).set({ userId }).where(eq(playersTable.id, myPlayer.id));
  }

  await db.insert(tournamentPlayersTable).values({
    tournamentId: tournament.id,
    playerId: myPlayer.id,
    tableNumber: null,
    side: null,
  });

  res.json({ success: true, alreadyJoined: false, playerId: myPlayer.id });
});

router.get("/tournaments", requireAuth, async (req, res) => {
  const tournaments = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.organizerId, req.user!.id))
    .orderBy(tournamentsTable.createdAt);
  res.json(tournaments);
});

router.post("/tournaments", requireAuth, async (req, res) => {
  const parsed = createTournamentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join(", ") });
    return;
  }

  const configurationError=parsed.data.format==="pairs"
    ? validatePairConfiguration(parsed.data.tableCount,parsed.data.roundCount)
    : parsed.data.format==="individual" ? validateConfiguration(parsed.data.tableCount,parsed.data.roundCount)
      : "Wybierz turniej par lub indywidualny";
  if(configurationError) {
    res.status(400).json({error:configurationError});
    return;
  }
  const joinCode = generateJoinCode();
  const movementType=parsed.data.format==="pairs" ? "mitchell" : "individual_whist";
  const [tournament] = await db
    .insert(tournamentsTable)
    .values({ ...parsed.data, movementType, vulnerabilityMode:"random", joinCode, organizerId: req.user!.id })
    .returning();

  res.status(201).json(tournament);
});

router.get("/tournaments/:id", requireAuth, async (req, res) => {
  const id = String(req.params.id);

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, id));

  if (!tournament) {
    res.status(404).json({ error: "Turniej nie znaleziony" });
    return;
  }

  const tournamentPlayers = await db
    .select({
      id: tournamentPlayersTable.id,
      tournamentId: tournamentPlayersTable.tournamentId,
      playerId: tournamentPlayersTable.playerId,
      tableNumber: tournamentPlayersTable.tableNumber,
      side: tournamentPlayersTable.side,
      player: {
        id: playersTable.id,
        fullName: playersTable.fullName,
        nickname: playersTable.nickname,
        email: playersTable.email,
        phone: playersTable.phone,
        createdAt: playersTable.createdAt,
      },
    })
    .from(tournamentPlayersTable)
    .leftJoin(playersTable, eq(tournamentPlayersTable.playerId, playersTable.id))
    .where(eq(tournamentPlayersTable.tournamentId, id));

  res.json({ ...tournament, players: tournamentPlayers });
});

router.delete("/tournaments/:id", requireAuth, async (req, res) => {
  const id = String(req.params.id);
  // Clean up rounds data first
  const rounds = await db.select().from(tournamentRoundsTable).where(eq(tournamentRoundsTable.tournamentId, id));
  if (rounds.length > 0) {
    const roundIds = rounds.map((r) => r.id);
    await db.delete(roundTableAssignmentsTable).where(inArray(roundTableAssignmentsTable.roundId, roundIds));
    await db.delete(tournamentRoundsTable).where(eq(tournamentRoundsTable.tournamentId, id));
  }
  await db.delete(tournamentPlayersTable).where(eq(tournamentPlayersTable.tournamentId, id));
  await db.delete(tournamentsTable).where(eq(tournamentsTable.id, id));
  res.json({ success: true });
});

// PATCH /tournaments/:id/status — start or finish tournament
router.patch("/tournaments/:id/status", requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const { action } = req.body as { action: "start" | "finish" };

  if (action !== "start" && action !== "finish") {
    res.status(400).json({ error: "Nieprawidłowa akcja. Użyj 'start' lub 'finish'." });
    return;
  }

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

  if (action === "start") {
    if (tournament.status !== "draft") {
      res.status(409).json({ error: "Turniej jest już aktywny lub zakończony" });
      return;
    }

    const players = await db
      .select()
      .from(tournamentPlayersTable)
      .where(eq(tournamentPlayersTable.tournamentId, id));

    // ── INDIVIDUAL FORMAT ─────────────────────────────────────────────────────
    if (tournament.format === "individual") {
      const T = tournament.tableCount;
      const required = T * 4;

      if (players.length !== required) {
        res.status(400).json({
          error: `Turniej indywidualny wymaga dokładnie ${required} graczy (${T} stołów × 4). Aktualnie: ${players.length}.`,
        });
        return;
      }

      // Fisher-Yates shuffle for random initial seat assignment
      const shuffled = [...players].map((p) => p.playerId);
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }

      // Persist initial seat assignments (N=NS/1, S=NS/2, E=EW/1, W=EW/2)
      // Groups: 0..T-1 = N, T..2T-1 = S, 2T..3T-1 = E, 3T..4T-1 = W
      for (let i = 0; i < shuffled.length; i++) {
        const tableNum = (i % T) + 1;
        const group = Math.floor(i / T); // 0=N,1=S,2=E,3=W
        const side = group < 2 ? "NS" : "EW";
        await db
          .update(tournamentPlayersTable)
          .set({ tableNumber: tableNum, side })
          .where(
            and(
              eq(tournamentPlayersTable.tournamentId, id),
              eq(tournamentPlayersTable.playerId, shuffled[i]),
            ),
          );
      }

      const indSchedule = buildIndividualRoundSchedule(shuffled, T, tournament.roundCount);

      for (let r = 0; r < indSchedule.length; r++) {
        const [insertedRound] = await db
          .insert(tournamentRoundsTable)
          .values({ tournamentId: id, roundNumber: r + 1 })
          .returning();

        await db.insert(roundTableAssignmentsTable).values(
          indSchedule[r].map((t) => ({
            roundId: insertedRound.id,
            tableNumber: t.tableNumber,
            nsPlayer1Id: t.nsPlayer1Id,
            nsPlayer2Id: t.nsPlayer2Id,
            ewPlayer1Id: t.ewPlayer1Id,
            ewPlayer2Id: t.ewPlayer2Id,
            ewSourceTable: 0,
            isByeEw: false,
          })),
        );
      }

      const [updatedInd] = await db
        .update(tournamentsTable)
        .set({ status: "active", currentRound: 1 })
        .where(eq(tournamentsTable.id, id))
        .returning();

      res.json(updatedInd);
      return;
    }

    // ── PAIRS FORMAT ──────────────────────────────────────────────────────────
    const assignedPlayers = players.filter((p) => p.tableNumber != null);
    if (assignedPlayers.length === 0) {
      res.status(400).json({ error: "Przypisz graczy do stołów przed rozpoczęciem turnieju" });
      return;
    }

    // Check each table has at least one NS and one EW player
    const tableSet = new Set(assignedPlayers.map((p) => p.tableNumber));
    for (const tableNum of tableSet) {
      const ns = assignedPlayers.filter((p) => p.tableNumber === tableNum && p.side === "NS");
      const ew = assignedPlayers.filter((p) => p.tableNumber === tableNum && p.side === "EW");
      if (ns.length === 0 || ew.length === 0) {
        res.status(400).json({
          error: `Stół ${tableNum} nie ma graczy po obu stronach (NS i EW). Uzupełnij składy przed startem.`,
        });
        return;
      }
    }

    // Build NS/EW player ID maps per table
    const nsMap = new Map<number, [string | null, string | null]>();
    const ewMap = new Map<number, [string | null, string | null]>();

    for (let t = 1; t <= tournament.tableCount; t++) {
      nsMap.set(t, [null, null]);
      ewMap.set(t, [null, null]);
    }

    for (const p of assignedPlayers) {
      if (p.tableNumber == null) continue;
      if (p.side === "NS") {
        const cur = nsMap.get(p.tableNumber) ?? [null, null];
        if (cur[0] === null) nsMap.set(p.tableNumber, [p.playerId, cur[1]]);
        else nsMap.set(p.tableNumber, [cur[0], p.playerId]);
      } else if (p.side === "EW") {
        const cur = ewMap.get(p.tableNumber) ?? [null, null];
        if (cur[0] === null) ewMap.set(p.tableNumber, [p.playerId, cur[1]]);
        else ewMap.set(p.tableNumber, [cur[0], p.playerId]);
      }
    }

    // Generate and persist the round schedule (Mitchell or Howell)
    const schedule =
      tournament.movementType === "howell"
        ? buildHowellSchedule(tournament.tableCount, tournament.roundCount, nsMap, ewMap)
        : buildRoundSchedule(tournament.tableCount, tournament.roundCount, nsMap, ewMap);

    for (let r = 0; r < schedule.length; r++) {
      const [insertedRound] = await db
        .insert(tournamentRoundsTable)
        .values({ tournamentId: id, roundNumber: r + 1 })
        .returning();

      const tableRows = schedule[r].map((t) => ({
        roundId: insertedRound.id,
        tableNumber: t.tableNumber,
        nsPlayer1Id: t.nsPlayer1Id,
        nsPlayer2Id: t.nsPlayer2Id,
        ewPlayer1Id: t.ewPlayer1Id,
        ewPlayer2Id: t.ewPlayer2Id,
        ewSourceTable: t.ewSourceTable,
        isByeEw: t.isByeEw,
      }));

      await db.insert(roundTableAssignmentsTable).values(tableRows);
    }

    const [updated] = await db
      .update(tournamentsTable)
      .set({ status: "active", currentRound: 1 })
      .where(eq(tournamentsTable.id, id))
      .returning();

    res.json(updated);
    return;
  }

  // action === "finish"
  if (tournament.status === "draft") {
    res.status(409).json({ error: "Turniej nie został jeszcze rozpoczęty" });
    return;
  }

  const [updated] = await db
    .update(tournamentsTable)
    .set({ status: "finished" })
    .where(eq(tournamentsTable.id, id))
    .returning();

  res.json(updated);
});

// PATCH /tournaments/:id/round — advance or set current round
router.patch("/tournaments/:id/round", requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const schema = z.object({ currentRound: z.number().int().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Nieprawidłowy numer rundy" });
    return;
  }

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

  if (tournament.status !== "active") {
    res.status(409).json({ error: "Turniej nie jest aktywny" });
    return;
  }

  if (parsed.data.currentRound > tournament.roundCount) {
    res.status(400).json({ error: `Turniej ma tylko ${tournament.roundCount} rund` });
    return;
  }

  const [updated] = await db
    .update(tournamentsTable)
    .set({ currentRound: parsed.data.currentRound })
    .where(eq(tournamentsTable.id, id))
    .returning();

  res.json(updated);
});

// GET /tournaments/:id/rounds — read persisted round schedule from DB
router.get("/tournaments/:id/rounds", requireAuth, async (req, res) => {
  const id = String(req.params.id);

  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, id));

  if (!tournament) {
    res.status(404).json({ error: "Turniej nie znaleziony" });
    return;
  }

  if (tournament.status === "draft") {
    res.status(409).json({ error: "Plan rund dostępny dopiero po rozpoczęciu turnieju" });
    return;
  }

  // Load persisted rounds
  const dbRounds = await db
    .select()
    .from(tournamentRoundsTable)
    .where(eq(tournamentRoundsTable.tournamentId, id))
    .orderBy(tournamentRoundsTable.roundNumber);

  if (dbRounds.length === 0) {
    res.status(404).json({ error: "Nie znaleziono planu rund dla tego turnieju" });
    return;
  }

  const roundIds = dbRounds.map((r) => r.id);
  const dbAssignments = await db
    .select()
    .from(roundTableAssignmentsTable)
    .where(inArray(roundTableAssignmentsTable.roundId, roundIds));

  // Collect all unique player IDs to resolve names in one query
  const playerIdSet = new Set<string>();
  for (const a of dbAssignments) {
    if (a.nsPlayer1Id) playerIdSet.add(a.nsPlayer1Id);
    if (a.nsPlayer2Id) playerIdSet.add(a.nsPlayer2Id);
    if (a.ewPlayer1Id) playerIdSet.add(a.ewPlayer1Id);
    if (a.ewPlayer2Id) playerIdSet.add(a.ewPlayer2Id);
  }

  const playerMap = new Map<string, PlayerInfo>();
  if (playerIdSet.size > 0) {
    const playersRows = await db
      .select({ id: playersTable.id, fullName: playersTable.fullName, nickname: playersTable.nickname })
      .from(playersTable)
      .where(inArray(playersTable.id, Array.from(playerIdSet)));
    for (const p of playersRows) {
      playerMap.set(p.id, p);
    }
  }

  const tableNames = tournament.tableNames as Record<string, string>;

  // Group assignments by round
  const assignmentsByRound = new Map<string, typeof dbAssignments>();
  for (const a of dbAssignments) {
    const list = assignmentsByRound.get(a.roundId) ?? [];
    list.push(a);
    assignmentsByRound.set(a.roundId, list);
  }

  const rounds = dbRounds.map((dbRound) => {
    const assignments = (assignmentsByRound.get(dbRound.id) ?? []).sort((a, b) => a.tableNumber - b.tableNumber);

    const tables = assignments.map((a) => {
      const nsPair: PlayerInfo[] = [];
      if (a.nsPlayer1Id && playerMap.has(a.nsPlayer1Id)) nsPair.push(playerMap.get(a.nsPlayer1Id)!);
      if (a.nsPlayer2Id && playerMap.has(a.nsPlayer2Id)) nsPair.push(playerMap.get(a.nsPlayer2Id)!);

      const ewPair: PlayerInfo[] = [];
      if (!a.isByeEw) {
        if (a.ewPlayer1Id && playerMap.has(a.ewPlayer1Id)) ewPair.push(playerMap.get(a.ewPlayer1Id)!);
        if (a.ewPlayer2Id && playerMap.has(a.ewPlayer2Id)) ewPair.push(playerMap.get(a.ewPlayer2Id)!);
      }

      const deals = [];
      for (let d = 1; d <= tournament.dealsPerRound; d++) {
        const absoluteBoard = (dbRound.roundNumber - 1) * tournament.dealsPerRound + d;
        const dealerIdx = (absoluteBoard - 1) % 4;
        const vulnerability = vulnerabilityForBoard(absoluteBoard, tournament.vulnerabilityMode);
        deals.push({
          dealNumber: d,
          absoluteBoardNumber: absoluteBoard,
          dealer: DEALERS[dealerIdx],
          vulnerability,
          vulnerabilityLabel: vulnerabilityLabel(vulnerability),
        });
      }

      return {
        tableNumber: a.tableNumber,
        tableName: tableNames[String(a.tableNumber)] || `Stół ${a.tableNumber}`,
        nsPair,
        ewPair,
        ewSourceTable: a.ewSourceTable ?? 0,
        isBye: a.isByeEw,
        deals,
      };
    });

    return { roundNumber: dbRound.roundNumber, tables };
  });

  res.json({
    tournamentId: id,
    format: tournament.format,
    currentRound: tournament.currentRound,
    vulnerabilityMode: tournament.vulnerabilityMode,
    rounds,
  });
});

router.put("/tournaments/:id/table-names", requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const parsed = z.record(z.string(), z.string()).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Nieprawidłowy format nazw stołów" });
    return;
  }

  const [tournament] = await db
    .update(tournamentsTable)
    .set({ tableNames: parsed.data })
    .where(eq(tournamentsTable.id, id))
    .returning();

  if (!tournament) {
    res.status(404).json({ error: "Turniej nie znaleziony" });
    return;
  }

  res.json({ tableNames: tournament.tableNames });
});

router.post("/tournaments/:id/players", requireAuth, async (req, res) => {
  const id = req.params["id"] as string;
  const { playerId, tableNumber, side } = req.body;

  if (!playerId) {
    res.status(400).json({ error: "Brak identyfikatora gracza" });
    return;
  }

  if (tableNumber != null) {
    const atTable = await getTableOccupancy(id, tableNumber);

    if (atTable.length >= 4) {
      res.status(409).json({ error: "Ten stół jest już pełny (max 4 graczy: 2 NS + 2 EW)" });
      return;
    }

    if (side) {
      const atSide = atTable.filter((p) => p.side === side);
      if (atSide.length >= 2) {
        res.status(409).json({ error: `Strona ${side} przy tym stole jest już zajęta (max 2 graczy)` });
        return;
      }
    }
  }

  const [tp] = await db
    .insert(tournamentPlayersTable)
    .values({ tournamentId: id, playerId, tableNumber: tableNumber ?? null, side: side ?? null })
    .returning();

  res.status(201).json(tp);
});

router.put("/tournaments/:id/players/:playerId", requireAuth, async (req, res) => {
  const id = req.params["id"] as string;
  const playerId = req.params["playerId"] as string;
  const { tableNumber, side } = req.body;

  if (tableNumber != null) {
    const atTable = await getTableOccupancy(id, tableNumber, playerId);

    if (atTable.length >= 4) {
      res.status(409).json({ error: "Ten stół jest już pełny (max 4 graczy: 2 NS + 2 EW)" });
      return;
    }

    if (side) {
      const atSide = atTable.filter((p) => p.side === side);
      if (atSide.length >= 2) {
        res.status(409).json({ error: `Strona ${side} przy tym stole jest już zajęta (max 2 graczy)` });
        return;
      }
    }
  }

  const [tp] = await db
    .update(tournamentPlayersTable)
    .set({ tableNumber: tableNumber ?? null, side: side ?? null })
    .where(
      and(
        eq(tournamentPlayersTable.tournamentId, id),
        eq(tournamentPlayersTable.playerId, playerId),
      ),
    )
    .returning();

  if (!tp) {
    res.status(404).json({ error: "Nie znaleziono" });
    return;
  }

  res.json(tp);
});

router.delete("/tournaments/:id/players/:playerId", requireAuth, async (req, res) => {
  const { id, playerId } = req.params as Record<string,string>;
  await db
    .delete(tournamentPlayersTable)
    .where(
      and(
        eq(tournamentPlayersTable.tournamentId, id),
        eq(tournamentPlayersTable.playerId, playerId),
      ),
    );
  res.json({ success: true });
});

export default router;
