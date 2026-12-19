import { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import { ITabRepo, TabOwner } from "../services/tabService";
import { ConflictError, NotFoundError, NotImplemented } from "../helper/errors";
import { ArchiveCreatorTab } from "../models/archive/archiveCreatorTab";

export class ArchiveCreatorTabRepository extends CrudRepository<ArchiveCreatorTab> implements ITabRepo<ArchiveCreatorTab> {
    constructor(knex: Knex) { super(knex, "archive_creator_tabs") };

    async list(owner: TabOwner): Promise<ArchiveCreatorTab[]> {
        if (owner.kind !== "archive_creator") throw new ConflictError(`PropertyOwner needs to be of type 'archive_creator' to list all 'archive_creator_tabs'!`);
        const tabs = await this.qb()
            .select('*');

        if (!tabs) throw new NotFoundError(`No tabs with owner: ${owner} found`)

        return tabs as ArchiveCreatorTab[];
    }

    async findOneTab(owner: TabOwner, tabKey: string): Promise<ArchiveCreatorTab | undefined> {
        if (owner.kind !== "archive_creator") throw new ConflictError(`PropertyOwner needs to be of type 'archive_creator' to find one 'archive_creator_tabs'!`);
        const tab = await this.qb()
            .where({ tabKey: tabKey })
            .first();

        if (!tab) throw new NotFoundError(`Tab with key: ${tabKey} could not be found!`);

        return tab as ArchiveCreatorTab;
    }

    async insert(owner: TabOwner, tabKey: string, sortOrder: number): Promise<ArchiveCreatorTab> {
        if (owner.kind !== "archive_creator") throw new ConflictError("TabOwner needs to be of type 'archive_creator' in order to insert a tab into 'archive_creator_tabs'")
        const [tab] = await this.qb()
            .insert({
                tabKey: tabKey,
                sortOrder: sortOrder
            })
            .returning('*');

        if (!tab) throw new ConflictError(`Could not create tab: ${tabKey}`)

        return tab as ArchiveCreatorTab;
    }

    async updateSortOrder(owner: TabOwner, tabKey: string, sortOrder: number): Promise<void> {
        if (owner.kind !== "archive_creator") throw new ConflictError(`PropertyOwner needs to be of type 'archive_creator' to update 'archive_creator_tabs'!`);
        await this.qb()
            .where({ tabKey: tabKey })
            .update({ sortOrder: sortOrder });
    }

    async deleteTab(owner: TabOwner, tabKey: string): Promise<number> {
        if (owner.kind !== "archive_creator") throw new ConflictError(`PropertyOwner needs to be of type 'archive_creator' to delete 'archive_creator_tabs'!`);
        const rows = await this.qb()
            .where({ tabKey: tabKey })
            .delete();
        return rows;
    }
}
