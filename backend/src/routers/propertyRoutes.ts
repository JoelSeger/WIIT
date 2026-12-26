import { Router } from "express";
import { PropertyController } from "../controllers/propertyController";
import { PropertyService } from "../services/propertyService";
import { UnitOfWork } from "../config/db";
import type { Knex } from "knex";
import { requireRole } from "../middleware/auth";

export function createPropertyRoutes(db: Knex): Router {
    const router = Router();

    const controller = new PropertyController(new PropertyService(new UnitOfWork(db)));

    router.post("/owner", requireRole("editor"), controller.getOwnerProperties);

    router.post("/", requireRole("editor"), controller.createProperty);

    router.delete("/:id", requireRole("editor"), controller.deleteProperty);

    router.patch("/rename/:id", requireRole("editor"), controller.editProperty);

    router.patch("/active/:id", requireRole("editor"), controller.setActive);

    router.post("/attach", requireRole("editor"), controller.attachProperty);

    router.delete("/dettach", requireRole("editor"), controller.dettachProperty);

    return router;
}
