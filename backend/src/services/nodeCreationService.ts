import type { Node } from "../models/node/node";
import type { PropertyValueInput } from "../types/node.properties.types";
import { NodePropertyService } from "./nodePropertyService";
import { assertReferenceCodeFree } from "./referenceCodeRules";
import { UnitOfWork } from "../config/db";
import { NodeEditProperties } from "./nodeEditService";
import { NotFoundError, ValidationError } from "../helper/errors";

export interface CreateNodeRequest {
  structureId: number;
  parentId: number | null;
  nodeTypeCode: string;
  referenceCode: string | null;
  previousReferenceCode: string | null;
  title: string;
  sortOrder: number;
  description: string | null;
  validFrom: string | null;
  validTo: string | null;
  properties: PropertyValueInput[];
  /** Taken from the logged-in user by the controller – never from the request body. */
  createdBy: number | null;
}

/** A node type the user can choose. code is what POST /api/nodes wants as nodeTypeCode. */
export interface AllowedNodeType {
  code: string;
  name: string;
  description: string | null;
}

/** A node type in the list of all types. id is what /api/tab and /api/property want as nodeTypeId. */
export interface NodeTypeSummary {
  id: number;
  code: string;
  name: string;
  structureType: string;
}

/**
 * Structure types without placement rules: any of their node types may lie at the top or under any
 * other node. A Förvaring is built freely by the users.
 */
const FREE_STRUCTURE_TYPES = new Set(["forvaring"]);

export class NodeCreationService {
  constructor(private readonly uow: UnitOfWork, private readonly properties: NodeEditProperties = new NodePropertyService(uow)) {}

  /** Every active node type, wherever it may lie. For choosing which type a tab or field belongs to. */
  async listTypes(): Promise<NodeTypeSummary[]> {
    const types = await this.uow.repos.nodeTypes.findAllActive();
    return types.map((t) => ({ id: t.id, code: t.code, name: t.name, structureType: t.structureType }));
  }

  /**
   * The node types that may be created in one place of a tree: under a parent, or at the top when
   * parentId is null. The same rules as createNode checks, so what is offered is also accepted.
   * An empty list means that nothing may lie there (e.g. under an Arkivbox).
   */
  async findAllowedTypes(structureId: number, parentId: number | null): Promise<AllowedNodeType[]> {
    const repos = this.uow.repos;

    const structure = await repos.structures.findById(structureId);
    if (!structure) throw new NotFoundError(`Structure ${structureId} was not found`);

    const isFree = FREE_STRUCTURE_TYPES.has(structure.structureType);
    let types;
    if (parentId === null) {
      types = isFree
        ? await repos.nodeTypes.findActiveByStructureType(structure.structureType)
        : await repos.nodeTypes.findAllowedRoots(structure.structureType);
    } else {
      const parent = await repos.nodes.findById(parentId);
      if (!parent) throw new NotFoundError(`Parent node ${parentId} was not found`);
      if (parent.structureId !== structureId) {
        throw new ValidationError("Parent node must belong to the same structure");
      }
      types = isFree
        ? await repos.nodeTypes.findActiveByStructureType(structure.structureType)
        : await repos.nodeTypes.findAllowedChildren(parent.nodeTypeId, structure.structureType);
    }

    return types.map((t) => ({ code: t.code, name: t.name, description: t.description ?? null }));
  }

  async createNode(data: CreateNodeRequest): Promise<Node> {
    return this.uow.run(async (repos) => {
      const structure = await repos.structures.findById(data.structureId);
      if (!structure) throw new NotFoundError(`Structure ${data.structureId} was not found`);

      const childType = await repos.nodeTypes.findByCode(data.nodeTypeCode);
      if (!childType) {
        throw new ValidationError(`Node type '${data.nodeTypeCode}' does not exist or is inactive`);
      }

      // The node type must belong to the same kind of tree as the structure.
      if (childType.structureType !== structure.structureType) {
        throw new ValidationError(
          `Node type '${data.nodeTypeCode}' belongs to ${childType.structureType} structures, ` +
          `but structure ${structure.id} is ${structure.structureType}`,
        );
      }

      const isFree = FREE_STRUCTURE_TYPES.has(structure.structureType);
      if (data.parentId === null) {
        // Which types may be a top node is data: node_types.can_be_root (migration 012).
        // In which kind of structure was checked above (the type's own structure_type).
        if (!isFree && !childType.canBeRoot) {
          throw new ValidationError(
            `Node type '${data.nodeTypeCode}' is not allowed as a root node in a ${structure.structureType} structure`,
          );
        }
      } else {
        const parent = await repos.nodes.findById(data.parentId);
        if (!parent) throw new NotFoundError(`Parent node ${data.parentId} was not found`);
        if (parent.structureId !== data.structureId) {
          throw new ValidationError("Parent node must belong to the same structure");
        }
        const isAllowed = isFree || await repos.nodeTypes.isAllowedChild(parent.nodeTypeId, childType.id);
        if (!isAllowed) {
          throw new ValidationError(`Node type '${data.nodeTypeCode}' is not allowed under this parent`);
        }
      }

      if (data.referenceCode) {
        await assertReferenceCodeFree(
            repos.nodes,
            childType,
            { structureId: data.structureId, parentId: data.parentId, nodeId: null },
            data.referenceCode,
        );
      }

      const node = await repos.nodes.createNode({
        structureId: data.structureId,
        parentId: data.parentId,
        nodeTypeId: childType.id,
        referenceCode: data.referenceCode,
        previousReferenceCode: data.previousReferenceCode,
        title: data.title,
        sortOrder: data.sortOrder,
        description: data.description,
        validFrom: data.validFrom,
        validTo: data.validTo,
        createdBy: data.createdBy,
      });

      // Attribute values in the same transaction: an invalid value means no node either.
      await this.properties.saveValuesInTransaction(
        repos,
        node,
        data.properties,
        data.createdBy,
        true,
      );

    // A simple changelogging to make sure creation is stored.
      await repos.changeLog.record({
          entityType: "node",
          entityId: node.id,
          structureId: node.structureId,
          action: "create",
          oldValue: null,
          newValue: JSON.stringify(node),
          comment: null,
          changedBy: data.createdBy
      });

      return node;
    });
  }
}
