import { Knex } from "knex";
import { NodeTypeProperty } from "../models/property/nodeTypeProperty";
import { CrudRepository } from "./crudRepository";
import { ConflictError, NotFoundError, NotImplemented } from "../helper/errors";
import { IPropertyRepo, PropertyOwner } from "../services/propertyService";

export class NodeTypePropertiesRepository extends CrudRepository<NodeTypeProperty> implements IPropertyRepo<NodeTypeProperty> {
    constructor(knex: Knex) { super(knex, "node_type_properties") }

    async list(owner: PropertyOwner): Promise<NodeTypeProperty[]> {
        if (owner.kind !== "node_type") throw new ConflictError(`PropertyOwner needs to be of type 'node_type' to list all 'node_type_properties'!`);
        const properties = await this.qb()
            .where({ nodeTypeId: owner.nodeTypeId })
            .select('*');

        if (!properties) throw new NotFoundError(`Properties with owner: ${owner} could not be found!`);

        return properties as NodeTypeProperty[];
    }

    async findOneProperty(propertyId: number): Promise<NodeTypeProperty | undefined> {
        const property = await this.qb()
            .where({ propertyDefinitionId: propertyId })
            .first();

        if (!property) throw new NotFoundError(`Property with id: ${propertyId} could not be found!`);

        return property as NodeTypeProperty;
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
