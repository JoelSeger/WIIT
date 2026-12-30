import { UnitOfWork } from "../config/db";
import type { NodeRelation } from "../models/node/nodeRelation";
import { ConflictError, NotFoundError, ValidationError } from "../helper/errors";
import type {
  CreateRelationRequest,
  NodeRelationsView,
  RelationRow,
  RelationView,
  RemoveRelationRequest,
} from "../types/nodeRelation.types";

/**
 * F2 / F2.1 – relations between nodes, e.g. a handlingstyp that "förvaras i" a node in a Förvaring.
 *
 * Which node may have which relation is data, not code: relation_type_rules (migration 016)
 * says which node type may have a relation type, and in which structure type the other node
 * must lie. A new kind of relation is a new row there, not a change here.
 *
 * Every change is one transaction with a change_log row, the same way as deleting a node.
 */
export class NodeRelationService {
  constructor(private readonly uow: UnitOfWork) {}

  /**
   * The relations of one node in both directions.
   * publicOnly: the node itself and the node at the other end must be visible to the public
   * (published, with everything above them and their structure). F2.1
   */
  async listForNode(nodeId: number, publicOnly: boolean): Promise<NodeRelationsView> {
    const repos = this.uow.repos;

    const node = await repos.nodes.findById(nodeId);
    // A hidden node answers the same as a missing one, so the public cannot tell them apart
    if (!node) throw new NotFoundError(`Node ${nodeId} was not found`);
    if (publicOnly && !(await repos.nodes.filterPubliclyVisible([nodeId])).has(nodeId)) {
      throw new NotFoundError(`Node ${nodeId} was not found`);
    }

    let [outgoing, incoming] = await Promise.all([
      repos.nodeRelations.findByNode(nodeId, "outgoing"),
      repos.nodeRelations.findByNode(nodeId, "incoming"),
    ]);

    if (publicOnly) {
      const visible = await repos.nodes.filterPubliclyVisible([...outgoing, ...incoming].map((r) => r.nodeId));
      outgoing = outgoing.filter((r) => visible.has(r.nodeId));
      incoming = incoming.filter((r) => visible.has(r.nodeId));
    }

    return {
      nodeId,
      outgoing: outgoing.map((r) => toView(r, r.name)),
      // Seen from the other end the relation reads backwards: "innehåller" instead of "förvaras i"
      incoming: incoming.map((r) => toView(r, r.inverseName ?? r.name)),
      allowed: publicOnly ? [] : await repos.relationTypes.findAllowedFrom(node.nodeTypeId),
    };
  }

  /** POST /api/nodes/:id/relations */
  async createRelation(req: CreateRelationRequest): Promise<NodeRelation> {
    return this.uow.run(async (repos) => {
      if (req.fromNodeId === req.toNodeId) {
        throw new ValidationError("A node cannot have a relation to itself");
      }

      const from = await repos.nodes.findById(req.fromNodeId);
      if (!from) throw new NotFoundError(`Node ${req.fromNodeId} was not found`);
      const to = await repos.nodes.findById(req.toNodeId);
      if (!to) throw new NotFoundError(`Node ${req.toNodeId} was not found`);

      const type = await repos.relationTypes.findActiveByCode(req.relationTypeCode);
      if (!type) {
        throw new ValidationError(`Relation type '${req.relationTypeCode}' does not exist or is inactive`);
      }

      // The rule: may this node type have this relation to a node in that kind of structure?
      // For forvaras_i: only a handlingstyp, and only to a node in a Förvaring.
      const toStructure = await repos.structures.findById(to.structureId);
      if (!toStructure) throw new NotFoundError(`Structure ${to.structureId} was not found`);
      if (!(await repos.relationTypes.isAllowed(type.id, from.nodeTypeId, toStructure.structureType))) {
        throw new ValidationError(
          `Node ${from.id} cannot have the relation '${type.name}' to a node in a ${toStructure.structureType} structure`,
        );
      }

      // The database refuses a duplicate too (uq_node_relations), but this gives a clear message
      if (await repos.nodeRelations.existsLink(type.id, from.id, to.id)) {
        throw new ConflictError(`Node ${from.id} already has the relation '${type.name}' to node ${to.id}`);
      }

      const relation = await repos.nodeRelations.createRelation({
        relationTypeId: type.id,
        fromNodeId: from.id,
        toNodeId: to.id,
        note: req.note,
        validFrom: req.validFrom,
        validTo: req.validTo,
        createdBy: req.createdBy,
      });

      await repos.changeLog.record({
        entityType: "node_relation",
        entityId: relation.id,
        structureId: from.structureId,
        action: "create",
        oldValue: null,
        newValue: JSON.stringify({
          relationType: type.code,
          fromNodeId: from.id,
          toNodeId: to.id,
          note: req.note,
          validFrom: req.validFrom,
          validTo: req.validTo,
        }),
        comment: null,
        changedBy: req.createdBy,
      });

      return relation;
    });
  }

  /**
   * DELETE /api/nodes/:id/relations/:relationId
   * Both nodes stay, only the link goes. The relation must touch node :id, so a relation can be
   * removed from either end (the handlingstyp or the Svit) but not through an unrelated node.
   */
  async removeRelation(req: RemoveRelationRequest): Promise<{ id: number }> {
    return this.uow.run(async (repos) => {
      const relation = await repos.nodeRelations.findOne(req.relationId);
      if (!relation || (relation.fromNodeId !== req.nodeId && relation.toNodeId !== req.nodeId)) {
        throw new NotFoundError(`Relation ${req.relationId} was not found on node ${req.nodeId}`);
      }

      const from = await repos.nodes.findById(relation.fromNodeId);
      await repos.nodeRelations.delete(relation.id);

      await repos.changeLog.record({
        entityType: "node_relation",
        entityId: relation.id,
        structureId: from?.structureId ?? null,
        action: "delete",
        oldValue: JSON.stringify({
          relationTypeId: relation.relationTypeId,
          fromNodeId: relation.fromNodeId,
          toNodeId: relation.toNodeId,
          note: relation.note,
          validFrom: relation.validFrom,
          validTo: relation.validTo,
        }),
        newValue: null,
        comment: null,
        changedBy: req.removedBy,
      });

      return { id: relation.id };
    });
  }
}

/** A row from the repository as the frontend gets it: the other node grouped by itself. */
function toView(r: RelationRow, label: string): RelationView {
  return {
    relationId: r.relationId,
    relationType: r.relationType,
    label,
    node: {
      id: r.nodeId,
      referenceCode: r.referenceCode,
      title: r.title,
      nodeType: r.nodeType,
      structureId: r.structureId,
      structureName: r.structureName,
      structureType: r.structureType,
    },
    note: r.note,
    validFrom: r.validFrom,
    validTo: r.validTo,
  };
}
