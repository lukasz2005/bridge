import { Router, type IRouter } from "express";
import { db, playersTable, tournamentPlayersTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { upsertPlayerSchema } from "@workspace/db";

const router: IRouter = Router();

router.get("/players", requireAuth, async (req, res) => {
  const players = await db
    .select()
    .from(playersTable)
    .where(eq(playersTable.createdBy, req.user!.id))
    .orderBy(playersTable.fullName);
  res.json(players);
});

router.post("/players", requireAuth, async (req, res) => {
  const parsed = upsertPlayerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join(", ") });
    return;
  }

  const [player] = await db
    .insert(playersTable)
    .values({ ...parsed.data, createdBy: req.user!.id })
    .returning();

  res.status(201).json(player);
});

router.put("/players/:id", requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const parsed = upsertPlayerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join(", ") });
    return;
  }

  const [player] = await db
    .update(playersTable)
    .set(parsed.data)
    .where(and(eq(playersTable.id, id), eq(playersTable.createdBy, req.user!.id)))
    .returning();

  if (!player) {
    res.status(404).json({ error: "Gracz nie znaleziony" });
    return;
  }

  res.json(player);
});

router.delete("/players/:id", requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const [participation] = await db.select().from(tournamentPlayersTable).where(eq(tournamentPlayersTable.playerId,id)).limit(1);
  if(participation) {
    res.status(409).json({error:"Nie można usunąć profilu powiązanego z turniejem. Historia wyników wymaga zachowania gracza."});
    return;
  }
  await db.delete(playersTable).where(and(eq(playersTable.id, id), eq(playersTable.createdBy, req.user!.id)));
  res.json({ success: true });
});

export default router;
