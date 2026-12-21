import type { Request, Response } from "express";
import { BaseController } from "./baseController";
import { StructureDeleteService } from "../services/structureDeleteService";
import { ValidationError } from "../services/errorService";
import { isPositiveInt } from "./requestParsers";
import type { DeleteStructureRequest } from "../types/structureDelete.types";

/**
 * Validates DELETE /api/structures/:id?confirm=true. Throws ValidationError.
 * confirm=true is what the frontend sends after the user has answered yes (F1.1.4).
 */
export function parseDeleteStructureRequest(
    rawId: unknown,
    confirm: unknown,
    userId: number | null,
): DeleteStructureRequest {
    const structureId = typeof rawId === "string" && /^\d+$/.test(rawId) ? Number(rawId) : NaN;
    if (!isPositiveInt(structureId)) throw new ValidationError("A valid structure id is required");
    if (confirm !== "true") {
        throw new ValidationError("Deleting a structure must be confirmed (confirm=true)");
    }
    return { structureId, deletedBy: userId };
}

export class StructureDeleteController extends BaseController {

    constructor(private readonly service: StructureDeleteService) {
        super();
    }

    /** DELETE /api/structures/:id?confirm=true   (F1.1.4) – only a structure without nodes. */
    deleteStructure = async (req: Request, res: Response): Promise<void> => {
        try {
            const input = parseDeleteStructureRequest(req.params.id, req.query.confirm, req.user?.id ?? null);
            this.success(res, await this.service.deleteStructure(input), "Structure deleted");
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };
}