import { NotFoundError, ValidationError } from "../helper/errors";
import type { Structure } from "../models/structure/structure";
import type { StructureFieldDefinition, StructureFieldValue } from "../models/structure/structureTabData";
import type { StructureFieldInput } from "../types/structureDetails.types";

/**
 * Rules for the parts of the structure page that are shared by creating (F1.1.1) and
 * editing (F1.1.2) a structure. No database access besides the lookup passed in.
 */

const URL = /^https?:\/\/\S+$/i;
const MAX_LENGTH = { text: 1000, longtext: 10000, url: 2000, date: 10 } as const;

/**
 * Checks the Beskrivningsfält rows of a request against the fields the kind of structure has
 * and returns what is to be stored. A row with nothing in it comes back empty, which means
 * "remove this field".
 */
export function validateFieldInputs(
    definitions: StructureFieldDefinition[],
    inputs: StructureFieldInput[],
): StructureFieldValue[] {
    const byKey = new Map(definitions.map((d) => [d.key, d]));
    const seen = new Set<string>();

    return inputs.map((input) => {
        const def = byKey.get(input.key);
        if (!def) throw new ValidationError(`Field '${input.key}' does not exist for this kind of structure`);
        if (seen.has(input.key)) throw new ValidationError(`Field '${input.key}' was sent twice`);
        seen.add(input.key);

        const value = cleanText(input.value);
        const publishedText = cleanText(input.publishedText);
        const isOwn = input.isOwn === undefined ? null : input.isOwn;

        if ((isOwn !== null || publishedText !== null) && !def.hasOwnPublished) {
            throw new ValidationError(`Field '${def.label}' has no Eget/Publicerad columns`);
        }
        if (value !== null) checkValue(def, value);
        if (publishedText !== null && publishedText.length > MAX_LENGTH.longtext) {
            throw new ValidationError(`Publicerad text of '${def.label}' is too long`);
        }

        // An unchecked Eget with nothing else is "not filled in", the same as an empty row.
        const nothingElse = value === null && publishedText === null;
        return { key: def.key, value, isOwn: isOwn === false && nothingElse ? null : isOwn, publishedText };
    });
}

function cleanText(v: string | null | undefined): string | null {
    if (v === undefined || v === null) return null;
    const t = v.trim();
    return t === "" ? null : t;
}

function checkValue(def: StructureFieldDefinition, value: string): void {
    if (value.length > MAX_LENGTH[def.dataType]) {
        throw new ValidationError(`Field '${def.label}' must be at most ${MAX_LENGTH[def.dataType]} characters`);
    }
    if (def.dataType === "date" && !isValidIsoDate(value)) {
        throw new ValidationError(`Field '${def.label}' must be a date as YYYY-MM-DD`);
    }
    if (def.dataType === "url" && !URL.test(value)) {
        throw new ValidationError(`Field '${def.label}' must be a web address starting with http:// or https://`);
    }
}

/**
 * True only for a real calendar date written as YYYY-MM-DD.
 * Date.parse is not enough: it accepts "2026-02-31" and rolls it over to 3 March.
 * Here the date is built and written back, so a rolled-over date does not match the input.
 */
export function isValidIsoDate(text: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
    const parsed = new Date(`${text}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
}

/** The part of the structure repository that the previous version check needs. */
export interface StructureLookup {
    findById(id: number): Promise<Structure | undefined>;
}

/**
 * Föregående version: another structure of the same type, and the chain of versions must not
 * lead back to this structure (A replaces B replaces A would never end).
 * selfId is null when the structure is being created, so it cannot be part of a chain yet.
 */
export async function assertValidPreviousVersion(
    structures: StructureLookup,
    selfId: number | null,
    structureType: string,
    previousId: number,
): Promise<void> {
    if (selfId !== null && previousId === selfId) {
        throw new ValidationError("A structure cannot be its own previous version");
    }

    const previous = await structures.findById(previousId);
    if (!previous) throw new NotFoundError(`Previous version ${previousId} was not found`);
    if (previous.structureType !== structureType) {
        throw new ValidationError("The previous version must be a structure of the same type");
    }

    const seen = new Set<number>([previous.id]);
    let current: Structure | undefined = previous;
    while (current?.previousStructureId) {
        if (selfId !== null && current.previousStructureId === selfId) {
            throw new ValidationError("That structure is already a later version of this one");
        }
        if (seen.has(current.previousStructureId)) break; // a loop that does not include this structure
        seen.add(current.previousStructureId);
        current = await structures.findById(current.previousStructureId);
    }
}
