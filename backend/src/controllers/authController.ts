import type { NextFunction, Request, Response } from "express";
import { BaseController } from "./baseController";
import { AuthService, InactiveUserError } from "../services/authService";
import type { SessionUser } from "../types/session";
import { CryptoProvider, ResponseMode } from "@azure/msal-node";
import { getMsalClient } from "../config/sso";
import logger from "../config/logger";

// openid = log in, profile = name, email = e-mail address
const SSO_SCOPES = ["openid", "profile", "email"];
const crypto = new CryptoProvider();

/** Where the browser is sent after login. ?login=... tells the frontend what went wrong. */
function frontendUrl(query = ""): string {
  return (process.env.FRONTEND_URL ?? "/") + query;
}

const MAX_GROUPS = 50;

/** What the frontend gets about the logged-in user. Never the whole users row. */
function publicUser(u: SessionUser) {
  return { id: u.id, username: u.username, displayName: u.displayName, email: u.email, roles: u.roles };
}

/**
 *   POST /api/auth/dev-login   { username, groups[] }  -> logs in a fake user (dev only)
 *   GET  /api/auth/me                                  -> the logged-in user, or null
 *   POST /api/auth/logout                              -> ends the session
 */
export class AuthController extends BaseController {
  constructor(private readonly authService: AuthService) {
    super();
  }

  /**
   * Fake login for development. Only mounted when NODE_ENV !== 'production'
   * AND DEV_LOGIN=true (see authRoutes.ts). Uses the same AuthService.login as real SSO,
   * so the role logic tested here is the one production will use.
   */
  devLogin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(username)) {
      this.error(res, "username is required (letters, digits, . _ -)", 400);
      return;
    }

    const rawGroups: unknown = req.body?.groups ?? [];
    if (!Array.isArray(rawGroups) || rawGroups.length > MAX_GROUPS
        || !rawGroups.every((g) => typeof g === "string" && g.length <= 255)) {
      this.error(res, `groups must be a list of at most ${MAX_GROUPS} strings`, 400);
      return;
    }

    let user: SessionUser;
    try {
      user = await this.authService.login({
        adObjectId: `dev-${username}`,   // can never collide with a real Entra objectId
        username,
        groups: rawGroups as string[],
      });
    } catch (e) {
      if (e instanceof InactiveUserError) { this.forbidden(res, e.message); return; }
      throw e;   // Express 5 passes it on to the error middleware
    }

    // New session id at login, so a session id planted before login can't be reused (session fixation)
    req.session.regenerate((err) => {
      if (err) { next(err); return; }
      req.session.user = user;
      this.success(res, publicUser(user));
    });
  };

  /**
   * GET /api/auth/login
   * Sends the browser to Microsoft's login page.
   */
  ssoLogin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { verifier, challenge } = await crypto.generatePkceCodes();
      const state = crypto.createNewGuid();

      req.session.sso = { state, verifier };

      const url = await getMsalClient().getAuthCodeUrl({
        scopes: SSO_SCOPES,
        redirectUri: process.env.ENTRA_REDIRECT_URI!,
        state,
        codeChallenge: challenge,
        codeChallengeMethod: "S256",
        responseMode: ResponseMode.QUERY,
      });

      // Save before redirecting, so state and verifier exist when the user comes back
      req.session.save((err) => {
        if (err) { next(err); return; }
        res.redirect(url);
      });
    } catch (e) {
      next(e);
    }
  };

  /**
   * GET /api/auth/callback?code=...&state=...
   * Microsoft sends the user back here after login.
   */
  ssoCallback = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const saved = req.session.sso;
    delete req.session.sso;   // state and verifier may only be used once

    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";

    if (req.query.error) {
      // e.g. the user cancelled on Microsoft's page
      logger.warn({ error: req.query.error }, "SSO login returned an error");
      res.redirect(frontendUrl("/login?login=failed"));
      return;
    }
    if (!saved || !code || state !== saved.state) {
      logger.warn("SSO callback with missing or wrong state");
      res.redirect(frontendUrl("/login?login=failed"));
      return;
    }

    let user: SessionUser;
    try {
      const result = await getMsalClient().acquireTokenByCode({
        code,
        scopes: SSO_SCOPES,
        redirectUri: process.env.ENTRA_REDIRECT_URI!,
        codeVerifier: saved.verifier,
      });

      const claims = result.idTokenClaims as Record<string, unknown> & {
        oid?: string; preferred_username?: string; name?: string; roles?: string[];
      };
      if (!claims.oid || !claims.preferred_username) {
        throw new Error("ID token is missing oid or preferred_username");
      }

      user = await this.authService.login({
        adObjectId: claims.oid,
        username: claims.preferred_username,
        displayName: claims.name ?? null,
        email: typeof claims.email === "string" ? claims.email : claims.preferred_username,
        // App role values from Entra (e.g. "Admin"); ad_group_roles turns them into WIIT roles
        groups: claims.roles ?? [],
      });
      if (user.roles.length === 0) {
        // Logged in but may not edit: Entra sent no App role, or one that is not in ad_group_roles
        logger.warn({ userId: user.id, entraRoles: claims.roles ?? [] }, "SSO login gave no WIIT role");
      }
    } catch (e) {
      if (e instanceof InactiveUserError) { res.redirect(frontendUrl("/login?login=inactive")); return; }
      logger.error({ err: e }, "SSO login failed");
      res.redirect(frontendUrl("/login?login=failed"));
      return;
    }

    req.session.regenerate((err) => {
      if (err) { next(err); return; }
      req.session.user = user;
      req.session.save((saveErr) => {
        if (saveErr) { next(saveErr); return; }
        res.redirect(frontendUrl());
      });
    });
  };

  me = (req: Request, res: Response): void => {
    this.success(res, req.user ? publicUser(req.user) : null);
  };

  logout = (req: Request, res: Response, next: NextFunction): void => {
    req.session.destroy((err) => {
      if (err) { next(err); return; }
      res.clearCookie("connect.sid");   // express-session's default cookie name
      this.success(res, null);
    });
  };
}