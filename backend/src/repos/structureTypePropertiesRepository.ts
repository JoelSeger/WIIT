import { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import { StructureTypeProperty } from "../models/property/structureTypeProperty";
import { NotImplemented } from "../helper/errors";
import { IPropertyRepo, PropertyOwner } from "../services/propertyService";
import { PropertyDefinition } from "../models/property/propertyDefinition";

export class StructureTypePropertiesRepository extends CrudRepository<StructureTypeProperty> implements IPropertyRepo {
    constructor(knex: Knex) { super(knex, "structure_type_properties") };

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

    async createProperty() {
        throw new NotImplemented("StructureTypePropertiesRepository function createProperty not implemented yet!");
    }

    async deleteProperty(id: string): Promise<number> {
        throw new NotImplemented("StructureTypePropertiesRepository function deleteProperty not implemented yet!");
    }

    async editProperty() {
        throw new NotImplemented("StructureTypePropertiesRepository function editProperty not implemented yet!");
    }

}
