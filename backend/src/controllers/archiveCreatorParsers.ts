import { ValidationError } from "../helper/errors";
import type {
    ArchiveCreatorInput,
    CreateArchiveCreatorInput,
    DeleteArchiveCreatorRequest
} from "../types/archiveCreator.types";
import type { PropertyValueInput } from "../types/node.properties.types";
import { isPositiveInt, optionalString } from "./requestParsers";
import { parseBoolean } from "./structureFieldParsers";

/**
 * Format checks for the body of the archive creator endpoints (create, edit). Rules that need the
 * database (does the parent exist, does the field exist, is the value right for the field's data
 * type) are checked by ArchiveCreatorService.
 *
 * What the page may send (document "Flikar på ArkivBildare"):
 *   create  only the necessary: name (required), parentId, startYear, endYear, organisationskod.
 *           The backend sets the rest itself: not published, not under work, type corporate.
 *   edit    the columns and the fields shown on the tabs: name, isUnderWork, parentId,
 *           startYear, endYear, description, fields. Not isPublished: that is PATCH /:id/publish.
 *   Never sent by the page: creatorType (always corporate) and externalId (only the import uses it).
 *   They are not read here, so a body that contains them does not change them.
 */

const has = (b: Record<string, unknown>, key: string): boolean => b[key] !== undefined;

/** A year (Verksamhetstid) or null. */
function parseYear(v: unknown, field: string): number | null {
    if (v === null) return null;
    if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 9999) {
        throw new ValidationError(`${field} must be a year between 1 and 9999, or null`);
    }
    return v as number;
}

/** The values of the fields: [{ key, value, rowIndex?, isOwn?, publishedText? }], as in the node form. */
function parseFields(v: unknown): PropertyValueInput[] {
    if (!Array.isArray(v)) throw new ValidationError("fields must be a list");
    return v.map((item: unknown, i: number): PropertyValueInput => {
        const f = (item ?? {}) as Record<string, unknown>;
        if (typeof f.key !== "string" || f.key.trim() === "") throw new ValidationError(`fields[${i}].key is required`);
        if (f.value !== undefined && f.value !== null
            && typeof f.value !== "string" && typeof f.value !== "number" && typeof f.value !== "boolean") {
            throw new ValidationError(`fields[${i}].value must be text, a number, true/false or null`);
        }
        if (f.rowIndex !== undefined && (!Number.isInteger(f.rowIndex) || (f.rowIndex as number) < 0)) {
            throw new ValidationError(`fields[${i}].rowIndex must be 0 or higher`);
        }
        if (f.isOwn !== undefined && f.isOwn !== null && typeof f.isOwn !== "boolean") {
            throw new ValidationError(`fields[${i}].isOwn must be true or false`);
        }
        if (f.publishedText !== undefined && f.publishedText !== null && typeof f.publishedText !== "string") {
            throw new ValidationError(`fields[${i}].publishedText must be text or null`);
        }
        return {
            key: f.key.trim(),
            value: (f.value ?? null) as PropertyValueInput["value"],
            rowIndex: f.rowIndex as number | undefined,
            isOwn: f.isOwn as boolean | null | undefined,
            publishedText: f.publishedText as string | null | undefined,
        };
    });
}

/**
 * The parts of the arkivbildare page that are sent in. Only the keys that are present end up in
 * the result, so an edit can tell "not sent" from "cleared" (null).
 */
export function parseArchiveCreatorInput(body: unknown): ArchiveCreatorInput {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
        throw new ValidationError("Archive creator data is required");
    }
    const b = body as Record<string, unknown>;
    const input: ArchiveCreatorInput = {};

    if (has(b, "name")) {
        if (typeof b.name !== "string" || b.name.trim() === "") throw new ValidationError("name cannot be empty");
        if (b.name.trim().length > 500) throw new ValidationError("name must be at most 500 characters");
        input.name = b.name;
    }
    if (has(b, "isPublished")) {
        throw new ValidationError("isPublished: Use PATCH /api/archive-creators/:id/publish to change Publicerad");
    }
    if (has(b, "isUnderWork")) input.isUnderWork = parseBoolean(b.isUnderWork, "isUnderWork");
    if (has(b, "parentId")) {
        if (b.parentId !== null && !isPositiveInt(b.parentId)) {
            throw new ValidationError("parentId must be a positive integer or null");
        }
        input.parentId = b.parentId as number | null;
    }
    if (has(b, "startYear")) input.startYear = parseYear(b.startYear, "startYear");
    if (has(b, "endYear")) input.endYear = parseYear(b.endYear, "endYear");
    if (has(b, "description")) input.description = optionalString(b.description, "description", 100000);
    if (b.fields !== undefined && b.fields !== null) input.fields = parseFields(b.fields);

    return input;
}

/**
 * Create: only the necessary. The name is required; parentId, startYear, endYear and organisationskod
 * are optional. Everything else is filled in on the creator's own page (PATCH), and the backend sets
 * isPublished = false, isUnderWork = false and creatorType = corporate.
 * Organisationskod is a field, not a column: it is handed on as the field 'organisationskod'.
 */
export function parseCreateArchiveCreatorBody(body: unknown): CreateArchiveCreatorInput {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
        throw new ValidationError("Archive creator data is required");
    }
    const b = body as Record<string, unknown>;

    const input = parseArchiveCreatorInput({
        name: b.name, parentId: b.parentId, startYear: b.startYear, endYear: b.endYear,
    });
    if (input.name === undefined) throw new ValidationError("name is required");

    if (b.organisationskod !== undefined && b.organisationskod !== null) {
        const code = optionalString(b.organisationskod, "organisationskod", 255);
        if (code !== null) input.fields = [{ key: "organisationskod", value: code }];
    }
    return input as CreateArchiveCreatorInput;
}

/** Edit: the same, but something has to be sent. */
export function parseEditArchiveCreatorBody(body: unknown): ArchiveCreatorInput {
    const input = parseArchiveCreatorInput(body);
    const touchesSomething = Object.entries(input).some(([key, value]) =>
        key === "fields" ? (value as unknown[]).length > 0 : value !== undefined);
    if (!touchesSomething) throw new ValidationError("Nothing to update");
    return input;
}

export function parseArchiveCreatorId(raw: unknown): number {
    const id = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!isPositiveInt(id)) throw new ValidationError("A valid archive creator id is required");
    return id;
}

/**
 * DELETE /api/archive-creators/:id/delete?confirm=true – the id, and the user's confirmation. Only
 * the exact text "true" counts as a confirmation: a missing or any other value is "not confirmed",
 * and the service then refuses to delete. The user id comes from the login, never from the request.
 */
export function parseDeleteArchiveCreatorRequest(
    rawId: unknown,
    rawConfirm: unknown,
    userId: number | null,
): DeleteArchiveCreatorRequest {
    return {
        archiveCreatorId: parseArchiveCreatorId(rawId),
        confirmed: rawConfirm === "true",
        deletedBy: userId,
    };
}

