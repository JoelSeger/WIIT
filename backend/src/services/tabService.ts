import { serialize } from "v8";
import { UnitOfWork } from "../config/db";
import { ConflictError, isForeignKeyViolation, NotFoundError, NotImplemented, ValidationError } from "../helper/errors";
import { PropertyTab } from "../models/property/propertyTab";
import { Repositories } from "../repos/repositories";

export type TabOwner =
    | { kind: "node_type", nodeTypeId: number }
    | { kind: "structure_type", structureType: string }
    | { kind: "archive_creator" };

export interface ITabRepo<T> {
      list(owner: TabOwner): Promise<T[]>;
      findOneTab(owner: TabOwner, tabKey: string): Promise<T | undefined>;
      insert(owner: TabOwner, tabKey: string, sortOrder: number): Promise<T>;
      updateSortOrder(owner: TabOwner, tabKey: string, sortOrder: number): Promise<void>;
      deleteTab(owner: TabOwner, tabKey: string): Promise<number>;
}

export class TabService {
    constructor(private readonly uow: UnitOfWork) { }

    private generateKey(label: string): string {
      if (label.length > 30) throw new ConflictError(`Label: ${label} is too long! Labels may not exceed 30 characters`);
      const baseKey = label
        .toLowerCase()
        .trim()
        .split(" ").join("_")
        .split("å").join("a")
        .split("ä").join("a")
        .split("ö").join("o")
        .replace(/[^a-z0-9]/g, '');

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

    // We do it this way to preserve the repos of the UOW transaction if one is currently going on!
    private getOwnerTabRepo(owner: TabOwner, trxRepos?: Repositories) {
        switch(owner.kind) {
            case "node_type":
                if (trxRepos) {
                    return trxRepos.nodeTabs;
                }
                return this.uow.repos.nodeTabs;
            case "structure_type":
                if (trxRepos) {
                    return trxRepos.structureTabs;
                }
                return this.uow.repos.structureTabs;
            case "archive_creator":
                if (trxRepos) {
                    return trxRepos.archiveCreatorTabs;
                }
                return this.uow.repos.archiveCreatorTabs;
        }
    }

    private async getGlobalSortOrder(repos: Repositories): Promise<number> {
        const tabs = await repos.tabs.list();
        const sortOrder = Math.max(0, ...tabs.map(p => p.sortOrder)) + 10;
        return sortOrder;
    }

    private async listByOwner(owner: TabOwner, trxRepos?: Repositories): Promise<PropertyTab[]> {
        const tabTypeRepo = this.getOwnerTabRepo(owner, trxRepos);

        const tabTypes = await tabTypeRepo.list(owner);
        const keys = [...new Set(tabTypes.map((tab) => tab.tabKey))];

        var tabs: PropertyTab[] = [];

        if (trxRepos) {
            tabs = await trxRepos.tabs.findTabsByKeys(keys);
        } else {
            tabs = await this.uow.repos.tabs.findTabsByKeys(keys);
        }

        if (!tabs) throw new NotFoundError(`No tabs with owner: ${owner} found!`);

        return tabs as PropertyTab[];
    }

    async listAll(): Promise<PropertyTab[]> {
        return await this.uow.repos.tabs.list();
    }

    async listForOwner(owner: TabOwner): Promise<PropertyTab[]> {
        const repo = this.getOwnerTabRepo(owner);
        const ownerTabs = await repo.list(owner);
        const keys = ownerTabs.map((tab) => tab.tabKey);
        const tabs = await this.uow.repos.tabs.findTabsByKeys(keys);
        tabs.sort((a, b) => a.sortOrder - b.sortOrder);
        return tabs;
    }

    async createTab(userId: number, input: { label: string, isActive?: boolean, owner?: TabOwner }): Promise<PropertyTab> {
        const label = input.label.trim();
        if (!label) {
            throw new ValidationError("Tab label is required!");
        }

        return this.uow.run(async (repos) => {
            const key = await this.generateUniqueKey(label);
            const sortOrder = await this.getGlobalSortOrder(repos);

            const created = await repos.tabs.createTab({
                key,
                label,
                sortOrder: sortOrder,
                isActive: input.isActive ?? true
            });

            await repos.changeLog.record({
                entityType: "property_tabs",
                //This is super stupid I know
                entityId: 0,
                structureId: null,
                action: "create",
                oldValue: null,
                newValue: JSON.stringify(created),
                comment: null,
                changedBy: userId
            })

            if (input.owner) {
                await this.attachTabToOwner(repos, input.owner, key, sortOrder);
            }

            return created;
        })
    }

  async renameTab(userId: number, key: string, label: string): Promise<PropertyTab> {
    return await this.uow.run(async (repos) => {
      const trimmed = label.trim();
      if (!trimmed) {
          throw new ValidationError("Tab label is required!")
      }
      const original = await repos.tabs.findTabByKey(key);
      const edited = await repos.tabs.editTab(key, { label: trimmed })
      await repos.changeLog.record({
          entityType: "property_tabs",
          entityId: 0,
          structureId: null,
          action: "update",
          oldValue: JSON.stringify(original),
          newValue: JSON.stringify(edited),
          comment: null,
          changedBy: userId
      })
      return edited
    })
  }

  async setTabActive(userId: number, key: string, isActive: boolean): Promise<PropertyTab> {
    return await this.uow.run(async (repos) => {
      const original = await repos.tabs.findTabByKey(key);
      if (original.kind === "fields") throw new ConflictError("Only tabs with kind: 'fields' are allowed to be turned off");
      const edited = await repos.tabs.editTab(key, { isActive: isActive });
      await repos.changeLog.record({
          entityType: "property_tab",
          entityId: 0,
          structureId: null,
          action: "update",
          oldValue: JSON.stringify(original),
          newValue: JSON.stringify(edited),
          comment: null,
          changedBy: userId
      })
      return edited;
    })
  }

    async attachTab(owner: TabOwner, key: string): Promise<void> {
        return await this.uow.run(async (repos) => {
            await this.attachTabToOwner(repos, owner, key);
        })
    }

    async detachTab(userId: number, owner: TabOwner, key: string): Promise<void> {
        return await this.uow.run(async (repos) => {
            const repo = this.getOwnerTabRepo(owner, repos);
            const original = await repos.tabs.findTabByKey(key);
            const effectedRows = await repo.deleteTab(owner, key);
            await repos.changeLog.record({
                entityType: "property_tab",
                entityId: 0,
                structureId: null,
                action: "delete",
                oldValue: JSON.stringify(original),
                newValue: null,
                comment: null,
                changedBy: userId
            })
        })
    }

    private async attachTabToOwner(trxRepos: Repositories, owner: TabOwner, tabKey: string, sortOrder?: number): Promise<void> {
        const tab = await trxRepos.tabs.findTabByKey(tabKey);

        if (!tab) throw new NotFoundError(`Tab '${tabKey}' does not exist!`);

        await this.attachTabInTx(trxRepos, owner, tab, sortOrder);
    }

    private async attachTabInTx(trxRepos: Repositories, owner: TabOwner, tab: PropertyTab, explicitSortOrder: number | undefined): Promise<void> {
        const tabTypeRepo = this.getOwnerTabRepo(owner, trxRepos);

        const existing = await this.listByOwner(owner, trxRepos);
        const alreadyAttached = existing.some((row) => row.key === tab.key);
        if (alreadyAttached) throw new ConflictError(`Tab '${tab.key}' is already attached to this owner!`);

        var maxSort = 0;

        for (let tab of existing) {
            if (tab.sortOrder > maxSort) maxSort = tab.sortOrder;
        }

        const sortOrder = explicitSortOrder ?? (maxSort + 10);

        await tabTypeRepo.insert(owner, tab.key, sortOrder);

        if (owner.kind === "node_type" && tab.kind == "activities") {
            await trxRepos.nodeTypes.setHasActivities?.(owner.nodeTypeId, true);
        }
    }
}
