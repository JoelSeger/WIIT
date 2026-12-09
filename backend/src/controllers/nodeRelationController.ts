import type { Request, Response } from "express";
import { BaseController } from "./baseController";
import { NodeRelationService } from "../services/nodeRelationService";
import { ValidationError } from "../services/errorService";
import { isPositiveInt, optionalDate, optionalString } from "./requestParsers";
import type { CreateRelationRequest } from "../types/nodeRelation.types";

/** Validates the body of POST /api/nodes/:id/relations. Throws ValidationError. */
export function parseCreateRelationBody(fromNodeId: number, body: unknown, userId: number | null): CreateRelationRequest {
  const b = (body ?? {}) as Record<string, unknown>;

  if (typeof b.relationTypeCode !== "string" || b.relationTypeCode.trim() === "") {
    throw new ValidationError("relationTypeCode is required");
  }
  if (!isPositiveInt(b.toNodeId)) throw new ValidationError("toNodeId must be a positive integer");

  const validFrom = optionalDate(b.validFrom, "validFrom");
  const validTo = optionalDate(b.validTo, "validTo");
  if (validFrom && validTo && validFrom > validTo) {
    throw new ValidationError("validFrom must be before validTo");
  }

  return {
    fromNodeId,
    relationTypeCode: b.relationTypeCode.trim(),
    toNodeId: b.toNodeId,
    note: optionalString(b.note, "note", 10000),
    validFrom,
    validTo,
    createdBy: userId,
  };
}

/** :relationId in DELETE /api/nodes/:id/relations/:relationId */
function relationId(req: Request): number {
  const id = Number(req.params.relationId);
  if (!isPositiveInt(id)) throw new ValidationError("A valid relation id is required");
  return id;
}

export class NodeRelationController extends BaseController {
  constructor(private readonly service: NodeRelationService) {
    super();
  }

  /** GET /api/nodes/:id/relations  – the router picks publicOnly from the role, as for the tree */
  list = (publicOnly: boolean) => async (req: Request, res: Response): Promise<void> => {
    try {
      this.success(res, await this.service.listForNode(this.nodeId(req), publicOnly));
    } catch (err: unknown) {
      this.handleError(res, err);
    }
  };

  /** POST /api/nodes/:id/relations */
  create = async (req: Request, res: Response): Promise<void> => {
    try {
      const input = parseCreateRelationBody(this.nodeId(req), req.body, req.user?.id ?? null);
      const relation = await this.service.createRelation(input);
      res.status(201);
      this.success(res, relation, "Relation created");
    } catch (err: unknown) {
      this.handleError(res, err);
    }
  };

  /** DELETE /api/nodes/:id/relations/:relationId */
  remove = async (req: Request, res: Response): Promise<void> => {
    try {
      const removed = await this.service.removeRelation({
        nodeId: this.nodeId(req),
        relationId: relationId(req),
        removedBy: req.user?.id ?? null,
      });
      this.success(res, removed, "Relation removed");
    } catch (err: unknown) {
      this.handleError(res, err);
    }
  };
}
