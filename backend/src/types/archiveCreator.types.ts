import type { FormField, PropertyValueInput } from "./node.properties.types";
import type { PropertyTabKind } from "../models/property/propertyTab";

/**
 * What can be sent to create or edit an arkivbildare (Klara: Arkivbildare).
 *
 * Two kinds of data, as in the database (migrations 013-014):
 *  - the COLUMNS of archive_creators: name, type, parent, years, description, published, under work,
 *    external id;
 *  - the FIELDS of the page (Beteckning, Organisationskod, Alternativa namn, the Beskrivningsfält …).
 *    They are rows in property_definitions, placed on the arkivbildare in archive_creator_properties,
 *    so which fields exist is decided by the administrators, not by this code.
 *
 * Every key is optional when editing: a key that is left out is not touched, null clears a value.
 */
export interface ArchiveCreatorInput {
    name?: string;
    creatorType?: "corporate" | "person" | "family";
    isPublished?: boolean;
    /** "Under arbete": a column of archive_creators (migration 016), like on structures. */
    isUnderWork?: boolean;
    /** Ingår i arkivbildare. null = top level. */
    parentId?: number | null;
    /** Verksamhetstid from / tom (years). */
    startYear?: number | null;
    endYear?: number | null;
    /** The free text of the Beskrivning tab. */
    description?: string | null;
    externalId?: string | null;
    /**
     * Values of the fields of the page, in the same format as the node form: one entry per value,
     * a table row = the same rowIndex on every key of the group. The values of a field that is sent
     * replace all stored values of that field.
     */
    fields?: PropertyValueInput[];
}

/** POST /api/archive-creators: the name is required. */
export type CreateArchiveCreatorInput = ArchiveCreatorInput & { name: string };

export interface CreateArchiveCreatorRequest {
    creator: CreateArchiveCreatorInput;
    /** Taken from the logged-in user by the controller, never from the body. */
    createdBy: number | null;
}

export interface EditArchiveCreatorRequest {
    archiveCreatorId: number;
    changes: ArchiveCreatorInput;
    /** Taken from the logged-in user by the controller, never from the body. */
    updatedBy: number | null;
}

/** F1.5.3 – delete an arkivbildare. */
export interface DeleteArchiveCreatorRequest {
    archiveCreatorId: number;
    /** The user has confirmed the deletion (the confirmation dialog of the page). Nothing is deleted without it. */
    confirmed: boolean;
    /** Taken from the logged-in user by the controller, never from the query string or the body. */
    deletedBy: number | null;
}

// --- answers ---------------------------------------------------------------------------------

/** One row of "Ingående arkivbildare". */
export interface ChildCreatorRow {
    id: number;
    name: string;
    startYear: number | null;
    endYear: number | null;
}

/** One row of "Klassificeringsstrukturer": every structure of the creator (klassificering and arkivschema). */
export interface CreatorStructureRow {
    id: number;
    name: string;
    version: string | null;
    structureType: string;
}

/** One row of "Ingående arkiv": an arkiv of the arkivbildare (the arkiv of an arkivschema). */
export interface CreatorArchiveRow {
    id: number;
    name: string;
    referenceCode: string | null;
}

/**
 * One tab of the page, in the order of archive_creator_tabs. What the tab holds depends on its kind:
 *   fields      `fields` (with their values)
 *   children    `children`    – Ingående arkivbildare
 *   archives    `archives`    – Ingående arkiv
 *   structures  `structures`  – Klassificeringsstrukturer
 * The other kinds of tab (activities, diagram) are for nodes and are not sent.
 */
export interface ArchiveCreatorTab {
    tabKey: string;
    label: string;
    kind: PropertyTabKind;
    fields: FormField[];
    children?: ChildCreatorRow[];
    archives?: CreatorArchiveRow[];
    structures?: CreatorStructureRow[];
}

/** The columns of archive_creators, shown on the Allmänt and Beskrivning tabs next to the fields. */
export interface ArchiveCreatorGeneral {
    name: string;
    creatorType: string;
    isPublished: boolean;
    isUnderWork: boolean;
    parent: { id: number; name: string } | null;
    startYear: number | null;
    endYear: number | null;
    description: string | null;
    externalId: string | null;
}

/** What GET / POST / PATCH of /api/archive-creators answer with. */
export interface ArchiveCreatorDetails {
    id: number;
    general: ArchiveCreatorGeneral;
    tabs: ArchiveCreatorTab[];
    metadata: {
        createdAt: Date | null;
        createdBy: number | null;
        updatedAt: Date | null;
        updatedBy: number | null;
    };
}

// --- F1.5.3 delete ---------------------------------------------------------------------------

/** A unit that sits under an arkivbildare and stops it from being deleted. */
export interface DeleteBlockerRef {
    id: number;
    name: string;
}

/** A structure under an arkivbildare (klassificering or arkivschema). */
export interface DeleteBlockerStructure extends DeleteBlockerRef {
    structureType: string;
}

/** Everything under an arkivbildare that has to be deleted before the arkivbildare itself can be. */
export interface ArchiveCreatorDeleteBlockers {
    /** Klassificeringsstrukturer and arkivscheman of the arkivbildare. */
    structures: DeleteBlockerStructure[];
    /** Ingående arkiv. */
    archives: DeleteBlockerRef[];
    /** Ingående arkivbildare. */
    children: DeleteBlockerRef[];
}

/**
 * GET /api/archive-creators/:id/delete-check – lets the page tell the user at once that the delete
 * is refused (and why), or open the confirmation dialog when canDelete is true.
 */
export interface ArchiveCreatorDeleteCheck extends ArchiveCreatorDeleteBlockers {
    id: number;
    name: string;
    canDelete: boolean;
}

/** What DELETE answers with: enough to update the UI, since the arkivbildare no longer exists. */
export interface DeletedArchiveCreator {
    id: number;
    name: string;
    parentId: number | null;
}
