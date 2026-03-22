import { Router, type IRouter } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { hashPassword, verifyPassword, getUserByEmail, sanitizeUser } from "../lib/auth.js";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { registerSchema, loginSchema } from "@workspace/db";
import { z } from "zod/v4";

const router: IRouter = Router();

router.post("/auth/register", async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join(", ") });
    return;
  }

  const { fullName, username, email, password, role } = parsed.data;

  const existing = await getUserByEmail(email);
  if (existing) {
    res.status(409).json({ error: "Użytkownik z tym adresem email już istnieje" });
    return;
  }

  const [byUsername] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.username, username));
  if (byUsername) {
    res.status(409).json({ error: "Nazwa użytkownika jest już zajęta" });
    return;
  }

  const passwordHash = await hashPassword(password);

  const [user] = await db
    .insert(usersTable)
    .values({ fullName, username, email, passwordHash, role: role ?? "player" })
    .returning();

  (req.session as any).userId = user.id;

  res.status(201).json({ user: sanitizeUser(user) });
});

router.post("/auth/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Nieprawidłowe dane" });
    return;
  }

  const { email, password } = parsed.data;

  const user = await getUserByEmail(email);
  if (!user) {
    res.status(401).json({ error: "Nieprawidłowy email lub hasło" });
    return;
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: "Nieprawidłowy email lub hasło" });
    return;
  }

  (req.session as any).userId = user.id;

  res.json({ user: sanitizeUser(user) });
});

router.post("/auth/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("connect.sid");
    res.json({ success: true });
  });
});

router.get("/auth/me", requireAuth, (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(sanitizeUser(req.user as any));
});

export default router;
