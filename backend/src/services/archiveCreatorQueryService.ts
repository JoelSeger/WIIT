import type { Repositories } from "../repos/repositories";
import type { ArchiveCreatorSummary } from "../repos/archiveCreatorRepository";
import type { ArchiveCreatorDeleteCheck, ArchiveCreatorDetails, ArchiveCreatorTab } from "../types/archiveCreator.types";
import { UnitOfWork } from "../config/db";
import { ArchiveCreatorFieldService, type ArchiveCreatorLayout } from "./archiveCreatorFieldService";
import { hasDeleteBlockers, loadDeleteBlockers } from "./archiveCreatorRules";
import { NotFoundError } from "../helper/errors";

/**
 * Reading the arkivbildare page: the list for menus, and one arkivbildare with its columns and every
 * tab. Writes nothing. Creating and editing are in ArchiveCreatorService, which asks this service for
 * the page it answers with.
 *
 * A tab is built from its kind (property_tabs.kind):
 *   fields      the fields placed on the tab, with their values
 *   children    Ingående arkivbildare: the arkivbildare directly below this one
 *   archives    Ingående arkiv: the arkiv of this arkivbildare (migration 017)
 *   structures  Klassificeringsstrukturer: the structures of this arkivbildare
 * The other kinds (activities, diagram) belong to nodes and are not built here.
 * The lists a page does not show are not read.
 */
export class ArchiveCreatorQueryService {
    constructor(
        private readonly uow: UnitOfWork,
        private readonly fields: ArchiveCreatorFieldService,
    ) {}

    /** id, name, parent … of every arkivbildare, for menus. */
    async list(): Promise<ArchiveCreatorSummary[]> {
        return this.uow.repos.archiveCreators.findSummaries();
    }

    async getDetails(id: number): Promise<ArchiveCreatorDetails> {
        return this.buildDetails(this.uow.repos, id);
    }

    /**
     * F1.5.3 – can this arkivbildare be deleted, and if not, what is left under it? Read before the
     * confirmation dialog: when canDelete is false the page tells the user what exists under the
     * arkivbildare instead of asking for a confirmation. Writes nothing.
     */
    async getDeleteCheck(id: number): Promise<ArchiveCreatorDeleteCheck> {
        const repos = this.uow.repos;
        const creator = await repos.archiveCreators.findById(id);
        if (!creator) throw new NotFoundError(`Archive creator ${id} was not found`);

        const blockers = await loadDeleteBlockers(repos.archiveCreators, repos.archives, creator.id);
        return { id: creator.id, name: creator.name, canDelete: !hasDeleteBlockers(blockers), ...blockers };
    }

    private async buildDetails(repos: Repositories, id: number): Promise<ArchiveCreatorDetails> {
        const creator = await repos.archiveCreators.findById(id);
        if (!creator) throw new NotFoundError(`Archive creator ${id} was not found`);

        const layout = await this.fields.loadLayout(repos);
        const shows = (kind: string) => layout.tabs.some((t) => t.kind === kind);

        const [parent, values, options, children, archives, structures] = await Promise.all([
            creator.parentId ? repos.archiveCreators.findById(creator.parentId) : Promise.resolve(undefined),
            repos.archiveCreatorProperties.findValues(creator.id),
            repos.propertyDefinitions.findActiveOptions(layout.fields.filter((d) => d.dataType === "enum").map((d) => d.id)),
            shows("children") ? repos.archiveCreators.findChildren(creator.id) : Promise.resolve([]),
            shows("archives") ? repos.archives.findByCreator(creator.id) : Promise.resolve([]),
            shows("structures") ? repos.archiveCreators.findClassificationStructures(creator.id) : Promise.resolve([]),
        ]);

        const tabs: ArchiveCreatorTab[] = [];
        for (const tab of layout.tabs) {
            const base = { tabKey: tab.key, label: tab.label, kind: tab.kind };
            switch (tab.kind) {
                case "fields":
                    tabs.push({ ...base, fields: this.fieldsOfTab(layout, tab.key, values, options) });
                    break;
                case "children":
                    tabs.push({ ...base, fields: [], children: children.map((c) => ({
                            id: c.id, name: c.name, startYear: c.startYear ?? null, endYear: c.endYear ?? null,
                        })) });
                    break;
                case "archives":
                    tabs.push({ ...base, fields: [], archives: archives.map((a) => ({
                            id: a.id, name: a.name, referenceCode: a.referenceCode ?? null,
                        })) });
                    break;
                case "structures":
                    tabs.push({ ...base, fields: [], structures: structures.map((s) => ({
                            id: s.id, name: s.name, version: s.version ?? null, structureType: s.structureType,
                        })) });
                    break;
                default:
                    break; // activities and diagram are tabs of nodes: nothing to show for an arkivbildare
            }
        }

        return {
            id: creator.id,
            general: {
                name: creator.name,
                creatorType: creator.creatorType,
                isPublished: Boolean(creator.isPublished),
                isUnderWork: Boolean(creator.isUnderWork),
                parent: parent ? { id: parent.id, name: parent.name } : null,
                startYear: creator.startYear ?? null,
                endYear: creator.endYear ?? null,
                description: creator.description ?? null,
                externalId: creator.externalId ?? null,
            },
            tabs,
            metadata: {
                createdAt: creator.createdAt ?? null,
                createdBy: creator.createdBy ?? null,
                updatedAt: creator.updatedAt ?? null,
                updatedBy: creator.updatedBy ?? null,
            },
        };
    }

    private fieldsOfTab(
        layout: ArchiveCreatorLayout,
        tabKey: string,
        values: Awaited<ReturnType<Repositories["archiveCreatorProperties"]["findValues"]>>,
        options: Awaited<ReturnType<Repositories["propertyDefinitions"]["findActiveOptions"]>>,
    ) {
        return layout.fields
            .filter((f) => layout.tabOf.get(f.id) === tabKey)
            .map((f) => this.fields.toFormField(
                f,
                values.filter((v) => v.propertyDefinitionId === f.id),
                options.filter((o) => o.propertyDefinitionId === f.id).map((o) => o.value),
            ));
    }
}