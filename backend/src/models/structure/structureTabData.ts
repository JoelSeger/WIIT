/**
 * The parts of the Klara structure page that the database cannot store yet:
 *   Allmänt:     "Under arbete" and "Listas i navigatorn"
 *   Beskrivning: the Beskrivningsfält table (Beslut om fastställande, … datum, … länk)
 *                with the columns Värde | Eget | Publicerad
 *
 * Everything else on the page (Namn, Version, Giltig fr o m / t o m, Föregående version,
 * Beskrivning) already has a column in `structures`.
 *
 * The code only talks to the StructureExtrasStore interface. Today it is answered by an
 * in-memory store (repos/structureTabRepository.ts). When the database has the columns and
 * tables, the same interface is answered by repos/dbStructureExtrasRepository.ts and nothing
 * else changes. See handoff/README.md.
 */

export type StructureFieldDataType = "text" | "longtext" | "url" | "date";

/**
 * The tabs of the Klara structure page that show fields. The values are also the names of the
 * tabs in the answer of GET /api/structures/:id (StructureDetails.allmant / .beskrivning).
 * Strukturenheter is not here: it lists nodes (GET /api/structures/:id/units), not fields.
 * To give Referenser fields, add "referenser" here and a matching tab in StructureDetails.
 */
export type StructureTabKey = "allmant" | "beskrivning";

/** One row of the Beskrivningsfält table that a kind of structure has. */
export interface StructureFieldDefinition {
    key: string;
    label: string;
    dataType: StructureFieldDataType;
    /** The tab of the page this field is shown on. */
    tab: StructureTabKey;
    /** The Eget checkbox and the Publicerad column exist for this field. */
    hasOwnPublished: boolean;
    sortOrder: number;
}

/** The stored state of one field. All three parts empty = nothing is stored for it. */
export interface StructureFieldValue {
    key: string;
    value: string | null;
    isOwn: boolean | null;
    publishedText: string | null;
}

export interface StructureExtras {
    isUnderWork: boolean;
    isListedInNavigator: boolean;
    fields: StructureFieldValue[];
}

/** What a save changes. Left out = not touched. A field with nothing in it is removed. */
export interface StructureExtrasPatch {
    isUnderWork?: boolean;
    isListedInNavigator?: boolean;
    fields?: StructureFieldValue[];
}

/** What a structure that has never been given extras looks like (the defaults of the page). */
export const DEFAULT_STRUCTURE_EXTRAS: Readonly<StructureExtras> = {
    isUnderWork: false,
    isListedInNavigator: true,
    fields: [],
};

export const isEmptyFieldValue = (f: StructureFieldValue): boolean =>
    f.value === null && f.isOwn === null && f.publishedText === null;

export interface StructureExtrasStore {
    /** false = lost when the server restarts. Shown in the API answer so nobody is surprised. */
    readonly persistent: boolean;
    /** The Beskrivningsfält a kind of structure has, in table order. */
    findDefinitions(structureType: string): Promise<StructureFieldDefinition[]>;
    /** What is stored for one structure; the defaults if nothing is. */
    find(structureId: number): Promise<StructureExtras>;
    save(structureId: number, patch: StructureExtrasPatch, userId: number | null): Promise<void>;
}