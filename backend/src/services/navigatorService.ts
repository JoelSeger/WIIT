import { UnitOfWork } from "../config/db";
import type { Navigator, NavigatorArchiveCreator, NavigatorStructure } from "../types/navigator.types";

/**
 * The menu: every arkivbildare with its structures, and the Förvaringar on their own.
 * Writes nothing. Editing a structure is in StructureEditService.
 */
export class NavigatorService {
    constructor(private readonly uow: UnitOfWork) {}

    /**
     * publicOnly = the reader is not an editor: only published structures, no unpublished or empty
     * arkivbildare, and no structures without an arkivbildare.
     */
    async getNavigator(publicOnly: boolean): Promise<Navigator> {
        const { structures: structureRepo, archiveCreators: creatorRepo } = this.uow.repos;
        const [structures, creators] = await Promise.all([
            structureRepo.findForNavigator(publicOnly),
            creatorRepo.findSummaries(),
        ]);

        const visibleCreators = publicOnly ? creators.filter((c) => c.isPublished) : creators;
        const byId = new Map<number, NavigatorArchiveCreator>(
            visibleCreators.map((c) => [c.id, { id: c.id, name: c.name, structures: [] }]));

        const storages: NavigatorStructure[] = [];
        const withoutArchiveCreator: NavigatorStructure[] = [];

        for (const { archiveCreatorId, ...structure } of structures) {
            // The type first: a Förvaring is never placed under an arkivbildare.
            if (structure.structureType === "forvaring") {
                storages.push(structure);
                continue;
            }
            const creator = archiveCreatorId ? byId.get(archiveCreatorId) : undefined;
            (creator?.structures ?? withoutArchiveCreator).push(structure);
        }

        const archiveCreators = [...byId.values()];
        if (!publicOnly) return { archiveCreators, storages, withoutArchiveCreator };

        return {
            archiveCreators: archiveCreators.filter((c) => c.structures.length > 0),
            storages,
            withoutArchiveCreator: [],
        };
    }
}
