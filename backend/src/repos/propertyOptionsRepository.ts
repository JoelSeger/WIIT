import { Knex } from "knex"
import { PropertyOption } from "../models/property/propertyOption"
import { CrudRepository } from "./crudRepository"
import { NotImplemented } from "../services/errorService"

export class PropertyOptionsRepository extends CrudRepository<PropertyOption> {
    constructor(knex: Knex) { super(knex, "property_options") };

    async createOption(): Promise<PropertyOption> {
        throw new NotImplemented("PropertyOptionsRepository function createOption is not implemented yet!")
    }

    async deleteOption(): Promise<PropertyOption> {
        throw new NotImplemented("PropertyOptionsRepository function deleteOption is not implmeneted yet!")
    }

    async editOption(): Promise<PropertyOption> {
        throw new NotImplemented("PropertyOptionsRepository function editOption is not implemented yet!")
    }
}
