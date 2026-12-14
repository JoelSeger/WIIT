import type { StructureFieldDataType } from "../models/structure/structureTabData";

/** One row of the Beskrivningsfält table as it is sent in (create and edit). */
export interface StructureFieldInput {
    key: string;
    /** null clears the value. */
    value?: string | null;
    /** Eget checkbox. */
    isOwn?: boolean | null;
    /** Publicerad text. */
    publishedText?: string | null;
}

/**
 * F1.1.2 – edit a structure. Partial update: a field that is left out is not touched.
 * For the nullable fields, null clears the value. code, name and languageCode cannot be cleared.
 *
 * Not editable here: structureType (every node of the structure depends on it), Publicerad
 * (PUT /api/structures/:id/publish flips it for the structure and all its nodes) and
 * Arkivbildare (it follows from the archive the structure is linked to).
 */
export interface EditStructureRequest {
    structureId: number;
    code?: string;
    name?: string;
    description?: string | null;
    version?: string | null;
    validFrom?: string | null;
    validTo?: string | null;
    agencyCode?: string | null;
    agencyName?: string | null;
    languageCode?: string;
    license?: string | null;
    externalId?: string | null;
    /** Föregående version. null = none. */
    previousStructureId?: number | null;
    isUnderWork?: boolean;
    isListedInNavigator?: boolean;
    /** Rows of the Beskrivningsfält table. Only the fields sent are changed. */
    fields?: StructureFieldInput[];
    /** Taken from the logged-in user by the controller – never from the request body. */
    updatedBy: number | null;
}

export interface StructureFieldDto {
    key: string;
    label: string;
    dataType: StructureFieldDataType;
    hasOwnPublished: boolean;
    value: string | null;
    isOwn: boolean | null;
    publishedText: string | null;
}

/** "Arkivbildare" of the Allmänt tab: the archive the structure is linked to and its creator. */
export interface StructureArchiveInfo {
    archiveId: number;
    archiveName: string;
    creatorId: number | null;
    creatorName: string | null;
}

/** The Allmänt tab. Dates as YYYY-MM-DD. */
export interface StructureGeneralTab {
    /** Namn */
    name: string;
    version: string | null;
    /** Publicerad (changed with PUT /api/structures/:id/publish, not with PATCH). */
    isPublished: boolean;
    isUnderWork: boolean;
    isListedInNavigator: boolean;
    /** Föregående version */
    previousStructure: { id: number; name: string; version: string | null } | null;
    /** Arkivbildare (migration 017). null for a Förvaring. */
    archiveCreator: { id: number; name: string } | null;
    /** The arkiv of an arkivschema (GV, LS). Empty for klassificering and Förvaring. */
    archives: StructureArchiveInfo[];
    // Control if the dates shown in Klara are related to structure or the archive creator?
    validFrom: string | null;
    validTo: string | null;
    /** The fields of the kind of structure that belong to this tab (none yet). */
    fields: StructureFieldDto[];
}

/** The Beskrivning tab: the free text and the Beskrivningsfält table. */
export interface StructureDescriptionTab {
    description: string | null;
    fields: StructureFieldDto[];
}

/** The Strukturenheter tab: the nodes of the structure. Only the count is here, the rows are at /units. */
export interface StructureUnitsTab {
    /** The number of nodes in the structure (the number in the corner of Klara's table). */
    total: number;
}

/** Data of the structure that is not on any of the tabs. */
export interface StructureMetadata {
    agencyCode: string | null;
    agencyName: string | null;
    languageCode: string;
    license: string | null;
    externalId: string | null;
    updatedAt: Date | null;
    updatedBy: number | null;
}

/**
 * What GET /api/structures/:id and PATCH /api/structures/:id answer with, grouped by the tab of
 * the Klara page the data is shown on. The names of the tabs are StructureTabKey (allmant,
 * beskrivning, strukturenheter). The rows of the Strukturenheter table are not in this answer
 * (a structure can have thousands of nodes): they are read with GET /api/structures/:id/units.
 * The request to PATCH is flat (name, version, fields …): a field key is unique, so the server
 * finds the tab from the field's definition.
 */
export interface StructureDetails {
    id: number;
    code: string;
    structureType: string;
    allmant: StructureGeneralTab;
    beskrivning: StructureDescriptionTab;
    strukturenheter: StructureUnitsTab;
    metadata: StructureMetadata;
}

/** One row of the Strukturenheter table. */
export interface StructureUnitRow {
    id: number;
    parentId: number | null;
    /** 0 = top node. Lets the frontend indent the rows like the tree. */
    level: number;
    /** How many nodes are directly below this one (they are the rows that follow it, one level deeper). 0 = no children. */
    childCount: number;
    /** Typ */
    typeCode: string;
    typeName: string;
    /** Beteckning */
    referenceCode: string | null;
    /** Namn */
    title: string;
    /** Giltig fr o m / Giltig t o m, as YYYY-MM-DD */
    validFrom: string | null;
    validTo: string | null;
    isPublished: boolean;
}

export interface StructureUnitsPage {
    structureId: number;
    /** All nodes of the structure (the count in the lower right corner of Klara's table). */
    total: number;
    rows: StructureUnitRow[];
}