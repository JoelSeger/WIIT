import { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import { StructureTypeProperty } from "../models/property/structureTypeProperty";
import { ConflictError, NotFoundError, NotImplemented } from "../helper/errors";
import { IPropertyRepo, PropertyOwner } from "../services/propertyService";

export class StructureTypePropertiesRepository extends CrudRepository<StructureTypeProperty> implements IPropertyRepo<StructureTypeProperty> {
    constructor(knex: Knex) { super(knex, "structure_type_properties") }

    async list(owner: PropertyOwner): Promise<StructureTypeProperty[]> {
        if (owner.kind !== "structure_type") throw new ConflictError(`PropertyOwner needs to be of type 'structure_type' to list all 'structure_type_properties'!`);
        const properties = await this.qb()
            .where({ structureType: owner.structureType })
            .select('*');

        if (!properties) throw new NotFoundError(`Property with owner: ${owner} could not be found!`);

        return properties as StructureTypeProperty[];
    }

    async findOneProperty(owner: PropertyOwner, propertyDefinitionId: number): Promise<StructureTypeProperty | undefined> {
        if (owner.kind !== "structure_type") throw new ConflictError(`PropertyOwner needs to be of type 'structure_type' to find one 'structure_type_properties'!`);
        const property = await this.qb()
            .where({
                structureType: owner.structureType,
                propertyDefinitionId: propertyDefinitionId
            })
            .first();

        if (!property) throw new NotFoundError(`Property with id: ${propertyDefinitionId} could not be found!`);

        return property as StructureTypeProperty;
    }
    async insert(owner: PropertyOwner, property: Omit<StructureTypeProperty, "structureType">, tabKey?: string): Promise<void> {
        if (owner.kind !== "structure_type") throw new ConflictError("PropertyOwner needs to be of type 'structure_type' in order to insert a tab into 'structure_type_properties'");
        await this.qb()
            .insert({
                structureType: owner.structureType,
                propertyDefinitionId: property.propertyDefinitionId,
                tabKey: tabKey ?? property.tabKey,
                groupKey: property.groupKey,
                sortOrder: property.sortOrder,
                isRequired: property.isRequired ?? true,
                labelOverride: property.labelOverride
            })
    }

    async updateSortOrder(owner: PropertyOwner, propertyDefinitionId: number, sortOrder: number): Promise<void> {
        if (owner.kind !== "structure_type") throw new ConflictError(`PropertyOwner needs to be of type 'structure_type' to update 'structure_type_properties'!`);
        await this.qb()
            .where({
                structureType: owner.structureType,
                propertyDefinitionId: propertyDefinitionId
            })
            .update({ sortOrder: sortOrder });
    }
;

    async deleteProperty(owner: PropertyOwner, propertyDefinitionId: number): Promise<number> {
        if (owner.kind !== "structure_type") throw new ConflictError(`PropertyOwner needs to be of type 'structure_type' to delete 'structure_type_properties'!`);
        const rows = await this.qb()
            .where({
                structureType: owner.structureType,
                propertyDefinitionId: propertyDefinitionId
            })
            .delete();
        return rows;
    }
}
