import { Router } from "express";
import type { Knex } from "knex";
import { StructureCreationController } from "../controllers/structureCreationController";
import { StructureEditController } from "../controllers/structureEditController";
import { StructureEditService } from "../services/structureEditService";
import { StructureUnitsService } from "../services/structureUnitsService";
import { requireRole } from "../middleware/auth";
import { UnitOfWork } from "../config/db";

export function createStructureCreationRoutes(db: Knex): Router {
  const router = Router();
  const uow = new UnitOfWork(db);
  const structureCreation = new StructureCreationController(uow);
  const structureEdit= new StructureEditController(new StructureEditService(uow), new StructureUnitsService(uow));

  router.post("/create", requireRole("editor"), structureCreation.create);
  router.get("/:id/", requireRole("editor"), structureEdit.getDetails);
  router.patch("/:id/edit", requireRole("editor"), structureEdit.edit);
  router.get("/:id/units", requireRole("editor"), structureEdit.getUnits);
  return router;
}