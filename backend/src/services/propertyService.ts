import { UnitOfWork } from "../config/db";
import { PropertyDefinition } from "../models/property/propertyDefinition";

export type PropertyOwner =
    | { kind: "node_type", nodeTypeId: number }
    | { kind: "structure_type", structureType: string }
    | { kind: "archive_creator" };

export interface IPropertyRepo {
    listByOwner(owner: PropertyOwner): Promise<PropertyDefinition[]>;
    findOneProperty(id: number): Promise<PropertyDefinition | undefined>;
    insert(owner: PropertyOwner, id: number, sortOrder: number): Promise<void>;
    updateSortOrder(id: number, sortOrder: number): Promise<void>;
    deleteProperty(id: number | string | null, propertyDefinitionId: number): Promise<number>;
}

export class PropertyService {
    constructor(private readonly uow: UnitOfWork) { }

    private getOwnerPropertyRepo(owner: PropertyOwner): IPropertyRepo {
        switch (owner.kind) {
            case "node_type":
                return this.uow.repos.nodeTypeProperties;
            case "structure_type":
                return this.uow.repos.structureTypeProperties;
            case "archive_creator":
                return this.uow.repos.archiveCreatorProperties;
        }
    }
}
