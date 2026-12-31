import type { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import type { NodeType } from "../models/node/nodeType";

export class NodeTypeRepository extends CrudRepository<NodeType> {
  constructor(knex: Knex) {
    super(knex, "node_types");
  }

  async findByIds(ids: number[]): Promise<NodeType[]> {
    if (ids.length === 0) return [];
    return this.qb().whereIn("id", ids);
  }

  // knex-stringcase returns camelCase column names, so the row keys are camelCase too.
  async findByCode(code: string): Promise<NodeType | undefined> {
    const row = await this.qb()
      .where({ code, is_active: true })
      .first();

    if (!row) return undefined;

    return {
      id: row.id,
      code: row.code,
      name: row.name,
      structureType: row.structureType,
      eadLevel: row.eadLevel,
      eadOtherlevel: row.eadOtherlevel,
      eadUnitDescription: row.eadUnitDescription,
      description: row.description,
      isActive: row.isActive,
      canBeRoot: row.canBeRoot,
      hasActivities: row.hasActivities,
      referenceCodeUniqueInStructure: row.referenceCodeUniqueInStructure,
      referenceCodePrefix: row.referenceCodePrefix,
    };
  }

  /** All active types of every kind of structure, by structure type and name. */
  async findAllActive(): Promise<NodeType[]> {
    return this.qb()
      .where({ isActive: true })
      .orderBy("structureType")
      .orderBy("name");
  }

  /** All active types of one kind of structure, by name. For structures without placement rules. */
  async findActiveByStructureType(structureType: string): Promise<NodeType[]> {
    return this.qb()
      .where({ structureType, isActive: true })
      .orderBy("name");
  }

  /** Active types that may be a top node in this kind of structure (node_types.can_be_root), by name. */
  async findAllowedRoots(structureType: string): Promise<NodeType[]> {
    return this.qb()
      .where({ structureType, isActive: true, canBeRoot: true })
      .orderBy("name");
  }

  /** Active types that may lie directly under the parent type (node_type_rules), by name. */
  async findAllowedChildren(parentTypeId: number, structureType: string): Promise<NodeType[]> {
    return this.qb("node_types as t")
      .join("node_type_rules as r", "r.child_type_id", "t.id")
      .where("r.parent_type_id", parentTypeId)
      .where("t.structure_type", structureType)
      .where("t.is_active", true)
      .select("t.*")
      .orderBy("t.name");
  }

  async isAllowedChild(parentTypeId: number, childTypeId: number): Promise<boolean> {
    const rule = await this.qb("node_type_rules")
      .where({
        parent_type_id: parentTypeId,
        child_type_id: childTypeId,
      })
      .first();

    return rule !== undefined;
  }

  async setHasActivities(nodeTypeId: number, hasActivities: boolean) {
      await this.qb()
          .where({ id: nodeTypeId })
          .update({ hasActivities: hasActivities });
  }

  // TODO: Add function to couple newly made

}
