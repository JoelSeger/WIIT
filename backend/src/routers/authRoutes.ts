import { Router } from "express";
import type { Knex } from "knex";
import { AuthController } from "../controllers/authController";
import { AuthService } from "../services/authService";
import { UnitOfWork } from "../config/db";
import {ssoConfigured} from "../config/sso";

/**
 * Two switches on purpose: a dev login left on in production would let anyone
 * make themselves admin. When it is off, the route does not exist at all (404),
 * which is safer than a route that checks and answers 403.
 */
export function devLoginAllowed(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.DEV_LOGIN === "true";
}

/** Mounted at /api/auth in server.ts. Needs the camelCase `db` (users rows become User objects). */
export function createAuthRouter(db: Knex): Router {
  const router = Router();
  const controller = new AuthController(new AuthService(new UnitOfWork(db)));

  if (devLoginAllowed()) {
    router.post("/dev-login", controller.devLogin);
  }

  router.get("/me", controller.me);
  router.post("/logout", controller.logout);

  // Real login with an MAU account (OIDC). Only mounted when the Entra values are in .env
  if (ssoConfigured()) {
    router.get("/login", controller.ssoLogin);
    router.get("/callback", controller.ssoCallback);
  }
  return router;
}
