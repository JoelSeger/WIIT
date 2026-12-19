import { Knex } from "knex";
import { ArchiveCreatorProperty } from "../models/property/archiveCreatorProperty";
import { CrudRepository } from "./crudRepository";
import { ConflictError, NotFoundError, NotImplemented } from "../helper/errors";
import { IPropertyRepo, PropertyOwner } from "../services/propertyService";

export class ArchiveCreatorPropertiesRepository extends CrudRepository<ArchiveCreatorProperty> implements IPropertyRepo<ArchiveCreatorProperty> {
    constructor(knex: Knex) { super(knex, "archive_creator_properties") }

    async list(owner: PropertyOwner): Promise<ArchiveCreatorProperty[]> {
        if (owner.kind !== "archive_creator") throw new ConflictError(`PropertyOwner needs to be of type 'archive_creator' to list all 'archive_creator_properties'!`);
        const properties = await this.qb()
            .select('*');

        if (!properties) throw new NotFoundError(`Owner: ${owner} has no properties!`);

        return properties as ArchiveCreatorProperty[];
    }

    async findOneProperty(owner: PropertyOwner, propertyDefinitionId: number): Promise<ArchiveCreatorProperty | undefined> {
        if (owner.kind !== "archive_creator") throw new ConflictError(`PropertyOwner needs to be of type 'archive_creator' to find one 'archive_creator_properties'!`);
        const property = await this.qb()
            .where({
                propertyDefinitionId: propertyDefinitionId
            })
            .first();

        if (!property) throw new NotFoundError(`Property with id: ${propertyDefinitionId} could not be found!`);

        return property as ArchiveCreatorProperty;
    }

    async insert(owner: PropertyOwner, property: ArchiveCreatorProperty, tabKey?: string): Promise<void> {
        if (owner.kind !== "archive_creator") throw new ConflictError("PropertyOwner needs to be of type 'archive_creator' in order to insert a tab into 'archive_creator_properties'!");
        await this.qb()
            .insert({
                propertyDefinitionId: property.propertyDefinitionId,
                tabKey: tabKey ?? property.tabKey,
                groupKey: property.groupKey,
                sortOrder: property.sortOrder,
                isRequired: property.isRequired,
                labelOverride: property.labelOverride
            })
    }

    async updateSortOrder(owner: PropertyOwner, propertyDefinitionId: number, sortOrder: number): Promise<void> {
        if (owner.kind !== "archive_creator") throw new ConflictError("ArchiveCreatorPropertiesRepository function updateSortOrder is only allowed to be used by the archive_creator!!");
        await this.qb()
            .where({ propertyDefinitionId: propertyDefinitionId })
            .update({ sortOrder: sortOrder });
    }

    async deleteProperty(owner: PropertyOwner, propertyDefinitionId: number): Promise<number> {
        if (owner.kind !== "archive_creator") throw new ConflictError("ArchiveCreatorPropertiesRepository function updateSortOrder is only allowed to be used by the archive_creator!!");
        const rows = await this.qb()
            .where({ propertyDefinitionId: propertyDefinitionId })
            .delete();
        return rows;
    }
}
