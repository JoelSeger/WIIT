import type { ArchiveCreator } from "../models/archive/archiveCreator";
import type { Repositories } from "../repos/repositories";
import type {
    ArchiveCreatorDetails,
    CreateArchiveCreatorRequest,
    EditArchiveCreatorRequest,
} from "../types/archiveCreator.types";
import { UnitOfWork } from "../config/db";
import { assertNameFree, assertValidParent, assertYearRange, cleanText, planColumnChanges, yearsAfter } from "./archiveCreatorRules";
import { ArchiveCreatorFieldService } from "./archiveCreatorFieldService";
import { ArchiveCreatorQueryService } from "./archiveCreatorQueryService";
import { ConflictError, NotFoundError, ValidationError } from "../helper/errors";

/**
 * Creating and editing an arkivbildare (the commands). Everything that makes an arkivbildare lives
 * here and only here: the structure services do not create one, they refer to an existing one by id.
 *
 * The columns of archive_creators are checked and written here (the pure rules are in
 * archiveCreatorRules). The fields of the page are handled by ArchiveCreatorFieldService, and the
 * page that is sent back is built by ArchiveCreatorQueryService; both are injected.
 *
 * An arkivbildare cannot have the same name as another one under the same parent (the top level counts
 * as one parent): checked when creating, renaming and moving. The same name under another parent is fine.
 *
 * Every command is one transaction: everything is checked first, then written, then one row is added
 * to change_log.
 */
export class ArchiveCreatorService {
    constructor(
        private readonly uow: UnitOfWork,
        private readonly fields: ArchiveCreatorFieldService,
        private readonly queries: ArchiveCreatorQueryService,
    ) {}

    // --- create -----------------------------------------------------------------------------

    async create(request: CreateArchiveCreatorRequest): Promise<ArchiveCreatorDetails> {
        const created = await this.uow.run((repos) => this.createIn(repos, request));
        return this.queries.getDetails(created.id);
    }

    private async createIn(repos: Repositories, request: CreateArchiveCreatorRequest): Promise<ArchiveCreator> {
        const input = request.creator;
        const userId = request.createdBy;

        const name = cleanText(input.name);
        if (!name) throw new ValidationError("Archive creator name is required.");
        assertYearRange(input.startYear, input.endYear);
        if (input.parentId !== undefined && input.parentId !== null) {
            await assertValidParent(repos.archiveCreators, null, input.parentId);
        }
        await assertNameFree(repos.archiveCreators, name, input.parentId ?? null, null);
        const externalId = cleanText(input.externalId);
        if (externalId !== null) await this.assertExternalIdFree(repos, externalId, null);

        // Everything is checked before the first row is written; required fields must all be there.
        const layout = await this.fields.loadLayout(repos);
        const prepared = await this.fields.prepare(repos, layout, input.fields, true, userId);

        const now = new Date();
        const creator = await repos.archiveCreators.create({
            parentId: input.parentId ?? null,
            creatorType: input.creatorType ?? "corporate",
            name,
            startYear: input.startYear ?? null,
            endYear: input.endYear ?? null,
            description: cleanText(input.description),
            externalId,
            isPublished: input.isPublished ?? false,
            isUnderWork: input.isUnderWork ?? false,
            createdAt: now,
            createdBy: userId,
            updatedAt: now,
            updatedBy: userId,
        });

        await this.fields.write(repos, creator.id, prepared, [...prepared.byKey.keys()]);
        await this.logChange(repos, creator.id, "create", null, { name, parentId: creator.parentId ?? null }, userId);
        return creator;
    }

    // --- edit -------------------------------------------------------------------------------

    async edit(request: EditArchiveCreatorRequest): Promise<ArchiveCreatorDetails> {
        await this.uow.run((repos) => this.editIn(repos, request));
        return this.queries.getDetails(request.archiveCreatorId);
    }

    private async editIn(repos: Repositories, request: EditArchiveCreatorRequest): Promise<void> {
        const creator = await repos.archiveCreators.findById(request.archiveCreatorId);
        if (!creator) throw new NotFoundError(`Archive creator ${request.archiveCreatorId} was not found`);
        const { changes: input, updatedBy: userId } = request;

        // 1. the columns: which change, and is that allowed
        const columns = planColumnChanges(creator, input);
        assertYearRange(...yearsAfter(creator, columns.changes));
        if (typeof columns.changes.parentId === "number") {
            await assertValidParent(repos.archiveCreators, creator.id, columns.changes.parentId);
        }
        // The name is checked when the arkivbildare is renamed or moved to another parent.
        if ("name" in columns.changes || "parentId" in columns.changes) {
            await assertNameFree(
                repos.archiveCreators,
                (columns.changes.name as string | undefined) ?? creator.name,
                "parentId" in columns.changes ? (columns.changes.parentId as number | null) : creator.parentId ?? null,
                creator.id,
            );
        }
        if (typeof columns.changes.externalId === "string") {
            await this.assertExternalIdFree(repos, columns.changes.externalId, creator.id);
        }

        // 2. the fields: which change
        const layout = await this.fields.loadLayout(repos);
        const prepared = await this.fields.prepare(repos, layout, input.fields, false, userId);
        const fieldChanges = await this.fields.diff(repos, creator.id, prepared);

        if (Object.keys(columns.changes).length === 0 && fieldChanges.keys.length === 0) return; // nothing to write or log

        // 3. write
        await repos.archiveCreators.update(creator.id, {
            ...(columns.changes as unknown as Partial<ArchiveCreator>),
            updatedAt: new Date(),
            updatedBy: userId,
        });
        await this.fields.write(repos, creator.id, prepared, fieldChanges.keys);

        // 4. traceability
        const hasFields = fieldChanges.keys.length > 0;
        await this.logChange(repos, creator.id, "update",
            { ...columns.oldValues, ...(hasFields ? { fields: fieldChanges.before } : {}) },
            { ...columns.newValues, ...(hasFields ? { fields: fieldChanges.after } : {}) },
            userId);
    }

    // --- helpers ------------------------------------------------------------------------------

    private async assertExternalIdFree(repos: Repositories, externalId: string, selfId: number | null): Promise<void> {
        const other = await repos.archiveCreators.findByExternalId(externalId);
        if (other && other.id !== selfId) {
            throw new ConflictError(`An archive creator with external id '${externalId}' already exists`);
        }
    }

    private async logChange(
        repos: Repositories, creatorId: number, action: "create" | "update",
        oldValue: unknown, newValue: unknown, userId: number | null,
    ): Promise<void> {
        await repos.changeLog.record({
            entityType: "archive_creator",
            entityId: creatorId,
            structureId: null,
            action,
            oldValue: oldValue === null ? null : JSON.stringify(oldValue),
            newValue: JSON.stringify(newValue),
            comment: null,
            changedBy: userId,
        });
    }
}
