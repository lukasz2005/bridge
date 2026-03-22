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
