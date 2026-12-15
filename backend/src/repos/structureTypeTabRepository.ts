import { Knex } from "knex";
import { StructureTypeTab } from "../models/tabTypes";
import { CrudRepository } from "./crudRepository";
import { ConflictError, NotFoundError, NotImplemented } from "../helper/errors";
import { ITabRepo, TabOwner } from "../services/tabService";
import { PropertyTab } from "../models/property/propertyTab";

export class StructureTypeTabRepository extends CrudRepository<StructureTypeTab> implements ITabRepo {
    constructor(knex: Knex) { super(knex, "structure_type_tabs") };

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
        if (owner.kind !== "structure_type") throw new ConflictError("TabOwner needs to be of type 'structure_type' in order to insert a tab into 'structure_type_tabs'")
        await this.qb()
            .insert({
                structureType: owner.structureType,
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
