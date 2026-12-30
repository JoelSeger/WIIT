
import type { Node } from "../models/node/node";
import type { StructureUnitRow, StructureUnitsPage } from "../types/structureDetails.types";
import { NotFoundError } from "../helper/errors";
import { UnitOfWork } from "../config/db";

/**
 * The Strukturenheter tab:
 * Returns every node belonging to a structure in one flat table,
 * ordered according to the structure tree.
 *
 * The rows are read from nodes every time, so newly created,
 * moved, edited or deleted nodes are reflected in the next read.
 */
export class StructureUnitsService {
    constructor(private readonly uow: UnitOfWork) {}

    /**
     * @throws NotFoundError if the structure does not exist.
     */
    async list(structureId: number): Promise<StructureUnitsPage> {
        const repos = this.uow.repos;

        const structure = await repos.structures.findById(structureId);
        if (!structure) throw new NotFoundError(`Structure ${structureId} was not found`);

        // Fetch all nodes belonging to the structure.
        const nodes = await repos.nodes.findByStructure(structureId);

        const types = nodes.length > 0
            ? await repos.nodeTypes.findByIds([...new Set(nodes.map((n) => n.nodeTypeId))])
            : [];

        const typeById = new Map(types.map((t) => [t.id, t]));

        // How many nodes sit directly below each node.
        const childCountOf = new Map<number, number>();
        for (const n of nodes) {
            if (n.parentId !== null) childCountOf.set(n.parentId, (childCountOf.get(n.parentId) ?? 0) + 1);
        }

        // Convert all nodes into table rows, preserving tree order.
        const rows = this.inTreeOrder(nodes).map(({ node, level }): StructureUnitRow => {
            const type = typeById.get(node.nodeTypeId);

            return {
                id: node.id,
                parentId: node.parentId,
                level,
                childCount: childCountOf.get(node.id) ?? 0,
                typeCode: type?.code ?? "",
                typeName: type?.name ?? "",
                referenceCode: node.referenceCode,
                title: node.title,
                validFrom: this.toDateString(node.validFrom),
                validTo: this.toDateString(node.validTo),
                isPublished: Boolean(node.isPublished),
            };
        });

        // Return the complete table without pagination.
        return {
            structureId,
            total: rows.length,
            rows,
        };
    }

    /**
     * Depth first: a node, then everything below it, then its next sibling.
     * Siblings keep their order (sortOrder, then id).
     * A node whose parent is not in the structure is treated as a root node.
     */
    private inTreeOrder(nodes: Node[]): { node: Node; level: number }[] {
        const ids = new Set(nodes.map((n) => n.id));
        const childrenOf = new Map<number | null, Node[]>();

        for (const n of nodes) {
            const key = n.parentId !== null && ids.has(n.parentId) ? n.parentId : null;
            const list = childrenOf.get(key) ?? [];
            list.push(n);
            childrenOf.set(key, list);
        }

        for (const list of childrenOf.values()) {
            list.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
        }

        const ordered: { node: Node; level: number }[] = [];
        const visited = new Set<number>();

        // An explicit stack prevents call stack overflow with deep trees.
        const stack: { node: Node; level: number }[] = [...(childrenOf.get(null) ?? [])]
            .reverse()
            .map((node) => ({ node, level: 0 }));

        while (stack.length > 0) {
            const item = stack.pop()!;

            if (visited.has(item.node.id)) continue;

            visited.add(item.node.id);
            ordered.push(item);

            const children = childrenOf.get(item.node.id) ?? [];

            for (let i = children.length - 1; i >= 0; i--) {
                stack.push({
                    node: children[i]!,
                    level: item.level + 1,
                });
            }
        }

        return ordered;
    }

    private toDateString(d: unknown): string | null {
        if (!d) return null;
        return d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
    }
}
