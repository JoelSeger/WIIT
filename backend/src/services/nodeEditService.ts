import type { Repositories } from "../repos/repositories";
import { assertReferenceCodeFree } from "./referenceCodeRules";
import type { Node } from "../models/node/node";
import type { NodeForm } from "../types/node.properties.types";
import type { EditNodeRequest, NodeAttributeChanges } from "../types/nodeEdit.types";
import { UnitOfWork } from "../config/db";
import { NodePropertyService } from "./nodePropertyService";
import { ConflictError, NotFoundError, ValidationError } from "../helper/errors";

/** What is written to change_log: only the things that really changed, old and new. */
type Snapshot = Record<string, unknown>;

/**
 * F3.2 – edit the attributes of an existing node.
 *
 * One edit = one transaction:
 *   1. the columns of the node (title, referenceCode, validFrom …)
 *   2. the values of its property fields
 *   3. updated_at / updated_by (+ optimistic lock on row_version)
 *   4. a change_log row with old and new values
 * If any step fails, nothing is saved.
 *
 * What an edit can NOT change: the node type, the structure, the parent and the sort order
 * (moving a node is a separate function) and is_published (publishing is a separate function).
 */

/** Only what this service calls on NodePropertyService – easy to fake in a test. */
export type NodeEditProperties = Pick<NodePropertyService, "snapshotValues" | "saveValuesInTransaction" | "getForm">;

export class NodeEditService {
  constructor(private readonly uow: UnitOfWork, private readonly properties: NodeEditProperties = new NodePropertyService(uow)) {}

  async editNode(request: EditNodeRequest): Promise<NodeForm> {
    await this.uow.run(async (repos) => {
      const node = await repos.nodes.findById(request.nodeId);
      if (!node) throw new NotFoundError(`Node ${request.nodeId} was not found`);

      // --- 1. the node's own columns -------------------------------------------------------
      const { changes, oldValues, newValues } = this.diffColumns(node, request);
      await this.validateColumns(repos, node, changes);

      // --- 2. the property values ----------------------------------------------------------
      const inputs = request.properties ?? [];
      const keys = [...new Set(inputs.map((i) => i.key))];
      const before = await this.properties.snapshotValues(repos, node, keys);
      await this.properties.saveValuesInTransaction(repos, node, inputs, request.updatedBy, false);
      const after = await this.properties.snapshotValues(repos, node, keys);

      const changedKeys = keys.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      if (changedKeys.length > 0) {
        oldValues.properties = Object.fromEntries(changedKeys.map((k) => [k, before[k]]));
        newValues.properties = Object.fromEntries(changedKeys.map((k) => [k, after[k]]));
      }

      // Nothing really changed: do not touch the node and do not write a log row.
      if (Object.keys(changes).length === 0 && changedKeys.length === 0) return;

      // --- 3. stamp the node, and make sure nobody else changed it meanwhile ----------------
      const updated = await repos.nodes.updateAttributes(node.id, changes, request.updatedBy, request.expectedRowVersion);
      if (!updated) {
        // Throwing rolls back the property values saved above as well.
        throw new ConflictError("The node was changed by someone else. Reload it and try again");
      }

        //Extract nodetype for changelog
        // --- 4. traceability -----------------------------------------------------------------
        await repos.changeLog.record({
            entityType: "node",
            entityId: node.id,
            structureId: node.structureId,
            action: "update",
            oldValue: JSON.stringify(oldValues),
            newValue: JSON.stringify(newValues),
            comment: null,
            changedBy: request.updatedBy,
        });
    });

    return this.properties.getForm(request.nodeId);
  }

  /**
   * F1.4.3: sets the published state of a node and of everything below it.
   * Only the nodes that really change are saved and logged. changedCount is how many that was,
   * the node itself included.
   */
  async publishUnpublishNode(
      nodeId: number, isPublished: boolean, userId: number | null,
  ): Promise<Node & { changedCount: number }> {
    return this.uow.run(async (repos) => {
      const node = await repos.nodes.findById(nodeId);
      if (!node) throw new NotFoundError(`Node ${nodeId} was not found`);

      const changedIds = await repos.nodes.setPublishedForBranch(nodeId, isPublished);
      await repos.changeLog.recordMany(changedIds.map((id) => ({
        entityType: "node",
        entityId: id,
        structureId: node.structureId,
        action: isPublished ? "publish" : "unpublish",
        // Must be a JSON object: the CHECK on change_log does not accept a plain true or false
        oldValue: JSON.stringify({ isPublished: !isPublished }),
        newValue: JSON.stringify({ isPublished }),
        comment: "Changed the published status",
        changedBy: userId,
      })));

      return { ...node, isPublished, changedCount: changedIds.length };
    });
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /** Compares what was sent with what is stored. Only real differences end up in `changes`. */
  private diffColumns(
    node: Node,
    request: EditNodeRequest,
  ): { changes: NodeAttributeChanges; oldValues: Snapshot; newValues: Snapshot } {
    const changes: NodeAttributeChanges = {};
    const oldValues: Snapshot = {};
    const newValues: Snapshot = {};

    const stored: Required<NodeAttributeChanges> = {
      title: node.title,
      referenceCode: node.referenceCode ?? null,
      previousReferenceCode: node.previousReferenceCode ?? null,
      validFrom: this.toDateString(node.validFrom),
      validTo: this.toDateString(node.validTo),
      description: node.description ?? null,
    };

    for (const field of Object.keys(stored) as (keyof NodeAttributeChanges)[]) {
      const sent = request[field];
      if (sent === undefined || sent === stored[field]) continue;
      (changes as Record<string, unknown>)[field] = sent;
      oldValues[field] = stored[field];
      newValues[field] = sent;
    }
    return { changes, oldValues, newValues };
  }

  /** Rules that depend on the stored node. Format checks were already done by the controller. */
  private async validateColumns(repos: Repositories, node: Node, changes: NodeAttributeChanges): Promise<void> {
    // The date range is checked on the result: sending only validTo must still be <= stored validFrom.
    const validFrom = "validFrom" in changes ? changes.validFrom : this.toDateString(node.validFrom);
    const validTo = "validTo" in changes ? changes.validTo : this.toDateString(node.validTo);
    if (validFrom && validTo && validFrom > validTo) {
      throw new ValidationError("validFrom must be before validTo");
    }

    if (changes.referenceCode) {
      const type = await repos.nodeTypes.findOne(node.nodeTypeId);
      if (!type) throw new NotFoundError(`Node type ${node.nodeTypeId} was not found`);
      await assertReferenceCodeFree(
          repos.nodes,
          type,
          { structureId: node.structureId, parentId: node.parentId ?? null, nodeId: node.id },
          changes.referenceCode,
      );
    }
  }

  private toDateString(d: unknown): string | null {
    if (!d) return null;
    return d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
  }
}
