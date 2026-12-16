import { Knex } from "knex";
import { ArchiveCreatorProperty } from "../models/property/archiveCreatorProperty";
import { CrudRepository } from "./crudRepository";
import { NotImplemented } from "../helper/errors";

export class ArchiveCreatorPropertiesRepository extends CrudRepository<ArchiveCreatorProperty> {
    constructor(knex: Knex) { super(knex, "archive_creator_properties") };

    async createProperty() {
        throw new NotImplemented("ArchiveCreatorPropertiesRepository function createProperty not implemented yet!");
    }

    async deleteProperty() {
        throw new NotImplemented("ArchiveCreatorPropertiesRepository function deleteProperty not implemented yet!");
    }

    async editProperty() {
        throw new NotImplemented("ArchiveCreatorPropertiesRepository function editProperty not implemented yet!");
    }
}
