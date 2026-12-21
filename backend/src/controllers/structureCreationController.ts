import type { Request, Response } from "express";
import { BaseController } from "./baseController";
import { StructureCreationService } from "../services/structureCreatorService";
import { ValidationError } from "../services/errorService";
import type { CreateStructureRequest } from "../types/structureCreation.types";
import { UnitOfWork } from "../config/db";
import { parseBoolean, parsePreviousStructureId, parseStructureFields } from "./structureFieldParsers";

const isPositiveInt = (v: unknown) => Number.isInteger(v) && (v as number) > 0;

function validateBody(body: unknown): void {
  const b = (body ?? {}) as Record<string, any>;
  if (!b.structure || typeof b.structure !== "object") {
    throw new ValidationError("Structure data is required.");
  }
  const s = b.structure;
  // Which types can be created, and which need an arkivbildare, is checked in the service.
  if (typeof s.structureType !== "string" || s.structureType.trim() === "") {
    throw new ValidationError("structureType is required.");
  }
  // The code is optional: without it the service makes one from the name.
  if (s.code !== undefined && s.code !== null) {
    if (typeof s.code !== "string") throw new ValidationError("Structure code must be text.");
    if (s.code.trim().length > 50) throw new ValidationError("Structure code must be at most 50 characters.");
  }
  if (typeof s.name !== "string" || s.name.trim() === "") throw new ValidationError("Structure name is required.");
  if (s.name.trim().length > 255) throw new ValidationError("Structure name must be at most 255 characters.");

  // Allmänt and Beskrivning tabs (all optional)
  if (s.previousStructureId !== undefined) parsePreviousStructureId(s.previousStructureId);
  if (s.isUnderWork !== undefined) parseBoolean(s.isUnderWork, "structure.isUnderWork");
  if (s.isListedInNavigator !== undefined) parseBoolean(s.isListedInNavigator, "structure.isListedInNavigator");
  if (s.fields !== undefined && s.fields !== null) parseStructureFields(s.fields);

  if (b.archiveCreatorId !== undefined && b.archiveCreatorId !== null && !isPositiveInt(b.archiveCreatorId)) {
    throw new ValidationError("archiveCreatorId must be a positive integer.");
  }
}

export class StructureCreationController extends BaseController {
  constructor(private readonly structureCreationService: StructureCreationService) {
    super();
  }

  /** POST /api/structures/create */
  create = async (req: Request, res: Response): Promise<void> => {
    try {
      validateBody(req.body);
      const body = req.body as CreateStructureRequest;

      // createdBy comes from the logged-in user, never from the body.
      const request: CreateStructureRequest = { ...body, createdBy: req.user?.id ?? null };

      const result = await this.structureCreationService.create(request);
      res.status(201);
      this.success(res, result, "Structure created successfully.");
    } catch (err: unknown) {
      this.handleError(res, err);
    }
  };
}