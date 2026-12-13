import { ValidationError } from "../services/errorService";
import type { StructureFieldInput } from "../types/structureDetails.types";
import { isPositiveInt } from "./requestParsers";

/**
 * Format checks for the parts of the structure page that are sent when a structure is created
 * (F1.1.1) or edited (F1.1.2). Rules that need the database (does the field exist, is the
 * previous version valid) are checked by the services.
 */

export function parseBoolean(v: unknown, field: string): boolean {
    if (typeof v !== "boolean") throw new ValidationError(`${field} must be true or false`);
    return v;
}

/** Föregående version: a structure id, or null for none. */
export function parsePreviousStructureId(v: unknown): number | null {
    if (v !== null && !isPositiveInt(v)) {
        throw new ValidationError("previousStructureId must be a positive integer or null");
    }
    return v as number | null;
}

/** The rows of the Beskrivningsfält table: [{ key, value, isOwn?, publishedText? }]. */
export function parseStructureFields(v: unknown): StructureFieldInput[] {
    if (!Array.isArray(v)) throw new ValidationError("fields must be a list");
    const seen = new Set<string>();

    return v.map((item: unknown, i: number): StructureFieldInput => {
        const f = (item ?? {}) as Record<string, unknown>;
        if (typeof f.key !== "string" || f.key.trim() === "") throw new ValidationError(`fields[${i}].key is required`);
        const key = f.key.trim();
        if (seen.has(key)) throw new ValidationError(`fields contains '${key}' twice`);
        seen.add(key);

        if (f.value !== undefined && f.value !== null && typeof f.value !== "string") {
            throw new ValidationError(`fields[${i}].value must be text or null`);
        }
        if (f.isOwn !== undefined && f.isOwn !== null && typeof f.isOwn !== "boolean") {
            throw new ValidationError(`fields[${i}].isOwn must be true or false`);
        }
        if (f.publishedText !== undefined && f.publishedText !== null && typeof f.publishedText !== "string") {
            throw new ValidationError(`fields[${i}].publishedText must be text or null`);
        }
        return {
            key,
            value: f.value as string | null | undefined,
            isOwn: f.isOwn as boolean | null | undefined,
            publishedText: f.publishedText as string | null | undefined,
        };
    });
}
