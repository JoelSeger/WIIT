import { UnitOfWork } from "../config/db";
import { ConflictError, isForeignKeyViolation, NotFoundError, NotImplemented } from "../helper/errors";
import { ArchiveCreatorProperty } from "../models/property/archiveCreatorProperty";
import { NodeTypeProperty } from "../models/property/nodeTypeProperty";
import { FieldDefinition } from "../models/property/propertyDefinition";
import { PropertyOption } from "../models/property/propertyOption";
import { StructureTypeProperty } from "../models/property/structureTypeProperty";
import { Repositories } from "../repos/repositories";

export type PropertyOwner =
    | { kind: "node_type", nodeTypeId: number }
    | { kind: "structure_type", structureType: string }
    | { kind: "archive_creator" };

export interface IPropertyRepo<T> {
    list(owner: PropertyOwner, property: Omit<T, "id">): Promise<T[]>;
    findOneProperty(owner: PropertyOwner, propertyId: number): Promise<T | undefined>;
    insert(owner: PropertyOwner, property: T): Promise<void>;
    updateSortOrder(owner: PropertyOwner, propertyDefinitionId: number, sortOrder: number): Promise<void>;
    deleteProperty(owner: PropertyOwner, propertyDefinitionId: number): Promise<number>;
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

    private async listByOwner(owner: PropertyOwner, trxRepos?: Repositories): Promise<{
        lists: {
            fieldDefinitions: FieldDefinition[]
            propertyTypes: NodeTypeProperty[] | ArchiveCreatorProperty[] | StructureTypeProperty[]
    }}> {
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

        return {
            lists: {
                fieldDefinitions: properties,
                propertyTypes: propertyTypes
        }}
    }

    private async getOwnerSortOrder(owner: PropertyOwner, trxRepos?: Repositories): Promise<number> {
        const repo = this.getOwnerPropertyRepo(owner, trxRepos);
        const existing = await repo.list(owner);

        var sortOrder = 0;

        for (let property of existing) {
            if (property.sortOrder > sortOrder) sortOrder = property.sortOrder;
        }

        return sortOrder + 10;
    }

    private async getOptionsSortOrder(propertyDefinitionId: number, trxRepos?: Repositories): Promise<number> {
        var propertyOptions: PropertyOption[] = [];

        if (trxRepos) {
             propertyOptions = await trxRepos.propertyOptions.list(propertyDefinitionId);
        } else {
            propertyOptions = await this.uow.repos.propertyOptions.list(propertyDefinitionId);
        }

        var sortOrder = 0;

        for (let option of propertyOptions) {
            if (option.sortOrder > sortOrder) sortOrder = option.sortOrder;
        }

        return sortOrder;
    }

    // if data_type === 'enum' insert a propertyOption to descirbe it!
    async createProperty(property: Omit<FieldDefinition, "id">, owner?: PropertyOwner, tabKey?: string, propertyOption?: Omit<PropertyOption, "id" | "propertyDefinitionId" | "isActive" | "sortOrder">): Promise<FieldDefinition> {
        if (property.dataType === "enum" && !propertyOption) throw new ConflictError(`To create a property with an enum type you need to provide the porpertyOption object!`);

        return this.uow.run(async (repos) => {

            const created = await repos.propertyDefinitions.createProperty({
                key: property.key,
                label: property.label,
                dataType: property.dataType,
                isPublic: false,
                eadElement: property.eadElement,
                helpText: property.helpText,
                isActive: true,
                isRepeatable: property.isRepeatable
            })

            if (property.dataType === "enum" && propertyOption) {
                const sortOrder = await this.getOptionsSortOrder(created.id);

                await repos.propertyOptions.createOption({
                    propertyDefinitionId: created.id,
                    value: propertyOption.value,
                    sortOrder: sortOrder,
                    isActive: true,
                })
            }

            if (owner) {
                await this.attachPropertyToOwner(repos, owner, created.id, tabKey);
            }

            return created as FieldDefinition;
        })


    }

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

    async editProperty(id: number, property: Partial<Omit<FieldDefinition, "id">>): Promise<FieldDefinition> {
        const edited = await this.uow.repos.propertyDefinitions.editProperty(id, property);
        return edited;
    }

    async setPropertyActive(id: number, isActive: boolean): Promise<FieldDefinition> {
        const updatedTab = await this.uow.repos.propertyDefinitions.editProperty(id, { isActive: isActive });
        return updatedTab;
    }

    private async attachPropertyToOwner(trxRepos: Repositories, owner: PropertyOwner, propertyDefinitionId: number, tabKey?: string): Promise<void> {
        const sortOrder = await this.getOwnerSortOrder(owner);
        const propertyTypeRepo = this.getOwnerPropertyRepo(owner, trxRepos);

        const existing = (await this.listByOwner(owner)).lists.fieldDefinitions;
        const alreadyExist = existing.some((row) => row.id === propertyDefinitionId);

        if (alreadyExist) throw new ConflictError(`Property with id: ${propertyDefinitionId} is already attached to this PropertyOwner: ${owner}!`);

        const propertyTypes = (await this.listByOwner(owner)).lists.propertyTypes;
        const property = propertyTypes.find((row) => row.propertyDefinitionId === propertyDefinitionId);

        if (!property) throw new NotFoundError(`Property with id: ${propertyDefinitionId} could not be found!`);

        if (property.sortOrder === undefined) property.sortOrder = sortOrder;

        if (property) {
            await propertyTypeRepo.insert(owner, property, tabKey)
        }
    }
}
