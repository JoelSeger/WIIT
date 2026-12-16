import { Knex } from "knex";
import { ArchiveCreatorProperty } from "../models/property/archiveCreatorProperty";
import { CrudRepository } from "./crudRepository";
import { NotImplemented } from "../helper/errors";
import { IPropertyRepo, PropertyOwner } from "../services/propertyService";
import { PropertyDefinition } from "../models/property/propertyDefinition";

export class ArchiveCreatorPropertiesRepository extends CrudRepository<ArchiveCreatorProperty> implements IPropertyRepo {
    constructor(knex: Knex) { super(knex, "archive_creator_properties") }


    listByOwner(owner: PropertyOwner): Promise<PropertyDefinition[]> {
        throw new Error("Method not implemented.");
    }

    findOneProperty(id: number): Promise<PropertyDefinition | undefined> {
        throw new Error("Method not implemented.");
    }

    insert(owner: PropertyOwner, id: number, sortOrder: number): Promise<void> {
        throw new Error("Method not implemented.");
    }

    updateSortOrder(id: number, sortOrder: number): Promise<void> {
        throw new Error("Method not implemented.");
    }
;

    async createProperty() {
        throw new NotImplemented("ArchiveCreatorPropertiesRepository function createProperty not implemented yet!");
    }

    async deleteProperty(id: null, propertyDefinitionId: number): Promise<number> {
        throw new NotImplemented("ArchiveCreatorPropertiesRepository function deleteProperty not implemented yet!");
    }

    async editProperty() {
        throw new NotImplemented("ArchiveCreatorPropertiesRepository function editProperty not implemented yet!");
    }
}
