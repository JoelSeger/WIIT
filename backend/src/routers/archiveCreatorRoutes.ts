import { Router } from "express";
import type { Knex } from "knex";
import { ArchiveCreatorController } from "../controllers/archiveCreatorController";
import { ArchiveCreatorService } from "../services/archiveCreatorService";
import { ArchiveCreatorQueryService } from "../services/archiveCreatorQueryService";
import { ArchiveCreatorFieldService } from "../services/archiveCreatorFieldService";
import { requireRole } from "../middleware/auth";
import { UnitOfWork } from "../config/db";

/**
 * GET   /api/archive-creators            list for menus
 * POST  /api/archive-creators/create     create (name, parentId, years, organisationskod)
 * GET   /api/archive-creators/:id/form   the columns and every tab with its fields and values
 * PATCH /api/archive-creators/:id        save the columns and the values of the tabs
 *
 * There is no DELETE: an arkivbildare is never removed, it is unpublished (isPublished: false).
 */
export function createArchiveCreatorRoutes(db: Knex): Router {
    const router = Router();

    // The composition root: who is given what.
    const uow = new UnitOfWork(db);
    const fields = new ArchiveCreatorFieldService();
    const queries = new ArchiveCreatorQueryService(uow, fields);
    const commands = new ArchiveCreatorService(uow, fields, queries);
    const controller = new ArchiveCreatorController(commands, queries);

    router.get("/list", requireRole("editor"), controller.list);
    router.post("/create", requireRole("editor"), controller.create);
    router.get("/:id/form", requireRole("editor"), controller.getDetails);
    router.patch("/:id/edit", requireRole("editor"), controller.edit);

    return router;
}
