import { Structure } from "../models/structure/structure";
import { Node } from "../models/node/node";
import { UnitOfWork } from "../config/db";
import type {
    StructureTabData,
    StructureTabDataPatch,
    StructureFieldDefinition,
    StructureFieldValue,
    StructureTabKey,
} from "../models/structure/structureTabData";
import type {
    EditStructureRequest,
    StructureArchiveInfo,
    StructureDetails,
    StructureFieldDto,
} from "../types/structureDetails.types";
import { ConflictError, NotFoundError, ValidationError } from "../helper/errors";
import { assertValidPreviousVersion, validateFieldInputs } from "./structureTabDataRules";


/** The columns of `structures` that an edit may change, as a request key → what is stored. */
type Column =
    | "code" | "name" | "description" | "version" | "validFrom" | "validTo" | "agencyCode"
    | "agencyName" | "languageCode" | "license" | "externalId" | "previousStructureId";

const COLUMNS: Column[] = [
    "code", "name", "description", "version", "validFrom", "validTo", "agencyCode",
    "agencyName", "languageCode", "license", "externalId", "previousStructureId",
];

export class StructureEditService {

    constructor(private readonly uow: UnitOfWork) { }

    /**
     * Sets the published state of a structure and of all its nodes.
     * If the structure already has that state nothing is changed, so nodes that were unpublished
     * by hand stay unpublished. `children` holds only the nodes that were changed.
     */
    async setPublished(id: number, isPublished: boolean, userId: number | null): Promise<{
        parent: Structure,
        children: Node[]
    }> {
        return await this.uow.run(async (repos) => {
            const structure = await repos.structures.findById(id);
            if (!structure) throw new NotFoundError(`Structure ${id} was not found`);
            if (Boolean(structure.isPublished) === isPublished) return { parent: structure, children: [] };

            await repos.structures.setPublished(id, isPublished);
            const nodes = await repos.nodes.setPublishedByStructure(id, isPublished);

            const action = isPublished ? "publish" : "unpublish";
            // Must be a JSON object: the CHECK on change_log does not accept a plain true or false
            const oldValue = JSON.stringify({ isPublished: !isPublished });
            const newValue = JSON.stringify({ isPublished });
            const comment = "Changed the published status";

            await repos.changeLog.record({
                entityType: "structure", entityId: id, structureId: id,
                action, oldValue, newValue, comment, changedBy: userId,
            });
            for (const node of nodes) {
                await repos.changeLog.record({
                    entityType: "node", entityId: node.id, structureId: id,
                    action, oldValue, newValue, comment, changedBy: userId,
                });
            }

            return { parent: { ...structure, isPublished }, children: nodes };
        })
    }

    async findSummaries(type: string | undefined, publicOnly: boolean): Promise<Array<Pick<Structure,
        "id" | "code" | "name" | "structureType" | "isPublished" | "version">>> {
        return this.uow.repos.structures.findSummaries(type, publicOnly);
    }

    /**
     * GET /api/structures: id, code, name, type … of the structures, by name.
     * publicOnly = only the published ones (what everyone but an editor may see).
     */
    async list(structureType?: string, publicOnly = false) {
        return this.uow.repos.structures.findSummaries(structureType, publicOnly);
    }

    async getDetails(structureId: number): Promise<StructureDetails> {
        const repos = this.uow.repos;

        const structure = await repos.structures.findById(structureId);
        if (!structure) throw new NotFoundError(`Structure ${structureId} was not found`);

        const previous = structure.previousStructureId
            ? await repos.structures.findById(structure.previousStructureId)
            : undefined;
        const tabData = await repos.dbStructureTabData.find(structure.id);
        const definitions = await repos.dbStructureTabData.findDefinitions(structure.structureType);

        return {
            id: structure.id,
            code: structure.code,
            structureType: structure.structureType,
            allmant: {
                name: structure.name,
                version: structure.version ?? null,
                isPublished: Boolean(structure.isPublished),
                isUnderWork: tabData.isUnderWork,
                isListedInNavigator: tabData.isListedInNavigator,
                previousStructure: previous
                    ? { id: previous.id, name: previous.name, version: previous.version ?? null }
                    : null,
                archiveCreator: await this.findArchiveCreator(structure.archiveCreatorId ?? null),
                archives: await this.findArchives(structure.id),
                validFrom: this.toDateString(structure.validFrom),
                validTo: this.toDateString(structure.validTo),
                fields: this.fieldsOfTab("allmant", definitions, tabData),
            },
            beskrivning: {
                description: structure.description ?? null,
                fields: this.fieldsOfTab("beskrivning", definitions, tabData),
            },
            strukturenheter: {
                total: await repos.nodes.countByStructure(structure.id),
            },
            metadata: {
                agencyCode: structure.agencyCode ?? null,
                agencyName: structure.agencyName ?? null,
                languageCode: structure.languageCode,
                license: structure.license ?? null,
                externalId: structure.externalId ?? null,
                updatedAt: structure.updatedAt ?? null,
                updatedBy: structure.updatedBy ?? null,
            },
        };
    }

    async edit(request: EditStructureRequest): Promise<StructureDetails> {
        await this.uow.run(async (repos) => {
            const structure = await repos.structures.findById(request.structureId);
            if (!structure) throw new NotFoundError(`Structure ${request.structureId} was not found`);

            // --- 1. what changed in the columns, and is it allowed ------------------------------
            const stored = this.storedColumns(structure);
            const changes: Partial<Record<Column, string | number | null>> = {};
            const oldValues: Record<string, unknown> = {};
            const newValues: Record<string, unknown> = {};
            for (const column of COLUMNS) {
                const sent = request[column];
                if (sent === undefined || sent === stored[column]) continue;
                changes[column] = sent;
                oldValues[column] = stored[column];
                newValues[column] = sent;
            }

            const validFrom = "validFrom" in changes ? changes.validFrom : stored.validFrom;
            const validTo = "validTo" in changes ? changes.validTo : stored.validTo;
            if (validFrom && validTo && String(validFrom) > String(validTo)) {
                throw new ValidationError("validFrom must be before validTo");
            }

            if (typeof changes.code === "string") {
                const other = await repos.structures.findByCode(changes.code);
                if (other && other.id !== structure.id) {
                    throw new ConflictError(`A structure with code '${changes.code}' already exists`);
                }
            }
            if (typeof changes.previousStructureId === "number") {
                await assertValidPreviousVersion(
                    repos.structures, structure.id, structure.structureType, changes.previousStructureId);
            }

            // --- tab data: work out what changes, still without writing -------------------------
            const before = await repos.dbStructureTabData.find(structure.id);
            const patch: StructureTabDataPatch = {};
            const tabDataOld: Record<string, unknown> = {};
            const tabDataNew: Record<string, unknown> = {};

            for (const flag of ["isUnderWork", "isListedInNavigator"] as const) {
                const sent = request[flag];
                if (sent === undefined || sent === before[flag]) continue;
                patch[flag] = sent;
                tabDataOld[flag] = before[flag];
                tabDataNew[flag] = sent;
            }

            if (request.fields && request.fields.length > 0) {
                const definitions = await repos.dbStructureTabData.findDefinitions(structure.structureType);
                const wanted = validateFieldInputs(definitions, request.fields);
                const changed = wanted.filter((w) => !this.sameField(w, before.fields.find((f) => f.key === w.key)));
                if (changed.length > 0) {
                    patch.fields = changed;
                    tabDataOld.fields = Object.fromEntries(
                        changed.map((c) => [c.key, before.fields.find((f) => f.key === c.key) ?? null]));
                    tabDataNew.fields = Object.fromEntries(
                        changed.map((c) => [c.key, this.isEmpty(c) ? null : c]));
                }
            }

            const columnsChanged = Object.keys(changes).length > 0;
            const tabDataChanged = Object.keys(patch).length > 0;
            if (!columnsChanged && !tabDataChanged) return; // nothing changed: write nothing, log nothing

            // --- 2. columns ---------------------------------------------------------------------
            // updatedAt / updatedBy are stamped even when only the tab data changed: the page was edited.
            // Dates go in as YYYY-MM-DD text, like everywhere else in the app (the model says Date).
            await repos.structures.update(structure.id, {
                ...(changes as unknown as Partial<Structure>),
                updatedAt: new Date(),
                updatedBy: request.updatedBy,
            });

            // --- 3. tab data --------------------------------------------------------------------
            if (tabDataChanged) await repos.dbStructureTabData.save(structure.id, patch, request.updatedBy);

            // --- 4. traceability ----------------------------------------------------------------
            if (tabDataChanged) {
                oldValues.tabData = tabDataOld;
                newValues.tabData = tabDataNew;
            }
            await repos.changeLog.record({
                entityType: "structure",
                entityId: structure.id,
                structureId: structure.id,
                action: "update",
                oldValue: JSON.stringify(oldValues),
                newValue: JSON.stringify(newValues),
                comment: null,
                changedBy: request.updatedBy,
            });
        });

        return this.getDetails(request.structureId);
    }

    /**
     * The rows of one tab: the fields whose definition says they belong to `tab`, in table order,
     * each filled in with what is stored (or empty). A field of another tab is never in the list.
     */
    private fieldsOfTab(
        tab: StructureTabKey,
        definitions: StructureFieldDefinition[],
        tabData: StructureTabData,
    ): StructureFieldDto[] {
        return definitions
            .filter((def) => def.tab === tab)
            .map((def) => {
                const stored = tabData.fields.find((f) => f.key === def.key);
                return {
                    key: def.key,
                    label: def.label,
                    dataType: def.dataType,
                    hasOwnPublished: def.hasOwnPublished,
                    value: stored?.value ?? null,
                    isOwn: stored?.isOwn ?? null,
                    publishedText: stored?.publishedText ?? null,
                };
            });
    }

    /** Arkivbildare: the one the structure belongs to directly (migration 017). */
    private async findArchiveCreator(creatorId: number | null): Promise<{ id: number; name: string } | null> {
        if (creatorId === null) return null;
        const creator = await this.uow.repos.archiveCreators.findById(creatorId);
        return creator ? { id: creator.id, name: creator.name } : null;
    }

    /** The archives the structure is linked to (only an arkivschema has one), each with its archive creator. */
    private async findArchives(structureId: number): Promise<StructureArchiveInfo[]> {
        const repos = this.uow.repos;
        const links = await repos.archiveStructures.find({ structureId });

        const result: StructureArchiveInfo[] = [];
        for (const link of links) {
            const archive = await repos.archives.findById(link.archiveId);
            if (!archive) continue;
            const creator = archive.archiveCreatorId
                ? await repos.archiveCreators.findById(archive.archiveCreatorId)
                : undefined;
            result.push({
                archiveId: archive.id,
                archiveName: archive.name,
                creatorId: creator?.id ?? null,
                creatorName: creator?.name ?? null,
            });
        }
        return result;
    }



    private isEmpty(f: StructureFieldValue): boolean {
        return f.value === null && f.isOwn === null && f.publishedText === null;
    }

    /** A field that is stored as nothing is the same as no field. */
    private sameField(wanted: StructureFieldValue, stored: StructureFieldValue | undefined): boolean {
        if (!stored) return this.isEmpty(wanted);
        return stored.value === wanted.value && stored.isOwn === wanted.isOwn
            && stored.publishedText === wanted.publishedText;
    }

    private storedColumns(s: Structure): Record<Column, string | number | null> {
        return {
            code: s.code,
            name: s.name,
            description: s.description ?? null,
            version: s.version ?? null,
            validFrom: this.toDateString(s.validFrom),
            validTo: this.toDateString(s.validTo),
            agencyCode: s.agencyCode ?? null,
            agencyName: s.agencyName ?? null,
            languageCode: s.languageCode,
            license: s.license ?? null,
            externalId: s.externalId ?? null,
            previousStructureId: s.previousStructureId ?? null,
        };
    }

    private toDateString(d: unknown): string | null {
        if (!d) return null;
        return d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
    }

}
