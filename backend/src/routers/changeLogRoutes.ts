import { Router } from "express";
import type { Knex } from "knex";
import { ChangeLogController } from "../controllers/changeLogController";
import { ChangeLogService } from "../services/changeLogService";
import { UnitOfWork } from "../config/db";
import { requireRole } from "../middleware/auth";

export function createChangeLogRoutes(db: Knex): Router {
    const router = Router();

    const controller = new ChangeLogController(new ChangeLogService(new UnitOfWork(db)));

    router.get("/", requireRole("editor"), controller.viewChangeLog);

    return router;
}
