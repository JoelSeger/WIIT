import { Knex } from "knex";
import { CrudRepository } from "./crudRepository"
import { PropertyTab } from "../models/property/propertyTab";
import { ConflictError, NotFoundError } from "../helper/errors";

export class PropertyTabRepository extends CrudRepository<PropertyTab> {
  constructor(knex: Knex) {
    super(knex, "property_tabs");
  }

  async list(): Promise<PropertyTab[]> {
      const tabs = await this.qb()
          .select('*');

      if (!tabs) throw new NotFoundError(`No tabs found!`);

      return tabs as PropertyTab[];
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

      return exists ? true : false;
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

  async retireTab(key: string): Promise<PropertyTab> {
      const tab = await this.findOne({ key: key });
      if (!tab) throw new NotFoundError(`Tab with key: ${key} does not exist`);
      if (tab.kind !== "fields") throw new ConflictError(`Can only retire tabs where tab.kind === 'fields'!`);

      await this.qb()
          .where({ key })
          .update("isActive", false);

      tab.isActive = false;

      return tab;
  }

    // Must only be able to edit tabs with kind = "fields"
    async editTab(key: string, edit: Partial<Pick<PropertyTab, "label" | "isActive" | "sortOrder">>) {
      const tab = await this.findTabByKey(key);
      if (tab.kind !== "fields") throw new ConflictError("Only tabs of kind 'fields' can be edited");
      await this.qb().where({ key }).update(edit);
      return this.findTabByKey(key);
    }
}
