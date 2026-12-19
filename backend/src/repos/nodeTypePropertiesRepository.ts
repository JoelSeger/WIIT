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

    async findOneProperty(owner: PropertyOwner, propertyId: number): Promise<NodeTypeProperty | undefined> {
        if (owner.kind !== "node_type") throw new ConflictError(`PropertyOwner needs to be of type 'node_type' to find one 'node_type_properties'!`);
        const property = await this.qb()
            .where({
                nodeTypeId: owner.nodeTypeId,
                propertyDefinitionId: propertyId
            })
            .first();

        if (!property) throw new NotFoundError(`Property with id: ${propertyId} could not be found!`);

        return property as NodeTypeProperty;
    }

    async insert(owner: PropertyOwner, property: Omit<NodeTypeProperty, "nodeTypeId">, tabKey?: string): Promise<void> {
        if (owner.kind !== "node_type") throw new ConflictError("PropertyOwner needs to be of type 'node_type' in order to insert a tab into 'node_type_properties'");
        await this.qb()
            .insert({
                nodeTypeId: owner.nodeTypeId,
                propertyDefinitionId: property.propertyDefinitionId,
                tabKey: tabKey ?? property.tabKey,
                groupKey: property.groupKey,
                sortOrder: property.sortOrder,
                isRequired: property.isRequired,
                labelOverride: property.labelOverride
        })
    }

    async updateSortOrder(owner: PropertyOwner, propertyDefinitionId: number, sortOrder: number): Promise<void> {
        if (owner.kind !== "node_type") throw new ConflictError(`PropertyOwner needs to be of type 'node_type' to update 'node_type_properties'!`);
        await this.qb()
            .where({
                nodeTypeId: owner.nodeTypeId,
                propertyDefinitionId: propertyDefinitionId
            })
            .update({ sortOrder: sortOrder });
    }

    async deleteProperty(owner: PropertyOwner, propertyDefinitionId: number): Promise<number> {
        if (owner.kind !== "node_type") throw new ConflictError(`PropertyOwner needs to be of type 'node_type' to delete 'node_type_properties'!`);
        const rows = await this.qb()
            .where({
                nodeTypeId: owner.nodeTypeId,
                propertyDefinitionId: propertyDefinitionId
            })
            .delete();
        return rows;
    }
}
