import { UnitOfWork } from "../config/db";
import { ConflictError, isForeignKeyViolation, NotFoundError, NotImplemented, ValidationError } from "../helper/errors";
import { PropertyTab } from "../models/property/propertyTab";
import { NodeTypeTabRepository } from "../repos/nodeTypeTabRepository";

export type TabOwner =
    | { kind: "node_type", nodeTypeId: number }
    | { kind: "structure_type", structureType: string }
    | { kind: "archive_creator" };

export interface ITabRepo {
      listByOwner(owner: TabOwner): Promise<PropertyTab[]>;
      findOneTab(tabKey: string): Promise<PropertyTab | undefined>;
      insert(owner: TabOwner, tabKey: string, sortOrder: number): Promise<void>;
      updateSortOrder(tabKey: string, sortOrder: number): Promise<void>;
      deleteTab(tabKey: string): Promise<number>;
}

export class TabService {
    constructor(private readonly uow: UnitOfWork) { }

    private generateKey(label: string): string {
      const baseKey = label
        .toLowerCase()
        .trim()
        .split(" ").join("_")
        .split("å").join("a")
        .split("ä").join("a")
        .split("ö").join("o");

      return baseKey;
    }

    private async generateUniqueKey(label: string): Promise<string> {
        const baseKey = this.generateKey(label);
        let candidateKey = baseKey;
        let suffix = 2;

        while (await this.uow.repos.tabs.keyExists(candidateKey)) {
            candidateKey = `${baseKey}_${suffix}`;
            suffix += 1;
        }

        return candidateKey;
    }

    private getOwnerTabRepo(owner: TabOwner): ITabRepo {
        switch(owner.kind) {
            case "node_type":
                return this.uow.repos.nodeTabs;
            case "structure_type":
                return this.uow.repos.structureTabs;
            case "archive_creator":
                return this.uow.repos.archiveCreatorTabs;
        }
    }

    private async getSortOrder(owner: TabOwner): Promise<{sortOrder: {max: number, normal: number}}> {
        const repo = this.getOwnerTabRepo(owner);

        const order = await repo.
    }

    async createTab(input: { label: string, isActive?: boolean, owner?: TabOwner }): Promise<PropertyTab> {
        const label = input.label.trim();
        if (!label) {
            throw new ValidationError("Tab label is required!");
        }

        return this.uow.run(async (repos) => {
            const key = await this.generateUniqueKey(label);

            const created = await repos.tabs.createTab({
                key,
                label,
                // TODO: DECIDE ON HOW SORT ORDER SHOULD BE DONE! NOT SURE!
                sortOrder: nextSortOrder,
                isActive: input.isActive ?? true
            });

            if (input.owner) {
                await this.attachTabToOwner(input.owner, key, undefined);
            }

            return created;
        })
    }

    async deleteTab(key: string): Promise<PropertyTab> {
        try {
            return await this.uow.repos.tabs.deleteTab(key);
        } catch (err) {
            if (isForeignKeyViolation(err)) {
                throw new ConflictError(`Tab '${key}' is in use and cannot be deleted; disable it instead`);
            }
            throw err;
        }
    }

    async renameTab(key: string, label: string): Promise<PropertyTab> {
        const trimmed = label.trim();
        if (!trimmed) {
            throw new ValidationError("Tab label is required!")
        }
        return this.uow.repos.tabs.editTab(key, { label: label })
    }

    async setTabActive(): Promise<PropertyTab> {
        throw new NotImplemented("TabService function setTabActive is not implemented yet!")
    }

    async attachTabToOwner(owner: TabOwner, tabKey: string, sortOrder?: number): Promise<void> {
        const tab = await this.uow.repos.tabs.findTabByKey(tabKey);

        if (!tab) throw new NotFoundError(`Tab '${tabKey}' does not exist!`);

        await this.uow.run(async (repos) => {
            await this.attachTabInTx(owner, tabKey, sortOrder);
        })
    }

    private async attachTabInTx(owner: TabOwner, tabKey: string, sortOrder: number): Promise<void> {
        const repo = this.getOwnerTabRepo(owner);

        const existing = await repo.listByOwner(owner);
        const alreadyAttached = existing.some((row) => row.key === tabKey);
        if (alreadyAttached) throw new ConflictError(`Tab '${tabKey}' is already attached to this owner!`);

        await repo.insert(owner, tabKey, sortOrder);
    }
}
