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

    async findOneProperty(propertyId: number): Promise<StructureTypeProperty | undefined> {
        const property = await this.qb()
            .where({ propertyDefinitionId: propertyId })
            .first();

        if (!property) throw new NotFoundError(`Property with id: ${propertyId} could not be found!`);

        return property as StructureTypeProperty;
    }
    async insert(owner: PropertyOwner, id: number, sortOrder: number): Promise<void> {
        throw new Error("Method not implemented.");
    }
    async updateSortOrder(id: number, sortOrder: number): Promise<void> {
        throw new Error("Method not implemented.");
    }
;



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
