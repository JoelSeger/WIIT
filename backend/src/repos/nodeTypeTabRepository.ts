import { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import { ITabRepo, TabOwner } from "../services/tabService";
import { ConflictError, NotFoundError } from "../helper/errors";
import { NodeTypeTab } from "../models/node/nodeTypeTab";

export class NodeTypeTabRepository extends CrudRepository<NodeTypeTab> implements ITabRepo<NodeTypeTab> {
    constructor(knex: Knex) { super(knex, "node_type_tabs") };

    async list(owner: TabOwner): Promise<NodeTypeTab[]> {
        if (owner.kind !== "node_type") throw new ConflictError("TabOwner needs to be of type 'node_type' to list all 'node_type_tabs'")
        const tabs = await this.qb()
            .where({ nodeTypeId: owner.nodeTypeId })
            .select('*');

        if (!tabs) throw new NotFoundError(`Tabs with owner: ${owner} could not be found!`);

        return tabs as NodeTypeTab[];
    }

    async findOneTab(owner: TabOwner, tabKey: string): Promise<NodeTypeTab | undefined> {
        if (owner.kind !== "node_type") throw new ConflictError("TabOwner needs to be of type 'node_type' to find one 'node_type_tabs'")
        const tab = await this.qb()
            .where({
                nodeTypeId: owner.nodeTypeId,
                tabKey: tabKey
            })
            .first();

        if (!tab) throw new NotFoundError(`Tab with key: ${tabKey} could not be found!`);

        return tab as NodeTypeTab;
    }

    async insert(owner: TabOwner, tabKey: string, sortOrder: number): Promise<NodeTypeTab> {
        if (owner.kind !== "node_type") throw new ConflictError("TabOwner needs to be of type 'node_type' in order to insert a tab into 'node_type_tabs'");
        const [tab] = await this.qb()
            .insert({
                nodeTypeId: owner.nodeTypeId,
                tabKey: tabKey,
                sortOrder: sortOrder
            })
            .returning('*');

        if (!tab) throw new ConflictError(`Could not create tab: ${tabKey}`);

        return tab as NodeTypeTab;
    }

    async updateSortOrder(owner: TabOwner, tabKey: string, sortOrder: number): Promise<void> {
        if (owner.kind !== "node_type") throw new ConflictError("TabOwner needs to be of type 'node_type' to update 'node_type_tabs'")
        await this.qb()
            .where({
                nodeTypeId: owner.nodeTypeId,
                tabKey: tabKey
            })
            .update({ sortOrder: sortOrder });
    }

    async deleteTab(owner: TabOwner, tabKey: string): Promise<number> {
        if (owner.kind !== "node_type") throw new ConflictError("TabOwner needs to be of type 'node_type' to delete 'node_type_tabs'")
        const rows = await this.qb()
            .where({
                nodeTypeId: owner.nodeTypeId,
                tabKey: tabKey
            })
            .delete();
        return rows;
    }
}
