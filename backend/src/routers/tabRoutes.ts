import { Router } from "express";
import type { Knex } from "knex";
import { UnitOfWork } from "../config/db";
import { TabController } from "../controllers/tabController";
import { TabService } from "../services/tabService";
import { requireRole } from "../middleware/auth";


export function createTabRoute(db: Knex): Router {
    const router = Router();

    const controller = new TabController(new TabService(new UnitOfWork(db)));

    router.get("/all", requireRole("editor"), controller.getAllTabs);

    router.post("/owner", requireRole("editor"), controller.getOwnerTabs);

    router.post("/", requireRole("editor"), controller.createTab);

    router.patch("/rename/:id", requireRole("editor"), controller.renameTab);

    router.patch("/active/:id", requireRole("editor"), controller.setActiveTab);

    router.post("/attach", requireRole("editor"), controller.attachTab);

    router.delete("/dettach", requireRole("editor"), controller.dettachTab);

    return router;
}
