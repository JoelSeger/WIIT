import { Knex } from "knex";
import { ArchiveCreatorTab } from "../models/tabTypes";
import { CrudRepository } from "./crudRepository";
import { ITabRepo, TabOwner } from "../services/tabService";
import { ConflictError, NotFoundError, NotImplemented } from "../helper/errors";

export class ArchiveCreatorTabRepository extends CrudRepository<ArchiveCreatorTab> implements ITabRepo<ArchiveCreatorTab> {
    constructor(knex: Knex) { super(knex, "archive_creator_tabs") };

    async list(owner: TabOwner): Promise<ArchiveCreatorTab[]> {
        if (owner.kind !== "archive_creator") throw new ConflictError(`PropertyOwner needs to be of type 'archive_creator' to list all 'archive_creator_tabs'!`);
        const tabs = await this.qb()
            .select('*');

        if (!tabs) throw new NotFoundError(`No tabs with owner: ${owner} found`)

        return tabs as ArchiveCreatorTab[];
    }

    async findOneTab(tabKey: string): Promise<ArchiveCreatorTab | undefined> {
        const tab = await this.qb()
            .where({ key: tabKey })
            .first();

        if (!tab) throw new NotFoundError(`Tab with key: ${tabKey} could not be found!`);

        return tab as ArchiveCreatorTab;
    }

    async insert(owner: TabOwner, tabKey: string, sortOrder: number) {
        if (owner.kind !== "archive_creator") throw new ConflictError("TabOwner needs to be of type 'archive_creator' in order to insert a tab into 'archive_creator_tabs'")
        await this.qb()
            .insert({
                tabKey: tabKey,
                sortOrder: sortOrder
            });
    }

    async updateSortOrder(tabKey: string, sortOrder: number): Promise<void> {
        await this.qb()
            .where({ key: tabKey })
            .update({ sortOrder: sortOrder });
    }

    async deleteTab(tabKey: string): Promise<number> {
        const rows = await this.qb()
            .where({ key: tabKey })
            .delete<number>();
        return rows;
    }
}
