import { Knex } from "knex";
import { ArchiveCreatorProperty } from "../models/property/archiveCreatorProperty";
import { CrudRepository } from "./crudRepository";
import { ConflictError, NotFoundError, NotImplemented } from "../helper/errors";
import { IPropertyRepo, PropertyOwner } from "../services/propertyService";
import { PropertyDefinitionRepository } from "./propertyDefinitionRepository";

export class ArchiveCreatorPropertiesRepository extends CrudRepository<ArchiveCreatorProperty> implements IPropertyRepo<ArchiveCreatorProperty> {
    constructor(knex: Knex) { super(knex, "archive_creator_properties") }


    async list(owner: PropertyOwner): Promise<ArchiveCreatorProperty[]> {
        if (owner.kind !== "archive_creator") throw new ConflictError(`PropertyOwner needs to be of type 'archive_creator' to list all 'archive_creator_properties'!`);
        const properties = await this.qb()
            .select('*');

        if (!properties) throw new NotFoundError(`Owner: ${owner} has no properties!`);

        return properties as ArchiveCreatorProperty[];
    }

    async findOneProperty(propertyId: number): Promise<ArchiveCreatorProperty | undefined> {
        const property = await this.qb()
            .where({ propertyDefinitionId: propertyId })
            .first();

        if (!property) throw new NotFoundError(`Property with id: ${propertyId} could not be found!`);

        return property as ArchiveCreatorProperty;
    }

    async insert(owner: PropertyOwner, property: ArchiveCreatorProperty): Promise<void> {
        if (owner.kind !== "archive_creator") throw new ConflictError("PropertyOwner needs to be of type 'archive_creator' in order to insert a tab into 'archive_creator_properties'!");
        await this.qb()
            .insert({
                PropertyDefinitionId: property.propertyDefinitionId,
                tabKey: property.tabKey,
                groupKey: property.groupKey,
                sortOrder: property.sortOrder,
                isRequired: property.isRequired,
                labelOverride: property.labelOverride
            })
    }

    async updateSortOrder(identification: string, propertyDefinitionId: number, sortOrder: number): Promise<void> {
        if (identification !== "archive_creator") throw new ConflictError("ArchiveCreatorPropertiesRepository function updateSortOrder is only allowed to be used by the archive_creator!!");
        await this.qb()
            .where({ propertyDefinitionId: propertyDefinitionId })
            .update({ sortOrder: sortOrder });
    }

    async deleteProperty(identification: string, propertyDefinitionId: number): Promise<number> {
        if (identification !== "archive_creator") throw new ConflictError("ArchiveCreatorPropertiesRepository function updateSortOrder is only allowed to be used by the archive_creator!!");
        const rows = await this.qb()
            .where({ propertyDefinitionId: propertyDefinitionId })
            .delete();
        return rows;
    }
}
