import { Router } from "express";
import type { Knex } from "knex";
import { TreeController } from "../controllers/treeController";
import { TreeService } from "../services/treeService";
import { hasRole } from "../middleware/auth";
import { UnitOfWork } from "../config/db";

export function createTreeRouter(db: Knex): Router {
  const router = Router();
  const controller = new TreeController(new TreeService(new UnitOfWork(db)));

  const editorTree = controller.getTree(false);
  const publicTree = controller.getTree(true);

  // One URL for everyone: an editor gets the whole tree, everyone else only what is published
  router.get("/structures/:id", (req, res) =>
      (hasRole(req, "editor") ? editorTree : publicTree)(req, res));

  return router;
}
