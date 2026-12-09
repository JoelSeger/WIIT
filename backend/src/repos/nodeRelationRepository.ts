import type { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import type { NodeRelation } from "../models/node/nodeRelation";
import type { NewNodeRelation, RelationRow } from "../types/nodeRelation.types";

export class NodeRelationRepository extends CrudRepository<NodeRelation> {
    constructor(knex: Knex) {
    super(knex, "node_relations");
  }

  /**
   * Removes every relation the node takes part in (as source or as target) and returns them.
   * The foreign keys are NO ACTION (migration 004), so this must run before the node is deleted.
   */
  async deleteByNodeId(nodeId: number): Promise<NodeRelation[]> {
    const rows: NodeRelation[] = await this.qb()
      .where("from_node_id", nodeId)
      .orWhere("to_node_id", nodeId)
      .select();
    if (rows.length > 0) {
      await this.qb().whereIn("id", rows.map((r) => r.id)).del();
    }
    return rows;
  }

  /**
   * The relations of one node, with the node at the other end, its type and its structure.
   *   outgoing: this node is from_node (a handlingstyp that "förvaras i" something)
   *   incoming: this node is to_node   (a Svit that "innehåller" something)
   */
  async findByNode(nodeId: number, direction: "outgoing" | "incoming"): Promise<RelationRow[]> {
    const [mine, other] = direction === "outgoing"
      ? ["from_node_id", "to_node_id"]
      : ["to_node_id", "from_node_id"];

    return this.qb()
      .join("relation_types as rt", "rt.id", "node_relations.relation_type_id")
      .join("nodes as n", "n.id", `node_relations.${other}`)
      .join("node_types as nt", "nt.id", "n.node_type_id")
      .join("structures as s", "s.id", "n.structure_id")
      .where(`node_relations.${mine}`, nodeId)
      .orderBy([{ column: "rt.code" }, { column: "s.name" }, { column: "n.reference_code" }, { column: "n.id" }])
      .select({
        relation_id: "node_relations.id",
        relation_type: "rt.code",
        name: "rt.name",
        inverse_name: "rt.inverse_name",
        node_id: "n.id",
        reference_code: "n.reference_code",
        title: "n.title",
        is_published: "n.is_published",
        node_type: "nt.name",
        structure_id: "s.id",
        structure_name: "s.name",
        structure_type: "s.structure_type",
        note: "node_relations.note",
        valid_from: "node_relations.valid_from",
        valid_to: "node_relations.valid_to",
      });
  }

  /** Is there already exactly this relation? (uq_node_relations, migration 004) */
  async existsLink(relationTypeId: number, fromNodeId: number, toNodeId: number): Promise<boolean> {
    const row = await this.qb()
      .where({ relation_type_id: relationTypeId, from_node_id: fromNodeId, to_node_id: toNodeId })
      .first("id");
    return row !== undefined;
  }

  /** Inserts one relation. The dates stay text (YYYY-MM-DD), the database makes them dates. */
  async createRelation(data: NewNodeRelation): Promise<NodeRelation> {
    const [created] = await this.qb().insert(data).returning("*");
    return created as NodeRelation;
  }
}
