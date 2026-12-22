import { ValidationError } from "../helper/errors";
import type { FormField, FormFieldValue, PropertyScalar, PropertyValueInput } from "../types/node.properties.types";

/**
 * How one value of a field is checked and stored, and read back. Shared by the node form
 * (NodePropertyService) and the archive creator form. The four value columns are the same in
 * node_property_values and archive_creator_property_values (migration 014), so a field behaves
 * the same on both.
 */

/** What the helper needs to know about a field. PropertyDefinition and ArchiveCreatorField both fit. */
export interface ValueFieldDefinition {
    key: string;
    dataType: FormField["dataType"];
    hasOwnPublished?: boolean | number | null;
}

/** What the helper needs to know about a stored row, from either values table. */
export interface StoredValueRow {
    valueText?: string | null;
    valueNumber?: number | string | null;
    valueDate?: Date | string | null;
    valueBoolean?: boolean | number | null;
    valueOrder?: number | null;
    isOwn?: boolean | number | null;
    publishedText?: string | null;
}

export interface StoredValue {
    valueText: string | null;
    valueNumber: number | null;
    valueDate: string | null;
    valueBoolean: boolean | null;
}

export const EMPTY: StoredValue = { valueText: null, valueNumber: null, valueDate: null, valueBoolean: null };

export function isEmpty(value: PropertyScalar | undefined): boolean {
    return value === null || value === undefined || (typeof value === "string" && value.trim() === "");
}

/** A date (or date string) as YYYY-MM-DD. */
export function toDateString(d: unknown): string | null {
    if (!d) return null;
    return d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
}

/**
 * Eget (checkbox) and Publicerad (text box) exist only on fields with hasOwnPublished.
 * What "Eget" means is not known yet, so it is stored as given and nothing depends on it.
 */
export function checkOwnPublished(
    def: ValueFieldDefinition,
    input: PropertyValueInput,
): { isOwn: boolean | null; publishedText: string | null } {
    const hasOwn = input.isOwn !== null && input.isOwn !== undefined;
    const published = typeof input.publishedText === "string" ? input.publishedText.trim() : "";

    if ((hasOwn || published !== "") && !def.hasOwnPublished) {
        throw new ValidationError(`Field '${def.key}' has no Eget/Publicerad columns`);
    }
    if (hasOwn && typeof input.isOwn !== "boolean") {
        throw new ValidationError(`Field '${def.key}': isOwn must be true or false`);
    }
    if (input.publishedText !== null && input.publishedText !== undefined && typeof input.publishedText !== "string") {
        throw new ValidationError(`Field '${def.key}': publishedText must be text`);
    }
    return { isOwn: hasOwn ? (input.isOwn as boolean) : null, publishedText: published === "" ? null : published };
}

/** Checks the value against the data type and puts it in the one column that type uses. */
export function coerce(def: ValueFieldDefinition, raw: PropertyScalar, allowed: string[]): StoredValue {
    const bad = (what: string) => new ValidationError(`Field '${def.key}' must be ${what}`);

    switch (def.dataType) {
        case "text":
        case "longtext":
            return { ...EMPTY, valueText: String(raw).trim() };

        case "url": {
            const text = String(raw).trim();
            if (!/^https?:\/\/\S+$/i.test(text)) throw bad("a web address starting with http:// or https://");
            return { ...EMPTY, valueText: text };
        }

        case "enum": {
            // the database cannot check enum values (migration 009), so the service does
            const text = String(raw).trim();
            if (!allowed.includes(text)) throw bad(`one of: ${allowed.join(", ") || "(no choices defined)"}`);
            return { ...EMPTY, valueText: text };
        }

        case "number": {
            const n = typeof raw === "number" ? raw : Number(String(raw).replace(",", "."));
            if (!Number.isFinite(n)) throw bad("a number");
            return { ...EMPTY, valueNumber: n };
        }

        case "integer": {
            // heltal (migration 013): stored in value_number like decimals, but must be whole
            const n = typeof raw === "number" ? raw : Number(String(raw).trim());
            if (!Number.isSafeInteger(n)) throw bad("a whole number");
            return { ...EMPTY, valueNumber: n };
        }

        case "date": {
            const text = String(raw).trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw bad("a date as YYYY-MM-DD");
            const parsed = new Date(`${text}T00:00:00.000Z`);
            if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
                throw bad("a date as YYYY-MM-DD");
            }
            return { ...EMPTY, valueDate: text };
        }

        case "boolean": {
            if (typeof raw === "boolean") return { ...EMPTY, valueBoolean: raw };
            if (raw === "true" || raw === "false") return { ...EMPTY, valueBoolean: raw === "true" };
            throw bad("true or false");
        }
    }
}

/** The reverse: the value of the one column the data type uses. */
export function readValue(def: ValueFieldDefinition, row: StoredValueRow): PropertyScalar {
    switch (def.dataType) {
        case "number":
        case "integer":
            return row.valueNumber === null || row.valueNumber === undefined ? null : Number(row.valueNumber);
        case "date":
            return toDateString(row.valueDate);
        case "boolean":
            return row.valueBoolean === null || row.valueBoolean === undefined ? null : !!row.valueBoolean;
        default:
            return row.valueText ?? null;
    }
}

/** A stored row as the form shows it. */
export function toFormValue(def: ValueFieldDefinition, row: StoredValueRow): FormFieldValue {
    return {
        rowIndex: row.valueOrder ?? 0,
        value: readValue(def, row),
        isOwn: row.isOwn === null || row.isOwn === undefined ? null : !!row.isOwn,
        publishedText: row.publishedText ?? null,
    };
}
