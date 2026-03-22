import { Router, type IRouter } from "express";
import { db, tournamentsTable, tournamentPlayersTable, playersTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { createTournamentSchema } from "@workspace/db";
import { z } from "zod/v4";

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

function getDealInfo(absoluteBoardNumber: number, vulnerabilityMode: string) {
  const idx = (absoluteBoardNumber - 1) % 16;
  const dealerIdx = (absoluteBoardNumber - 1) % 4;
  const vulnerability = vulnerabilityMode === "all_none" ? "none" : VULNERABILITY_STANDARD[idx];
  return {
    absoluteBoardNumber,
    dealer: DEALERS[dealerIdx],
    vulnerability,
  };
}

function vulnerabilityLabel(v: string): string {
  if (v === "none") return "Obie po";
  if (v === "ns") return "NS przed";
  if (v === "ew") return "EW przed";
  if (v === "both") return "Obie przed";
  return v;
}

function generateRounds(
  tableCount: number,
  roundCount: number,
  dealsPerRound: number,
  vulnerabilityMode: string,
  tablePlayerMap: Map<number, { ns: Array<{ fullName: string; nickname?: string | null }>; ew: Array<{ fullName: string; nickname?: string | null }> }>,
  tableNames: Record<string, string>,
) {
  const N = tableCount;
  const rounds = [];

  for (let r = 1; r <= roundCount; r++) {
    const tables = [];

    for (let t = 1; t <= N; t++) {
      const nsData = tablePlayerMap.get(t) ?? { ns: [], ew: [] };
      // EW rotation: in round r, table t gets EW from source table
      const ewSourceTable = ((t - r) % N + N) % N + 1;
      const ewData = tablePlayerMap.get(ewSourceTable) ?? { ns: [], ew: [] };

      const deals = [];
      for (let d = 1; d <= dealsPerRound; d++) {
        const absoluteBoard = (r - 1) * dealsPerRound + d;
        const info = getDealInfo(absoluteBoard, vulnerabilityMode);
        deals.push({
          dealNumber: d,
          absoluteBoardNumber: info.absoluteBoardNumber,
          dealer: info.dealer,
          vulnerability: info.vulnerability,
          vulnerabilityLabel: vulnerabilityLabel(info.vulnerability),
        });
      }

      tables.push({
        tableNumber: t,
        tableName: tableNames[String(t)] || `Stół ${t}`,
        nsPair: nsData.ns,
        ewPair: ewData.ew,
        ewSourceTable,
        isBye: nsData.ns.length === 0 || ewData.ew.length === 0,
        deals,
      });
    }

    rounds.push({ roundNumber: r, tables });
  }

  return rounds;
}

router.get("/join/:code", requireAuth, async (req, res) => {
  const { code } = req.params;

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
        createdAt: playersTable.createdAt,
      },
    })
    .from(tournamentPlayersTable)
    .leftJoin(playersTable, eq(tournamentPlayersTable.playerId, playersTable.id))
    .where(eq(tournamentPlayersTable.tournamentId, tournament.id));

  const { organizerId, ...publicTournament } = tournament;
  res.json({ ...publicTournament, players: tournamentPlayers });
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

  const joinCode = generateJoinCode();
  const [tournament] = await db
    .insert(tournamentsTable)
    .values({ ...parsed.data, joinCode, organizerId: req.user!.id })
    .returning();

  res.status(201).json(tournament);
});

router.get("/tournaments/:id", requireAuth, async (req, res) => {
  const { id } = req.params;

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
  const { id } = req.params;
  await db.delete(tournamentPlayersTable).where(eq(tournamentPlayersTable.tournamentId, id));
  await db.delete(tournamentsTable).where(eq(tournamentsTable.id, id));
  res.json({ success: true });
});

// PATCH /tournaments/:id/status — start or finish tournament
router.patch("/tournaments/:id/status", requireAuth, async (req, res) => {
  const { id } = req.params;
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
  const { id } = req.params;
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

// GET /tournaments/:id/rounds — compute round schedule
router.get("/tournaments/:id/rounds", requireAuth, async (req, res) => {
  const { id } = req.params;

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
      playerId: tournamentPlayersTable.playerId,
      tableNumber: tournamentPlayersTable.tableNumber,
      side: tournamentPlayersTable.side,
      fullName: playersTable.fullName,
      nickname: playersTable.nickname,
    })
    .from(tournamentPlayersTable)
    .leftJoin(playersTable, eq(tournamentPlayersTable.playerId, playersTable.id))
    .where(eq(tournamentPlayersTable.tournamentId, id));

  // Build table → {ns, ew} map from initial assignments
  const tablePlayerMap = new Map<number, { ns: Array<{ fullName: string; nickname?: string | null }>; ew: Array<{ fullName: string; nickname?: string | null }> }>();
  for (let t = 1; t <= tournament.tableCount; t++) {
    tablePlayerMap.set(t, { ns: [], ew: [] });
  }

  for (const tp of tournamentPlayers) {
    if (tp.tableNumber == null) continue;
    const entry = tablePlayerMap.get(tp.tableNumber) ?? { ns: [], ew: [] };
    const player = { fullName: tp.fullName ?? "?", nickname: tp.nickname };
    if (tp.side === "NS") entry.ns.push(player);
    else if (tp.side === "EW") entry.ew.push(player);
    tablePlayerMap.set(tp.tableNumber, entry);
  }

  const rounds = generateRounds(
    tournament.tableCount,
    tournament.roundCount,
    tournament.dealsPerRound,
    tournament.vulnerabilityMode,
    tablePlayerMap,
    tournament.tableNames as Record<string, string>,
  );

  res.json({
    tournamentId: id,
    currentRound: tournament.currentRound,
    vulnerabilityMode: tournament.vulnerabilityMode,
    rounds,
  });
});

router.put("/tournaments/:id/table-names", requireAuth, async (req, res) => {
  const { id } = req.params;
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
  const { id } = req.params;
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
  const { id, playerId } = req.params;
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
  const { id, playerId } = req.params;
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
