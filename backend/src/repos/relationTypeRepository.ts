import type { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import type { RelationType } from "../models/relationType";
import type { AllowedRelation } from "../types/nodeRelation.types";

/** relation_types and its rules (relation_type_rules, migration 016). */
export class RelationTypeRepository extends CrudRepository<RelationType> {
  constructor(knex: Knex) {
    super(knex, "relation_types");
  }

  /** An active relation type, e.g. 'forvaras_i'. */
  async findActiveByCode(code: string): Promise<RelationType | undefined> {
    return this.qb().where({ code, is_active: true }).first();
  }

  /** May a node of this type have this relation to a node in this kind of structure? */
  async isAllowed(relationTypeId: number, fromNodeTypeId: number, toStructureType: string): Promise<boolean> {
    const rule = await this.qb("relation_type_rules")
      .where({
        relation_type_id: relationTypeId,
        from_node_type_id: fromNodeTypeId,
        to_structure_type: toStructureType,
      })
      .first();
    return rule !== undefined;
  }

  /** Every relation a node of this type may get. */
  async findAllowedFrom(fromNodeTypeId: number): Promise<AllowedRelation[]> {
    return this.qb("relation_type_rules as r")
      .join("relation_types as t", "t.id", "r.relation_type_id")
      .where("r.from_node_type_id", fromNodeTypeId)
      .where("t.is_active", true)
      .orderBy("t.code")
      .select({ relation_type: "t.code", name: "t.name", to_structure_type: "r.to_structure_type" });
  }
}
