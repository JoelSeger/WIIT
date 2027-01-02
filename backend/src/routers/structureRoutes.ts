import { Router } from "express";
import type { Knex } from "knex";
import { requireRole } from "../middleware/auth";
import { StructureController } from "../controllers/structureController";
import { StructureEditService } from "../services/structureEditService";
import { NavigatorService } from "../services/navigatorService";
import { UnitOfWork } from "../config/db";
import { StructureCreationController } from "../controllers/structureCreationController";
import {StructureEditController} from "../controllers/structureEditController";
import {StructureUnitsService} from "../services/structureUnitsService";
import { StructureCreationService } from "../services/structureCreatorService";
import { StructureDeleteService } from "../services/structureDeleteService";
import {StructureDeleteController} from "../controllers/structureDeleteController";

/**
 * GET /api/structures  - all structures (id, code, name, type …)
 * GET /api/structures?type=forvaring - only one structure type
 *
 * GET /api/structures/navigator - the menu: structures grouped by arkivbildare, and the Förvaringar
 *
 * Editor sees everything, everyone else only published structures (same rule as search).
 * Used by the frontend to choose a structure for the tree view and the export.
 */
export function createStructureRouter(db: Knex): Router {
  const router = Router();
  const uow = new UnitOfWork(db);
  const controller = new StructureController(new StructureEditService(uow), new NavigatorService(uow));
  const structureEdit= new StructureEditController(new StructureEditService(uow), new StructureUnitsService(uow));
  const creationController = new StructureCreationController(new StructureCreationService(new UnitOfWork(db)));
  const deletion = new StructureDeleteController(new StructureDeleteService(uow));

  // Rework this to fit the current pattern
  router.get("/summaries", controller.findSummaries);
  // Before /:id/, otherwise "navigator" is read as an id. Open to everyone: the menu works logged out.
  router.get("/navigator", controller.getNavigator);
  router.patch("/:id/publish", requireRole("editor"), controller.setPublished);
  router.post("/create", requireRole("editor"), creationController.create);
  router.get("/:id/", requireRole("editor"), structureEdit.getDetails);
  router.patch("/:id/edit", requireRole("editor"), structureEdit.edit);
  router.get("/:id/units", requireRole("editor"), structureEdit.getUnits);
  router.delete("/:id/delete", requireRole("editor"), deletion.deleteStructure);
  return router;
}
