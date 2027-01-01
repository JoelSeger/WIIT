import { ConflictError, NotFoundError, isForeignKeyViolation } from "../helper/errors";
import type { DeleteStructureRequest, DeletedStructure } from "../types/structureDelete.types";
import { UnitOfWork } from "../config/db";

/** An arkivschema is not here: it has an arkiv (archive_structures), which this service does not handle. */
const DELETABLE_TYPES: readonly string[] = ["klassificering", "forvaring"];

/**
 * F1.1.4, F1.3.4 – delete a klassificeringsstruktur or a Förvaring that has no nodes.
 *
 * One delete = one transaction:
 *   1. the structure must exist and be a klassificeringsstruktur or a Förvaring
 *   2. it must not have any nodes (409 otherwise; nodes are deleted one at a time, F3.1)
 *   3. no other structure may have it as Föregående version (409 otherwise)
 *   4. its import/export history is kept, but no longer points at the structure
 *   5. the structure is deleted (property values and scoped AD roles go with it – ON DELETE CASCADE)
 *   6. a change_log row (action 'delete') keeps what was removed
 *
 * A klassificeringsstruktur belongs to its arkivbildare only through structures.archive_creator_id
 * (migration 017) and has no arkiv, so there is no arkiv link to remove. The arkivbildare itself
 * is not touched: the reference disappears with the structure row. A Förvaring has neither.
 * "Förvaras i" links nodes, not structures: they are gone when the structure has no nodes left.
 * If any step fails, nothing is deleted.
 */
export class StructureDeleteService {
    constructor(private readonly uow: UnitOfWork) {}

    async deleteStructure(request: DeleteStructureRequest): Promise<DeletedStructure> {
        try {
            return await this.uow.run(async (repos) => {
                const structure = await repos.structures.findById(request.structureId);
                if (!structure) throw new NotFoundError(`Structure ${request.structureId} was not found`);

                if (!DELETABLE_TYPES.includes(structure.structureType)) {
                    throw new ConflictError("Only a classification structure or a storage structure (förvaring) can be deleted");
                }

                if (await repos.nodes.countByStructure(structure.id) > 0) {
                    throw new ConflictError("The structure has nodes and cannot be deleted. Delete the nodes first");
                }

                const laterVersions = await repos.structures.find({ previousStructureId: structure.id });
                if (laterVersions.length > 0) {
                    const names = laterVersions.map((s) => `'${s.name}'`).join(", ");
                    throw new ConflictError(
                        `The structure is the previous version of ${names}. Change Föregående version there first`,
                    );
                }

                // Read before the delete: the values disappear with the structure.
                const tabData = await repos.dbStructureTabData.find(structure.id);

                await repos.transferJobs.detachStructure(structure.id);

                const deleted = await repos.structures.delete(structure.id);
                if (!deleted) throw new NotFoundError(`Structure ${request.structureId} was not found`);

                await repos.changeLog.record({
                    entityType: "structure",
                    entityId: structure.id,
                    structureId: structure.id,
                    action: "delete",
                    oldValue: JSON.stringify({
                        ...structure,
                        tabData,
                    }),
                    newValue: null,
                    comment: null,
                    changedBy: request.deletedBy,
                });

                return { id: structure.id, code: structure.code, name: structure.name };
            });
        } catch (err) {
            // Someone added a node (or a reference) between our checks and the delete: the database
            // refuses, and that is the same answer as the checks above.
            if (isForeignKeyViolation(err)) {
                throw new ConflictError("The structure is still in use and cannot be deleted");
            }
            throw err;
        }
    }
}