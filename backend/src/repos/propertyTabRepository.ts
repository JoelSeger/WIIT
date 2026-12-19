import { Knex } from "knex";
import { CrudRepository } from "./crudRepository"
import { PropertyTab } from "../models/property/propertyTab";
import { ConflictError, NotFoundError } from "../helper/errors";

export class PropertyTabRepository extends CrudRepository<PropertyTab> {
  constructor(knex: Knex) {
    super(knex, "property_tabs");
  }

  async findTabByKey(key: string): Promise<PropertyTab> {
      const tab = await this.findOne({ key: key });
      if (!tab || tab === undefined) throw new NotFoundError(`Tab with key: ${key} could not be found.`)
      return tab;
  }

  async findTabsByKeys(keys: string[]): Promise<PropertyTab[]> {
      if (keys.length === 0) return [];

      const tabs = await this.qb()
          .whereIn("key", keys);

      if (!tabs) throw new NotFoundError(`Tabs with keys: ${keys} could not be found!`);

      return tabs;
  }

  async keyExists(key: string): Promise<boolean> {
      const exists = await this.qb()
          .where({ key: key })
          .first();

      return exists;
  }

  async createTab(tab: Omit<PropertyTab, "kind">): Promise<PropertyTab> {
    const newTab: PropertyTab = {
      key: tab.key,
      label: tab.label,
      kind: "fields",
      sortOrder: tab.sortOrder,
      isActive: tab.isActive,
    };
    return await this.create(newTab);
  }

  async deleteTab(key: string): Promise<PropertyTab> {
      const tab = await this.findOne({ key: key });
      if (!tab) throw new NotFoundError(`Tab with key: ${key} does not exist`);

      await this.qb()
          .where({ key })
          .update("isActive", false);

      tab.isActive = false;

      return tab;
  }

    // Must only be able to edit tabs with kind = "fields"
    async editTab(originalTabKey: string, editedTab: Partial<Omit<PropertyTab, "key">>): Promise<PropertyTab> {
        if (editedTab.kind != "fields") throw new ConflictError(`Only the fields tab kind is allowed to be edited!`);
        const affectedRows = await this.qb()
            .where({ key: originalTabKey })
            .update({ ...editedTab });

        if (affectedRows === 0) {
            throw new NotFoundError(`Tab with key: ${originalTabKey} was not found!`);
        }

        const updatedTab = await this.findOne({ key: originalTabKey });
        if (!updatedTab) {
            throw new NotFoundError(`Tab with key: ${originalTabKey} was not found!`);
        }

        return updatedTab;
    }

    async getGlobalSortOrder(): Promise<number> {
        const rows = await this.qb()
            .count("key as CNT")
            .first();

        if (rows === undefined) throw new ConflictError('Could not retrive global sort order.')

        return Number(rows.CNT);
    }
}
