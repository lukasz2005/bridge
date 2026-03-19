import type { Request, Response, NextFunction } from "express";
import { getUserById } from "../lib/auth.js";
import type { User } from "@workspace/db";

declare module "express-serve-static-core" {
  interface Request {
    user?: Omit<User, "passwordHash">;
    isAuthenticated(): this is AuthenticatedRequest;
  }

  interface AuthenticatedRequest extends Request {
    user: Omit<User, "passwordHash">;
  }
}

export async function authMiddleware(req: Request, _res: Response, next: NextFunction) {
  const userId = (req.session as any)?.userId;

  if (userId) {
    try {
      const user = await getUserById(userId);
      if (user) {
        const { passwordHash: _, ...safeUser } = user;
        req.user = safeUser;
      }
    } catch {
    }
  }

  req.isAuthenticated = function () {
    return !!this.user;
  };

  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Wymagane zalogowanie" });
    return;
  }
  next();
}
