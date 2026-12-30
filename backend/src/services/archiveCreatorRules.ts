import { ConflictError, NotFoundError, ValidationError } from "../helper/errors";
import type { ArchiveCreator } from "../models/archive/archiveCreator";
import type { ArchiveCreatorDeleteBlockers, ArchiveCreatorInput } from "../types/archiveCreator.types";

/**
 * Rules for the arkivbildare page that are shared by creating and editing. No database access
 * besides the lookup that is passed in.
 */

export function cleanText(v: string | null | undefined): string | null {
    if (v === undefined || v === null) return null;
    const t = v.trim();
    return t === "" ? null : t;
}

/** Verksamhetstid from / tom: both are optional, but from cannot be after tom. */
export function assertYearRange(start: number | null | undefined, end: number | null | undefined): void {
    if (start !== null && start !== undefined && end !== null && end !== undefined && start > end) {
        throw new ValidationError("Verksamhetstid: the start year cannot be after the end year");
    }
}

export interface CreatorLookup {
    findById(id: number): Promise<ArchiveCreator | undefined>;
}

/**
 * Ingår i arkivbildare: the parent must exist, and the chain of parents must not lead back to this
 * creator (A below B below A would never end). selfId is null while the creator is being created.
 */
export async function assertValidParent(
    creators: CreatorLookup,
    selfId: number | null,
    parentId: number,
): Promise<void> {
    if (selfId !== null && parentId === selfId) {
        throw new ValidationError("An archive creator cannot be its own parent");
    }

    const parent = await creators.findById(parentId);
    if (!parent) throw new NotFoundError(`Parent archive creator ${parentId} was not found`);

    const seen = new Set<number>([parent.id]);
    let current: ArchiveCreator | undefined = parent;
    while (current?.parentId) {
        if (selfId !== null && current.parentId === selfId) {
            throw new ValidationError("That archive creator is already below this one");
        }
        if (seen.has(current.parentId)) break; // a loop that does not include this creator
        seen.add(current.parentId);
        current = await creators.findById(current.parentId);
    }
}

// --- no two arkivbildare with the same name under the same parent ----------------------------

/** A name as it is compared: no difference in capital letters or in spaces (also double ones). */
export function normalizeName(name: string): string {
    return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("sv");
}

export interface SiblingLookup {
    findSiblings(parentId: number | null): Promise<Array<{ id: number; name: string }>>;
}

/**
 * An arkivbildare must not have the same name as another one under the same parent. The same name
 * under another parent is fine. The top level (no parent) counts as one parent. selfId is the
 * arkivbildare that is being renamed or moved (null while creating): it does not count against itself.
 */
export async function assertNameFree(
    creators: SiblingLookup,
    name: string,
    parentId: number | null,
    selfId: number | null,
): Promise<void> {
    const wanted = normalizeName(name);
    const siblings = await creators.findSiblings(parentId);
    const same = siblings.find((s) => s.id !== selfId && normalizeName(s.name) === wanted);
    if (same) {
        throw new ConflictError(
            `An archive creator named '${same.name}' already exists ${parentId === null ? "at the top level" : "under the same parent"}`,
        );
    }
}

// --- which columns of archive_creators a request changes -------------------------------------

/** The columns of archive_creators that a request may change. */
export type Column =
    | "name" | "creatorType" | "isPublished" | "isUnderWork" | "parentId"
    | "startYear" | "endYear" | "description" | "externalId";
export type Scalar = string | number | boolean | null;

const COLUMNS: Column[] = [
    "name", "creatorType", "isPublished", "isUnderWork", "parentId",
    "startYear", "endYear", "description", "externalId",
];

/** The columns as they are stored, in the form they are compared in. */
export function storedColumns(c: ArchiveCreator): Record<Column, Scalar> {
    return {
        name: c.name,
        creatorType: c.creatorType,
        isPublished: Boolean(c.isPublished),
        isUnderWork: Boolean(c.isUnderWork),
        parentId: c.parentId ?? null,
        startYear: c.startYear ?? null,
        endYear: c.endYear ?? null,
        description: c.description ?? null,
        externalId: c.externalId ?? null,
    };
}

/** The columns of a request, cleaned the way they are stored. Only the keys that were sent. */
export function wantedColumns(input: ArchiveCreatorInput): Partial<Record<Column, Scalar>> {
    const wanted: Partial<Record<Column, Scalar>> = {};
    if (input.name !== undefined) {
        const name = cleanText(input.name);
        if (!name) throw new ValidationError("name cannot be empty");
        wanted.name = name;
    }
    if (input.creatorType !== undefined) wanted.creatorType = input.creatorType;
    if (input.isPublished !== undefined) wanted.isPublished = input.isPublished;
    if (input.isUnderWork !== undefined) wanted.isUnderWork = input.isUnderWork;
    if (input.parentId !== undefined) wanted.parentId = input.parentId;
    if (input.startYear !== undefined) wanted.startYear = input.startYear;
    if (input.endYear !== undefined) wanted.endYear = input.endYear;
    if (input.description !== undefined) wanted.description = cleanText(input.description);
    if (input.externalId !== undefined) wanted.externalId = cleanText(input.externalId);
    return wanted;
}

export interface ColumnChanges {
    /** The columns whose value differs from the stored one. */
    changes: Partial<Record<Column, Scalar>>;
    oldValues: Partial<Record<Column, Scalar>>;
    newValues: Partial<Record<Column, Scalar>>;
}

/** Compares what was sent with what is stored: only a column that really changes is in the result. */
export function planColumnChanges(creator: ArchiveCreator, input: ArchiveCreatorInput): ColumnChanges {
    const stored = storedColumns(creator);
    const wanted = wantedColumns(input);
    const plan: ColumnChanges = { changes: {}, oldValues: {}, newValues: {} };
    for (const column of COLUMNS) {
        if (!(column in wanted)) continue;
        const next = wanted[column] as Scalar;
        if (next === stored[column]) continue;
        plan.changes[column] = next;
        plan.oldValues[column] = stored[column];
        plan.newValues[column] = next;
    }
    return plan;
}

/** The years as they will be after the change (a year that is not sent stays as stored). */
export function yearsAfter(creator: ArchiveCreator, changes: Partial<Record<Column, Scalar>>): [number | null, number | null] {
    const start = "startYear" in changes ? changes.startYear : creator.startYear ?? null;
    const end = "endYear" in changes ? changes.endYear : creator.endYear ?? null;
    return [start as number | null, end as number | null];
}

// --- F1.5.3 delete: only an arkivbildare with nothing under it -------------------------------

/** What the delete rule needs to know about an arkivbildare, so it can be tested without a database. */
export interface DeleteBlockerLookup {
    findClassificationStructures(archiveCreatorId: number): Promise<ArchiveCreatorDeleteBlockers["structures"]>;
    findChildren(parentId: number): Promise<Array<{ id: number; name: string }>>;
}

export interface ArchiveLookup {
    findByCreator(archiveCreatorId: number): Promise<Array<{ id: number; name: string }>>;
}

/**
 * Everything under the arkivbildare: its structures, its arkiv and the arkivbildare below it. All
 * three have a NO ACTION foreign key to the arkivbildare (migrations 007 and 017), so the database
 * would refuse the delete too; this is read first so that the user gets a clear answer.
 */
export async function loadDeleteBlockers(
    creators: DeleteBlockerLookup,
    archives: ArchiveLookup,
    archiveCreatorId: number,
): Promise<ArchiveCreatorDeleteBlockers> {
    const [structures, archiveRows, children] = await Promise.all([
        creators.findClassificationStructures(archiveCreatorId),
        archives.findByCreator(archiveCreatorId),
        creators.findChildren(archiveCreatorId),
    ]);
    return {
        structures: structures.map((s) => ({ id: s.id, name: s.name, structureType: s.structureType })),
        archives: archiveRows.map((a) => ({ id: a.id, name: a.name })),
        children: children.map((c) => ({ id: c.id, name: c.name })),
    };
}

export function hasDeleteBlockers(blockers: ArchiveCreatorDeleteBlockers): boolean {
    return blockers.structures.length > 0 || blockers.archives.length > 0 || blockers.children.length > 0;
}

const MAX_NAMES_IN_MESSAGE = 5;

/** "2 structures ('A', 'B')": the count, and the first names so the user knows where to look. */
function describe(count: number, singular: string, plural: string, names: string[]): string {
    const shown = names.slice(0, MAX_NAMES_IN_MESSAGE).map((n) => `'${n}'`).join(", ");
    const more = names.length > MAX_NAMES_IN_MESSAGE ? ", …" : "";
    return `${count} ${count === 1 ? singular : plural} (${shown}${more})`;
}

/**
 * Refuses the delete (409) when anything is left under the arkivbildare. The message says what is
 * left, with the structures first: that is the case the user meets most.
 */
export function assertNothingUnder(creatorName: string, blockers: ArchiveCreatorDeleteBlockers): void {
    if (!hasDeleteBlockers(blockers)) return;

    const parts: string[] = [];
    if (blockers.structures.length > 0) {
        parts.push(describe(blockers.structures.length, "existing structure", "existing structures",
            blockers.structures.map((s) => s.name)));
    }
    if (blockers.archives.length > 0) {
        parts.push(describe(blockers.archives.length, "archive", "archives", blockers.archives.map((a) => a.name)));
    }
    if (blockers.children.length > 0) {
        parts.push(describe(blockers.children.length, "child archive creator", "child archive creators",
            blockers.children.map((c) => c.name)));
    }
    throw new ConflictError(
        `Archive creator '${creatorName}' cannot be deleted because it still has content under it: ${parts.join("; ")}. ` +
        `Delete everything under the archive creator first.`,
    );
}