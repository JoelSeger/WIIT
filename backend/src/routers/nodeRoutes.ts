import { Router } from "express";
import type { Knex } from "knex";
import { NodeController } from "../controllers/nodeController";
import { NodeTreeService } from "../services/nodeTreeService";
import { hasRole } from "../middleware/auth";
import { UnitOfWork } from "../config/db";

export function createNodeRouter(db: Knex): Router {
  const router = Router();
  const controller = new NodeController(new NodeTreeService(new UnitOfWork(db)));

  const editorTree = controller.getTree(false);
  const publicTree = controller.getTree(true);

  // One URL for everyone: an editor gets the whole tree, everyone else only what is published
  router.get("/structures/:id/tree", (req, res) =>
      (hasRole(req, "editor") ? editorTree : publicTree)(req, res));

  // Old public URL, kept until the frontend has switched. Can then be removed.
  router.get("/public/structures/:id/tree", publicTree);

  return router;
}