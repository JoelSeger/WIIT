import { Knex } from "knex";
import { CrudRepository } from "./crudRepository"
import { PropertyTab } from "../models/property/propertyTab";
import { NotImplemented } from "../services/errorService";

interface CreatePropertyTabRequest {

}

export class PropertyTabRepository extends CrudRepository<PropertyTab> {
  constructor(knex: Knex) {
    super(knex, "propertyTab");
  }

  async createTab(): Promise<PropertyTab> {
    // Kind in propertyTab must always be "fields" if created by admin
    throw new NotImplemented("PropertyTabRepository function create is not implemented yet!")
  }

  async deleteTab(): Promise<PropertyTab> {
    throw new NotImplemented("PropertyTabRepository function delete is not implemented yet!")
  }

  async editTab(): Promise<PropertyTab> {
    // Must only be able to edit tabs with kind = "fields"
    throw new NotImplemented("PropertyTabRepository function edit is not implemented yet!")
  }
}
