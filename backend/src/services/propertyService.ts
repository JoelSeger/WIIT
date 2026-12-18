import { UnitOfWork } from "../config/db";
import { ConflictError, isForeignKeyViolation, NotFoundError, NotImplemented } from "../helper/errors";
import { FieldDefinition, PropertyDefinition } from "../models/property/propertyDefinition";
import { Repositories } from "../repos/repositories";

export type PropertyOwner =
    | { kind: "node_type", nodeTypeId: number }
    | { kind: "structure_type", structureType: string }
    | { kind: "archive_creator" };

export interface IPropertyRepo<T> {
    list(owner: PropertyOwner, property: Omit<T, "id">): Promise<T[]>;
    findOneProperty(propertyId: number): Promise<T | undefined>;
    insert(owner: PropertyOwner, property: T): Promise<void>;
    updateSortOrder(indetification: number | string | null, propertyDefinitionId: number, sortOrder: number): Promise<void>;
    deleteProperty(indetification: number | string | null, propertyDefinitionId: number): Promise<number>;
}

// Uses FieldDefinition instead of PropertyDefinition because my colleages AI
// probably had some grand hallucination or something.
export class PropertyService {
    constructor(private readonly uow: UnitOfWork) { }

    // We do it this way to preserve the repos of the UOW transaction if one is currently going on!
    private getOwnerPropertyRepo(owner: PropertyOwner, trxRepos?: Repositories) {
        switch (owner.kind) {
            case "node_type":
                if (trxRepos) {
                    return trxRepos.nodeTypeProperties;
                }
                return this.uow.repos.nodeTypeProperties;
            case "structure_type":
                if (trxRepos) {
                    return trxRepos.structureTypeProperties;
                }
                return this.uow.repos.structureTypeProperties;
            case "archive_creator":
                if (trxRepos) {
                    return trxRepos.archiveCreatorProperties;
                }
                return this.uow.repos.archiveCreatorProperties;
        }
    }

    private async listByOwner(owner: PropertyOwner, trxRepos?: Repositories): Promise<FieldDefinition[]> {
        const propertyTypeRepo = this.getOwnerPropertyRepo(owner, trxRepos);

        const propertyTypes = await propertyTypeRepo.list(owner);
        const ids = [...new Set(propertyTypes.map((property) => property.propertyDefinitionId))];

        var properties: FieldDefinition[];

        if (trxRepos) {
            properties = await trxRepos.propertyDefinitions.findByIds(ids);
        } else {
            properties = await this.uow.repos.propertyDefinitions.findByIds(ids);
        }

        if (!properties) throw new NotFoundError(`No properties with owner: ${owner} found!`);

        return properties as FieldDefinition[];
    }

    // if data_type === 'enum' insert a propertyOption to descirbe it!
    async createProperty(property: Omit<FieldDefinition, "id">): Promise<FieldDefinition> { }

    async deleteProperty(propertyId: number): Promise<FieldDefinition> {
        try {
            return await this.uow.repos.propertyDefinitions.deleteProperty(propertyId);
        } catch (err) {
            if (isForeignKeyViolation(err)) {
                throw new ConflictError(`Property ${propertyId} is in use and cannot be deleted; disable it instead!`);
            }
            throw err;
        }
    }

    async editProperty(property: Partial<Omit<FieldDefinition, "id">>): Promise<FieldDefinition> {
        const edited = await this.uow.repos.propertyDefinitions.editProperty(property);
        return edited;
    }

    async setPropertyActive(isActive: boolean): Promise<FieldDefinition> {
        const updatedTab = await this.uow.repos.propertyDefinitions.editProperty({ isActive: isActive });
        return updatedTab;
    }

    async attachPropertyToOwner(trxRepos: Repositories, owner: PropertyOwner, propertyId: number, sortOrder?: number): Promise<void> {
        const property = trxRepos.propertyDefinitions.findOne(propertyId);
        const propertyTypeRepo = this.getOwnerPropertyRepo(owner);

        if (!property) throw new NotFoundError(`Property ${propertyId} does not exist!`);

        const existing = await this.listByOwner(owner);
        const alreadyAttached = existing.some((row) => row.id === propertyId);
        if (alreadyAttached) throw new ConflictError(`Property ${propertyId} is already attached to this owner!`);

        var localSort = 0;

        for (let property in existing) {
            if(property.sort)
        }

        await this.attachPropertyToTab(owner, property, tabKey);
    }

    async attachPropertyToTab(owner: PropertyOwner, property: FieldDefinition, tabKey: string): Promise<void> {
        throw new NotImplemented("PropertyService function attachPropertyToTab is not yet implemented!");
    }


}
