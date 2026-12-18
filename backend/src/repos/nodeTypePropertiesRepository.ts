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

    async insert(owner: PropertyOwner, property: Omit<NodeTypeProperty, "nodeTypeId">): Promise<void> {
        if (owner.kind !== "node_type") throw new ConflictError("PropertyOwner needs to be of type 'node_type' in order to insert a tab into 'node_type_properties'");
        await this.qb()
            .insert({
                nodeTypeId: owner.nodeTypeId,
                propertyDefinitionId: property.propertyDefinitionId,
                tabKey: property.tabKey,
                groupKey: property.groupKey,
                sortOrder: property.sortOrder,
                isRequired: property.isRequired,
                labelOverride: property.labelOverride
        })
    }

    async updateSortOrder(nodeTypeId: number, propertyDefinitionId: number, sortOrder: number): Promise<void> {
        await this.qb()
            .where({
                nodeTypeId: nodeTypeId,
                propertyDefinitionId: propertyDefinitionId
            })
            .insert({ sortOrder: sortOrder });
    }

    async deleteProperty(nodeTypeId: number): Promise<number> {
        const rows = await this.qb()
            .where({ nodeTypeId: nodeTypeId })
            .delete();
        return rows;
    }
}
