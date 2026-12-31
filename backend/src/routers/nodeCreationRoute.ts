import { Router } from "express";
import type { Knex } from "knex";
import { NodeCreationController } from "../controllers/nodeCreationController";
import { NodePropertyController } from "../controllers/nodePropertyController";
import { NodeDeleteController } from "../controllers/nodeDeleteController";
import { hasRole, requireRole } from "../middleware/auth";
import { UnitOfWork } from "../config/db";
import { NodeCreationService } from "../services/nodeCreationService";
import { NodeDeleteService } from "../services/nodeDeleteService";
import { NodePropertyService } from "../services/nodePropertyService";
import { NodeActivityService } from "../services/nodeActivityService";
import { NodeEditService } from "../services/nodeEditService";
import { NodeRelationController } from "../controllers/nodeRelationController";
import { NodeRelationService } from "../services/nodeRelationService";


export function createNodeCreationRouter(db: Knex): Router {
  const router = Router();

  const creation = new NodeCreationController(new NodeCreationService(new UnitOfWork(db)));
  const deletion = new NodeDeleteController(new NodeDeleteService(new UnitOfWork(db)));
  const properties = new NodePropertyController(
      new NodePropertyService(new UnitOfWork(db)),
      new NodeActivityService(new UnitOfWork(db)),
      new NodeEditService(new UnitOfWork(db))
  );

  const relations = new NodeRelationController(new NodeRelationService(new UnitOfWork(db)));
  const editorRelations = relations.list(false);
  const publicRelations = relations.list(true);

  // Creating and editing nodes is restricted to editors.
  router.post("/", requireRole("editor"), creation.createNode);

  // All active node types with their id. For the tab and field settings.
  router.get("/types", requireRole("editor"), creation.listTypes);

  // Which node types may be created in this place of the tree. For the list in "add node".
  router.get("/allowed-types", requireRole("editor"), creation.findAllowedTypes);

  // The empty form of the chosen node type: same shape as /:id/form.
  router.get("/new-form", requireRole("editor"), properties.getNewForm);

  // F3.2: edit the attributes of an existing node (columns + property values, in one transaction)
  router.patch("/:id", requireRole("editor"), properties.editNode);

  // F3.1: delete a node that has no children
  router.delete("/:id", requireRole("editor"), deletion.deleteNode);

  router.get("/:id/form", requireRole("editor"), properties.getForm);
  router.get("/:id/activities", requireRole("editor"), properties.getActivities);
    // Can be created on a process
  router.put("/:id/activities", requireRole("editor"), properties.saveActivities);
  router.patch("/:id/publish", requireRole("editor"), properties.publishUnpublishNode)

  // F2, F2.1: relations such as "förvaras i". Everyone may read: an editor sees every relation,
  // everyone else only those where both nodes are published (same rule as the tree).
  router.get("/:id/relations", (req, res) =>
      (hasRole(req, "editor") ? editorRelations : publicRelations)(req, res));
  router.post("/:id/relations", requireRole("editor"), relations.create);
  router.delete("/:id/relations/:relationId", requireRole("editor"), relations.remove);

  return router;
}
