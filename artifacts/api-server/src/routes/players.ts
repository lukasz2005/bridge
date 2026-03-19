import { Router, type IRouter } from "express";
import { db, playersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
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
  const { id } = req.params;
  const parsed = upsertPlayerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join(", ") });
    return;
  }

  const [player] = await db
    .update(playersTable)
    .set(parsed.data)
    .where(eq(playersTable.id, id))
    .returning();

  if (!player) {
    res.status(404).json({ error: "Gracz nie znaleziony" });
    return;
  }

  res.json(player);
});

router.delete("/players/:id", requireAuth, async (req, res) => {
  const { id } = req.params;
  await db.delete(playersTable).where(eq(playersTable.id, id));
  res.json({ success: true });
});

export default router;
