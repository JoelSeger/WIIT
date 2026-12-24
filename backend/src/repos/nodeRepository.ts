import type { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import type { Node } from "../models/node/node";
import type { NodePropertyValues } from "../models/node/nodePropertyValues";
import type { CreateNodeData } from "../types/nodeCreation.types";
import type { NodeAttributeChanges } from "../types/nodeEdit.types";

export class NodeRepository extends CrudRepository<Node> {
  constructor(knex: Knex) {
    super(knex, "nodes");
  }

  /** All nodes of one structure, in sibling order. */
  async findByStructure(structureId: number): Promise<Node[]> {
    return this.qb()
        .where({ structureId })
        .orderBy([{ column: "parentId" }, { column: "sortOrder" }, { column: "id" }]);
  }

  /** How many nodes a structure has (the count of the Strukturenheter tab), without loading them. */
  async countByStructure(structureId: number): Promise<number> {
    const row = await this.qb().where({ structureId }).count({ total: "*" }).first();
    return Number(row?.total ?? 0);
  }

  /** All property values of one structure in a single query (a join, so no huge IN list on MSSQL). */
  async findValuesByStructure(structureId: number): Promise<NodePropertyValues[]> {
    return this.qb()
        .join("node_property_values as v", "v.node_id", "nodes.id")
        .where("nodes.structure_id", structureId)
        .select("v.*");
  }

  /**
   * Which of `nodeIds` lie somewhere below `ancestorId` (child, grandchild, any depth).
   *
   * Walks up the parent_id chain of all nodes at the same time: one query per level of the
   * tree, not one per node. Plain WHERE IN queries, so it is the same SQL on SQL Server and
   * SQLite (a recursive CTE is written differently on the two).
   *
   * The node itself does not count as its own descendant.
   * Also what moving a node (F3.5) needs for F6.1.1: the new parent must not be in this set.
   */
  async filterDescendantsOf(ancestorId: number, nodeIds: number[]): Promise<Set<number>> {
    const found = new Set<number>();
    // nodeId -> the ancestor of it we have climbed to so far (starts at the node itself)
    let climbing = new Map<number, number>([...new Set(nodeIds)].map((id) => [id, id]));

    // A tree deeper than 100 does not exist, at least in our app; the limit only stops a loop in broken data.
    for (let level = 0; level < 100 && climbing.size > 0; level++) {
      const current = [...new Set(climbing.values())];
      const parentOf = new Map<number, number | null>();
      for (let i = 0; i < current.length; i += 500) {   // MSSQL allows at most 2100 parameters
        const rows: { id: number; parent: number | null }[] = await this.qb()
            .whereIn("id", current.slice(i, i + 500))
            .select({ id: "id", parent: "parent_id" });
        for (const r of rows) parentOf.set(r.id, r.parent);
      }

      const next = new Map<number, number>();
      for (const [nodeId, at] of climbing) {
        const parent = parentOf.get(at);
        if (parent === ancestorId) found.add(nodeId);
        else if (parent != null) next.set(nodeId, parent);
      }
      climbing = next;
    }
    return found;
  }

  /**
   * Which of `nodeIds` the public may see (F1.4.4, F2.1): the node, every node above it and its
   * structure are published. The same rule as the public tree, where an unpublished node hides
   * its whole branch.
   *
   * Climbs the parent_id chain of all nodes at the same time, one query per level, the same way
   * as filterDescendantsOf.
   */
  async filterPubliclyVisible(nodeIds: number[]): Promise<Set<number>> {
    // nodeId -> the node on its path we have climbed to so far (starts at the node itself)
    let climbing = new Map<number, number>([...new Set(nodeIds)].map((id) => [id, id]));
    const structureOf = new Map<number, number>();   // nodeId -> its structure, once the top is reached

    for (let level = 0; level < 100 && climbing.size > 0; level++) {
      const current = [...new Set(climbing.values())];
      const rows = new Map<number, { parent: number | null; published: unknown; structure: number }>();
      for (let i = 0; i < current.length; i += 500) {   // MSSQL allows at most 2100 parameters
        const part: { id: number; parent: number | null; published: unknown; structure: number }[] = await this.qb()
          .whereIn("id", current.slice(i, i + 500))
          .select({ id: "id", parent: "parent_id", published: "is_published", structure: "structure_id" });
        for (const r of part) rows.set(r.id, r);
      }

      const next = new Map<number, number>();
      for (const [nodeId, at] of climbing) {
        const row = rows.get(at);
        if (!row || !row.published) continue;            // unpublished on the way: hidden
        if (row.parent == null) structureOf.set(nodeId, row.structure);
        else next.set(nodeId, row.parent);
      }
      climbing = next;
    }

    if (structureOf.size === 0) return new Set();
    const published = new Set<number>(
      await this.qb("structures")
        .whereIn("id", [...new Set(structureOf.values())])
        .where("is_published", true)
        .pluck("id"),
    );
    return new Set([...structureOf].filter(([, s]) => published.has(s)).map(([nodeId]) => nodeId));
  }

  async findById(id: number): Promise<Node | undefined> {
    const row = await this.qb().where({ id }).first();
    return row ? this.mapNode(row) : undefined;
  }

  async findByStructureId(structureId: number): Promise<Node[]> {
    const rows = await this.qb()
        .where({ structure_id: structureId })
        .orderBy("sort_order", "asc")
        .select();
    return rows.map((row: any) => this.mapNode(row));
  }

  async findByParentId(parentId: number): Promise<Node[]> {
    const rows = await this.qb()
        .where({ parent_id: parentId })
        .orderBy("sort_order", "asc")
        .select();
    return rows.map((row: any) => this.mapNode(row));
  }

  /** true if at least one node has this node as its parent (F3.1: only leaf nodes can be deleted). */
  async hasChildren(id: number): Promise<boolean> {
    const row = await this.qb().where({ parentId: id }).first();
    return row !== undefined;
  }

  async findRootNodes(structureId: number): Promise<Node[]> {
    const rows = await this.qb()
        .where({ structure_id: structureId, parent_id: null })
        .orderBy("sort_order", "asc")
        .select();
    return rows.map((row: any) => this.mapNode(row));
  }

  /**
   * true if another node already has this reference code.
   * parentId: undefined = look in the whole structure, null = among the top nodes, a number =
   * under that parent. excludeNodeId is the node being edited, so it does not collide with itself.
   */
  async existsReferenceCode(
      structureId: number,
      referenceCode: string,
      parentId: number | null | undefined,
      excludeNodeId: number | null,
  ): Promise<boolean> {
    const query = this.qb().where({ structureId, referenceCode });
    if (parentId === null) query.whereNull("parentId");
    else if (parentId !== undefined) query.where({ parentId });
    if (excludeNodeId !== null) query.whereNot({ id: excludeNodeId });
    return (await query.first()) !== undefined;
  }

  /** The reference codes directly under a parent (null = the top of the structure). */
  async findSiblingCodes(structureId: number, parentId: number | null): Promise<string[]> {
    const query = this.qb().where({ structureId }).whereNotNull("referenceCode");
    if (parentId === null) query.whereNull("parentId");
    else query.where({ parentId });
    return query.pluck("reference_code");
  }

  /**
   * Updates the editable columns of one node and stamps updated_at / updated_by.
   * With expectedRowVersion the update only goes through if nobody changed the row in the
   * meantime (optimistic locking, nodes.row_version). Returns false when no row was updated.
   * Call inside a transaction.
   */
  async updateAttributes(
      id: number,
      changes: NodeAttributeChanges,
      updatedBy: number | null,
      expectedRowVersion?: Buffer | null,
  ): Promise<boolean> {
    const query = this.qb().where({ id });
    if (expectedRowVersion) query.andWhere({ rowVersion: expectedRowVersion });

    const count = await query.update({
      ...changes,
      updatedAt: new Date(),
      updatedBy,
    });
    return Number(count) > 0;
  }

  async createNode(data: CreateNodeData): Promise<Node> {
    const [row] = await this.qb()
        .insert({
          structure_id: data.structureId,
          parent_id: data.parentId,
          node_type_id: data.nodeTypeId,
          reference_code: data.referenceCode ?? null,
          previous_reference_code: data.previousReferenceCode ?? null,
          title: data.title,
          sort_order: data.sortOrder ?? 0,
          is_published: false,
          description: data.description ?? null,
          valid_from: data.validFrom ?? null,
          valid_to: data.validTo ?? null,
          created_by: data.createdBy ?? null,
          created_at: new Date(),
        })
        .returning("*");

    return this.mapNode(row);
  }

  private mapNode(row: any): Node {
    return {
      id: row.id,
      structureId: row.structureId,
      parentId: row.parentId,
      nodeTypeId: row.nodeTypeId,
      referenceCode: row.referenceCode,
      previousReferenceCode: row.previousReferenceCode,
      title: row.title,
      sortOrder: row.sortOrder,
      isPublished: row.isPublished,
      externalId: row.externalId,
      rowVersion: row.rowVersion,
      validFrom: row.validFrom,
      validTo: row.validTo,
      description: row.description,
      portalUrl: row.portalUrl,
      sourceUpdatedAt: row.sourceUpdatedAt,
      sourceUpdatedBy: row.sourceUpdatedBy,
      createdAt: row.createdAt,
      createdBy: row.createdBy,
      updatedAt: row.updatedAt,
      updatedBy: row.updatedBy,
    };
  }

  /**
   * F1.4.3: sets the node and everything below it to the given state.
   * Returns the ids of only the nodes that were changed. Call inside a transaction.
   */
  async setPublishedForBranch(rootId: number, isPublished: boolean): Promise<number[]> {
    const branch = [rootId];
    let level = [rootId];
    for (let depth = 0; depth < 100 && level.length > 0; depth++) {
      const children: number[] = [];
      for (let i = 0; i < level.length; i += 500) {   // MSSQL allows at most 2100 parameters
        children.push(...await this.qb().whereIn("parent_id", level.slice(i, i + 500)).pluck("id"));
      }
      branch.push(...children);
      level = children;
    }

    const changed: number[] = [];
    for (let i = 0; i < branch.length; i += 500) {
      const ids: number[] = await this.qb()
          .whereIn("id", branch.slice(i, i + 500))
          .where({ isPublished: !isPublished })
          .pluck("id");
      if (ids.length === 0) continue;
      await this.qb().whereIn("id", ids).update({ isPublished });
      changed.push(...ids);
    }
    return changed;
  }

  /** Sets every node of the structure to the given state. Returns only the nodes that were changed. */
  async setPublishedByStructure(structureId: number, isPublished: boolean): Promise<Node[]> {
    const changed: Node[] = await this.qb().where({ structureId, isPublished: !isPublished }).select();
    if (changed.length === 0) return [];

    await this.qb().where({ structureId }).update({ isPublished });
    return changed.map((node) => ({ ...node, isPublished }));
  }

  //Might need to redo this at some point?
  async findStructureUnitIds(units: number[], structureNodeType: string) {
    return await this.qb()
        .join("node_types as t", "t.id", "nodes.node_type_id")
        .where("t.code", structureNodeType)
        .whereIn("nodes.id", units)
        .select("nodes.id");
  }
}