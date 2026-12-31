import type { Request, Response } from "express";
import { BaseController } from "./baseController";
import { NodeCreationService, type CreateNodeRequest } from "../services/nodeCreationService";
import type { PropertyValueInput } from "../types/node.properties.types";
import { isPositiveInt, optionalDate, optionalString } from "./requestParsers";
import { ValidationError } from "../helper/errors";

/**
 * Validates the request body and returns a typed request. Throws ValidationError.
 * createdBy is taken from the logged-in user only.
 */
export function parseCreateNodeBody(body: unknown, userId: number | null): CreateNodeRequest {
  const b = (body ?? {}) as Record<string, unknown>;

  if (!isPositiveInt(b.structureId)) throw new ValidationError("structureId must be a positive integer");

  if (b.parentId !== undefined && b.parentId !== null && !isPositiveInt(b.parentId)) {
    throw new ValidationError("parentId must be a positive integer or null");
  }

  if (typeof b.nodeTypeCode !== "string" || b.nodeTypeCode.trim() === "") {
    throw new ValidationError("nodeTypeCode is required");
  }

  if (typeof b.title !== "string" || b.title.trim() === "") {
    throw new ValidationError("title is required");
  }
  if (b.title.trim().length > 500) throw new ValidationError("title must be at most 500 characters");

  if (b.sortOrder !== undefined && (!Number.isInteger(b.sortOrder) || (b.sortOrder as number) < 0)) {
    throw new ValidationError("sortOrder must be an integer of 0 or higher");
  }

  const validFrom = optionalDate(b.validFrom, "validFrom");
  const validTo = optionalDate(b.validTo, "validTo");
  if (validFrom && validTo && validFrom > validTo) {
    throw new ValidationError("validFrom must be before validTo");
  }

  let properties: PropertyValueInput[] = [];
  if (b.properties !== undefined && b.properties !== null) {
    if (!Array.isArray(b.properties)) throw new ValidationError("properties must be a list");
    properties = b.properties.map((p: unknown, i: number) => {
      const item = p as Record<string, unknown>;
      if (!item || typeof item.key !== "string" || item.key.trim() === "") {
        throw new ValidationError(`properties[${i}].key is required`);
      }
      return item as unknown as PropertyValueInput;
    });
  }

  return {
    structureId: b.structureId,
    parentId: (b.parentId as number | null | undefined) ?? null,
    nodeTypeCode: (b.nodeTypeCode as string).trim(),
    referenceCode: optionalString(b.referenceCode, "referenceCode", 100),
    previousReferenceCode: optionalString(b.previousReferenceCode, "previousReferenceCode", 100),
    title: (b.title as string).trim(),
    sortOrder: (b.sortOrder as number | undefined) ?? 0,
    description: optionalString(b.description, "description", 10000),
    validFrom,
    validTo,
    properties,
    createdBy: userId,
  };
}

/** An id in the address (?structureId=3) is always text, so it is checked and made a number here. */
function parseQueryId(value: unknown, field: string): number {
  const id = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!isPositiveInt(id)) throw new ValidationError(`${field} must be a positive integer`);
  return id;
}

export class NodeCreationController extends BaseController {

  constructor(private readonly service: NodeCreationService) {
    super();
  }

  /** GET /api/nodes/types */
  listTypes = async (_req: Request, res: Response): Promise<void> => {
    try {
      this.success(res, await this.service.listTypes());
    } catch (err: unknown) {
      this.handleError(res, err);
    }
  };

  /** GET /api/nodes/allowed-types?structureId=3&parentId=12   (no parentId = the top of the tree) */
  findAllowedTypes = async (req: Request, res: Response): Promise<void> => {
    try {
      const structureId = parseQueryId(req.query.structureId, "structureId");
      const parentId = req.query.parentId === undefined ? null : parseQueryId(req.query.parentId, "parentId");
      this.success(res, await this.service.findAllowedTypes(structureId, parentId));
    } catch (err: unknown) {
      this.handleError(res, err);
    }
  };

  /** POST /api/nodes */
  createNode = async (req: Request, res: Response): Promise<void> => {
    try {
      const input = parseCreateNodeBody(req.body, req.user?.id ?? null);
      const node = await this.service.createNode(input);
      res.status(201);
      this.success(res, node, "Node created successfully");
    } catch (err: unknown) {
      this.handleError(res, err);
    }
  };
}
