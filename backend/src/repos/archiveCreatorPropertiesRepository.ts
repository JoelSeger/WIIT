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

    async findOneProperty(propertyId: number): Promise<ArchiveCreatorProperty | undefined> {
        const property = await this.qb()
            .where({ propertyDefinitionId: propertyId })
            .first();

        if (!property) throw new NotFoundError(`Property with id: ${propertyId} could not be found!`);

        return property as ArchiveCreatorProperty;
    }

    async insert(owner: PropertyOwner, id: number, sortOrder: number): Promise<void> {
        throw new Error("Method not implemented.");
    }

    async updateSortOrder(id: number, sortOrder: number): Promise<void> {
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
