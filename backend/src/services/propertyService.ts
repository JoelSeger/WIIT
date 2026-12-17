import { UnitOfWork } from "../config/db";
import { NotImplemented } from "../helper/errors";
import { FieldDefinition, PropertyDefinition } from "../models/property/propertyDefinition";
import { Repositories } from "../repos/repositories";

export type PropertyOwner =
    | { kind: "node_type", nodeTypeId: number }
    | { kind: "structure_type", structureType: string }
    | { kind: "archive_creator" };

export interface IPropertyRepo<T> {
    list(owner: PropertyOwner): Promise<T[]>;
    findOneProperty(propertyId: number): Promise<T | undefined>;
    insert(owner: PropertyOwner, id: number, sortOrder: number): Promise<void>;
    updateSortOrder(id: number, sortOrder: number): Promise<void>;
    deleteProperty(id: number | string | null, propertyDefinitionId: number): Promise<number>;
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
                    return trxRepos.nodeTabs;
                }
                return this.uow.repos.nodeTypeProperties;
            case "structure_type":
                if (trxRepos) {
                    return trxRepos.structureTabs;
                }
                return this.uow.repos.structureTypeProperties;
            case "archive_creator":
                if (trxRepos) {
                    return trxRepos.archiveCreatorTabs;
                }
                return this.uow.repos.archiveCreatorProperties;
        }
    }

    private listByOwner(owner: PropertyOwner, trxRepos?: Repositories): FieldDefinition[] {

    }

    async attachPropertyToTab(owner: PropertyOwner, property: FieldDefinition): Promise<void> {
        throw new NotImplemented("PropertyService function attachPropertyToTab is not yet implemented!");
    }


}
