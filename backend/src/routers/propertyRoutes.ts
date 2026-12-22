import { Router } from "express";
import { PropertyController } from "../controllers/propertyController";
import { PropertyService } from "../services/propertyService";
import { UnitOfWork } from "../config/db";
import type { Knex } from "knex";
import { requireRole } from "../middleware/auth";

export function createPropertyRoutes(db: Knex): Router {
    const router = Router();

    const controller = new PropertyController(new PropertyService(new UnitOfWork(db)));

    router.get("properties", requireRole("editor"), controller.getOwnerProperties);

    router.post("properties", requireRole("editor"), controller.createProperty);

    router.delete("properties/:id", requireRole("editor"), controller.deleteProperty);

    router.patch("properties/rename/:id", requireRole("editor"), controller.editProperty);

    router.patch("properties/active/:id", requireRole("editor"), controller.setActive);

    router.post("properties/attach", requireRole("editor"), controller.attachProperty);

    router.delete("properties/dettach", requireRole("editor"), controller.dettachProperty);

    return router;
}
