import { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import { StructureTypeProperty } from "../models/property/structureTypeProperty";
import { NotImplemented } from "../helper/errors";

export class StructureTypePropertiesRepository extends CrudRepository<StructureTypeProperty> {
    constructor(knex: Knex) {super(knex, "structure_type_properties")}

    async createProperty() {
        throw new NotImplemented("StructureTypePropertiesRepository function createProperty not implemented yet!");
    }

    async deleteProperty() {
        throw new NotImplemented("StructureTypePropertiesRepository function deleteProperty not implemented yet!");
    }

    async editProperty() {
        throw new NotImplemented("StructureTypePropertiesRepository function editProperty not implemented yet!");
    }

}
