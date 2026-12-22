import { Router } from "express";
import type { Knex } from "knex";
import { UnitOfWork } from "../config/db";
import { TabController } from "../controllers/tabController";
import { TabService } from "../services/tabService";
import { requireRole } from "../middleware/auth";


export function createTabRoute(db: Knex): Router {
    const router = Router();

    const controller = new TabController(new TabService(new UnitOfWork(db)));

    router.get("tab/all", requireRole("editor"), controller.getAllTabs);

    router.get("tab", requireRole("editor"), controller.getOwnerTabs);

    router.post("tab", requireRole("editor"), controller.createTab);

    router.patch("tab/rename/:id", requireRole("editor"), controller.renameTab);

    router.patch("tab/active/:id", requireRole("editor"), controller.setActiveTab);

    router.post("tab/attach", requireRole("editor"), controller.attachTab);

    router.delete("tab/dettach", requireRole("editor"), controller.dettachTab);

    return router;
}
