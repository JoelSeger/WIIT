import { Knex } from "knex";
import { NodeTypeTab } from "../models/tabTypes";
import { CrudRepository } from "./crudRepository";
import { ITabRepo, TabOwner } from "../services/tabService";
import { ConflictError, NotFoundError } from "../helper/errors";

export class NodeTypeTabRepository extends CrudRepository<NodeTypeTab> implements ITabRepo<NodeTypeTab> {
    constructor(knex: Knex) { super(knex, "node_type_tabs") };

    async list(owner: TabOwner): Promise<NodeTypeTab[]> {
        if (owner.kind !== "node_type") throw new ConflictError("TabOwner needs to be of type 'node_type' in order to insert a tab into 'node_type_tabs'")
        const tabs = await this.qb()
            .where({ id: owner.nodeTypeId })
            .select('*');

        if (!tabs) throw new NotFoundError(`Tabs with owner: ${owner} could not be found!`);

        return tabs as NodeTypeTab[];
    }

    async findOneTab(tabKey: string): Promise<NodeTypeTab | undefined> {
        const tab = await this.qb()
            .where({ key: tabKey })
            .first();

        if (!tab) throw new NotFoundError(`Tab with key: ${tabKey} could not be found!`);

        return tab as NodeTypeTab;
    }

    async insert(owner: TabOwner, tabKey: string, sortOrder: number) {
        if (owner.kind !== "node_type") throw new ConflictError("TabOwner needs to be of type 'node_type' in order to insert a tab into 'node_type_tabs'")
        await this.qb()
            .insert({
                nodeTypeId: owner.nodeTypeId,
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
