import type { Request, Response } from "express";
import { BaseController } from "./baseController";
import { StructureEditService } from "../services/structureEditService";
import { StructureUnitsService } from "../services/structureUnitsService";
import { ValidationError } from "../services/errorService";
import type { EditStructureRequest } from "../types/structureDetails.types";
import { isPositiveInt, optionalDate, optionalString } from "./requestParsers";
import { parseBoolean, parsePreviousStructureId, parseStructureFields } from "./structureFieldParsers";

const has = (b: Record<string, unknown>, key: string): boolean => b[key] !== undefined;

/** Fields a structure has but that this endpoint does not change, and where to do it instead. */
const LOCKED_FIELDS: Record<string, string> = {
    structureType: "The structure type cannot be changed",
    isPublished: "Use PUT /api/structures/:id/publish to change Publicerad",
    archives: "Arkivbildare cannot be changed here",
};

/** A text field that cannot be cleared (code, name). */
function requiredString(v: unknown, field: string, max: number): string {
    if (typeof v !== "string" || v.trim() === "") throw new ValidationError(`${field} cannot be empty`);
    if (v.trim().length > max) throw new ValidationError(`${field} must be at most ${max} characters`);
    return v.trim();
}

export function parseStructureId(raw: unknown): number {
    const id = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!isPositiveInt(id)) throw new ValidationError("A valid structure id is required");
    return id;
}

/**
 * Validates the route parameter and the body of PATCH /api/structures/:id and returns a typed
 * request. Throws ValidationError. updatedBy is taken from the logged-in user only.
 */
export function parseEditStructureBody(rawId: unknown, body: unknown, userId: number | null): EditStructureRequest {
    const request: EditStructureRequest = { structureId: parseStructureId(rawId), updatedBy: userId };
    const b = (body ?? {}) as Record<string, unknown>;

    for (const [field, message] of Object.entries(LOCKED_FIELDS)) {
        if (has(b, field)) throw new ValidationError(`${field}: ${message}`);
    }

    if (has(b, "code")) request.code = requiredString(b.code, "code", 50);
    if (has(b, "name")) request.name = requiredString(b.name, "name", 255);
    if (has(b, "description")) request.description = optionalString(b.description, "description", 10000);
    if (has(b, "version")) request.version = optionalString(b.version, "version", 50);
    if (has(b, "agencyCode")) request.agencyCode = optionalString(b.agencyCode, "agencyCode", 50);
    if (has(b, "agencyName")) request.agencyName = optionalString(b.agencyName, "agencyName", 255);
    if (has(b, "license")) request.license = optionalString(b.license, "license", 100);
    if (has(b, "externalId")) request.externalId = optionalString(b.externalId, "externalId", 255);
    if (has(b, "validFrom")) request.validFrom = optionalDate(b.validFrom, "validFrom");
    if (has(b, "validTo")) request.validTo = optionalDate(b.validTo, "validTo");
    if (request.validFrom && request.validTo && request.validFrom > request.validTo) {
        throw new ValidationError("validFrom must be before validTo");
    }

    if (has(b, "languageCode")) {
        // ISO 639-2 (three letters, e.g. 'swe'); the column cannot be empty.
        if (typeof b.languageCode !== "string" || !/^[A-Za-z]{3}$/.test(b.languageCode.trim())) {
            throw new ValidationError("languageCode must be three letters, e.g. 'swe'");
        }
        request.languageCode = b.languageCode.trim().toLowerCase();
    }

    if (has(b, "previousStructureId")) request.previousStructureId = parsePreviousStructureId(b.previousStructureId);
    if (has(b, "isUnderWork")) request.isUnderWork = parseBoolean(b.isUnderWork, "isUnderWork");
    if (has(b, "isListedInNavigator")) {
        request.isListedInNavigator = parseBoolean(b.isListedInNavigator, "isListedInNavigator");
    }
    if (b.fields !== undefined && b.fields !== null) request.fields = parseStructureFields(b.fields);

    const touchesSomething = [
        "code", "name", "description", "version", "agencyCode", "agencyName", "license", "externalId",
        "validFrom", "validTo", "languageCode", "previousStructureId", "isUnderWork", "isListedInNavigator",
    ].some((k) => has(b, k)) || (request.fields?.length ?? 0) > 0;
    if (!touchesSomething) throw new ValidationError("Nothing to update");

    return request;
}

/** The Allmänt, Beskrivning and Strukturenheter tabs of one structure. */
export class StructureEditController extends BaseController {
    constructor( private readonly details: StructureEditService,
        private readonly units: StructureUnitsService,
    ) {
        super();
    }

    /** GET /api/structures/:id – Allmänt and Beskrivning, fills the form. */
    getDetails = async (req: Request, res: Response): Promise<void> => {
        try {
            this.success(res, await this.details.getDetails(parseStructureId(req.params.id)));
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };

    /**
     * PATCH /api/structures/:id   (F1.1.2)
     * body: { code?, name?, description?, version?, validFrom?, validTo?, agencyCode?, agencyName?,
     *         languageCode?, license?, externalId?, previousStructureId?, isUnderWork?,
     *         isListedInNavigator?, fields?: [ { key, value, isOwn?, publishedText? } ] }
     * Answers with the updated structure (same shape as GET /api/structures/:id).
     */
    edit = async (req: Request, res: Response): Promise<void> => {
        try {
            const input = parseEditStructureBody(req.params.id, req.body, req.user?.id ?? null);
            this.success(res, await this.details.edit(input), "Structure updated");
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };

    /**
     * GET /api/structures/:id/units
     * Returns all structure units in tree order.
     */
    getUnits = async (req: Request, res: Response): Promise<void> => {
        try {
            const structureId = parseStructureId(req.params.id);

            this.success(
                res,
                await this.units.list(structureId)
            );
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };
}
