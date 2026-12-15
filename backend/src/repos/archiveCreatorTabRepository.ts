import { Knex } from "knex";
import { ArchiveCreatorTab } from "../models/tabTypes";
import { CrudRepository } from "./crudRepository";
import { ITabRepo, TabOwner } from "../services/tabService";
import { ConflictError, NotFoundError, NotImplemented } from "../helper/errors";
import { PropertyTab } from "../models/property/propertyTab";

export class ArchiveCreatorTabRepository extends CrudRepository<ArchiveCreatorTab> implements ITabRepo {
    constructor(knex: Knex) { super(knex, "archive_creator_tabs") };

    async listByOwner(owner: TabOwner): Promise<PropertyTab[]> {
        const tabs = await this.qb()
            .where({ owner: owner })
            .select('*');

        if (!tabs) throw new NotFoundError(`No tabs with owner: ${owner} found`)

        return tabs as PropertyTab[];
    }

    async findOneTab(tabKey: string): Promise<PropertyTab | undefined> {
        const tab = await this.qb()
            .where({ key: tabKey })
            .first();

        if (!tab) throw new NotFoundError(`Tab with key: ${tabKey} could not be found!`);

        return tab as PropertyTab;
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
            .insert({ sortOrder: sortOrder });
    }

    async deleteTab(tabKey: string): Promise<number> {
        const rows = await this.qb()
            .where({ key: tabKey })
            .delete<number>();
        return rows;
    }
}
