import { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import { ConflictError, NotFoundError, NotImplemented } from "../helper/errors";
import { ITabRepo, TabOwner } from "../services/tabService";
import { StructureTypeTab } from "../models/structure/structureTypeTab";

export class StructureTypeTabRepository extends CrudRepository<StructureTypeTab> implements ITabRepo<StructureTypeTab> {
    constructor(knex: Knex) { super(knex, "structure_type_tabs") };

    async list(owner: TabOwner): Promise<StructureTypeTab[]> {
        if (owner.kind !== "structure_type") throw new ConflictError("TabOwner needs to be of type 'structure_type' to list all 'structure_type_tabs'")
        const tabs = await this.qb()
            .where({ structureType: owner.structureType })
            .select('*');

        if (!tabs) throw new NotFoundError(`No tabs with owner: ${owner} found`)

        return tabs as StructureTypeTab[];
    }

    async findOneTab(owner: TabOwner, tabKey: string): Promise<StructureTypeTab | undefined> {
        if (owner.kind !== "structure_type") throw new ConflictError("TabOwner needs to be of type 'structure_type' to find one 'structure_type_tabs'")
        const tab = await this.qb()
            .where({
                structureType: owner.structureType,
                tabKey: tabKey
            })
            .first();

        if (!tab) throw new NotFoundError(`Tab with key: ${tabKey} could not be found!`);

        return tab as StructureTypeTab;
    }

    async insert(owner: TabOwner, tabKey: string, sortOrder: number): Promise<StructureTypeTab> {
        if (owner.kind !== "structure_type") throw new ConflictError("TabOwner needs to be of type 'structure_type' in order to insert a tab into 'structure_type_tabs'")
        const [tab] = await this.qb()
            .insert({
                structureType: owner.structureType,
                tabKey: tabKey,
                sortOrder: sortOrder
            })
            .returning('*');

        if (!tab) throw new ConflictError(`Could not create tab: ${tabKey}`);

        return tab as StructureTypeTab;
    }

    async updateSortOrder(owner: TabOwner, tabKey: string, sortOrder: number): Promise<void> {
        if (owner.kind !== "structure_type") throw new ConflictError("TabOwner needs to be of type 'structure_type' to update 'structure_type_tabs'")
        await this.qb()
            .where({
                structureType: owner.structureType,
                tabKey: tabKey
            })
            .update({ sortOrder: sortOrder });
    }

    async deleteTab(owner: TabOwner, tabKey: string): Promise<number> {
        if (owner.kind !== "structure_type") throw new ConflictError("TabOwner needs to be of type 'structure_type' to delete 'structure_type_tabs'")
        const rows = await this.qb()
            .where({
                structureType: owner.structureType,
                tabKey: tabKey
            })
            .delete();
        return rows;
    }
}
