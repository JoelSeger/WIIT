import { Router } from "express";
import type { Knex } from "knex";
import { requireRole } from "../middleware/auth";
import { StructureController } from "../controllers/structureController";
import { StructureEditService } from "../services/structureEditService";
import { UnitOfWork } from "../config/db";
import { StructureCreationService } from "../services/structureCreatorService";
import { StructureCreationController } from "../controllers/structureCreationController";

/**
 * GET /api/structures  - all structures (id, code, name, type …)
 * GET /api/structures?type=forvaring - only one structure type
 *
 * Editor sees everything, everyone else only published structures (same rule as search).
 * Used by the frontend to choose a structure for the tree view and the export.
 */
export function createStructureRouter(db: Knex): Router {
  const router = Router();
  const controller = new StructureController(new StructureEditService(new UnitOfWork(db)));
  const creationController = new StructureCreationController(new StructureCreationService(new UnitOfWork(db)));

  //FIX IN FRONTEND

  // Rework this to fit the current pattern
  router.get("/summeries", controller.findSummeries);

  router.put("/:id/publish", requireRole("editor"), controller.flipPublished);

  router.post("/create", requireRole("editor"), creationController.create);

  return router;
}
