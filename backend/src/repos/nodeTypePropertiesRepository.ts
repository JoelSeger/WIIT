import { Knex } from "knex";
import { NodeTypeProperty } from "../models/property/nodeTypeProperty";
import { CrudRepository } from "./crudRepository";
import { NotImplemented } from "../helper/errors";
import { IPropertyRepo, PropertyOwner } from "../services/propertyService";
import { PropertyDefinition } from "../models/property/propertyDefinition";

export class NodeTypePropertiesRepository extends CrudRepository<NodeTypeProperty> implements IPropertyRepo {
    constructor(knex: Knex) { super(knex, "node_type_properties") };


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
        throw new NotImplemented("NodeTypePropertiesRepository function createProperty not implemented yet!");
    }

    async deleteProperty(id: number, propertyDefinitionId: number): Promise<number> {
        throw new NotImplemented("NodeTypePropertiesRepository function deleteProperty not implemented yet!");
    }

    async editProperty() {
        throw new NotImplemented("NodeTypePropertiesRepository function editProperty not implemented yet!");
    }
}
