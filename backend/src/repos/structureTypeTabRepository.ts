import { Knex } from "knex";
import { StructureTypeTab } from "../models/tabTypes";
import { CrudRepository } from "./crudRepository";
import { ConflictError, NotFoundError, NotImplemented } from "../helper/errors";
import { ITabRepo, TabOwner } from "../services/tabService";

export class StructureTypeTabRepository extends CrudRepository<StructureTypeTab> implements ITabRepo<StructureTypeTab> {
    constructor(knex: Knex) { super(knex, "structure_type_tabs") };

    async list(owner: TabOwner): Promise<StructureTypeTab[]> {
        if (owner.kind !== "structure_type") throw new ConflictError("TabOwner needs to be of type 'structure_type' in order to insert a tab into 'structure_type_tabs'")
        const tabs = await this.qb()
            .where({ structureType: owner.structureType })
            .select('*');

        if (!tabs) throw new NotFoundError(`No tabs with owner: ${owner} found`)

        return tabs as StructureTypeTab[];
    }

    async findOneTab(tabKey: string): Promise<StructureTypeTab | undefined> {
        const tab = await this.qb()
            .where({ key: tabKey })
            .first();

        if (!tab) throw new NotFoundError(`Tab with key: ${tabKey} could not be found!`);

        return tab as StructureTypeTab;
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
