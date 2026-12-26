import { UnitOfWork } from "../config/db";
import { ConflictError, isForeignKeyViolation, NotFoundError, NotImplemented } from "../helper/errors";
import { FieldDefinition } from "../models/property/propertyDefinition";
import { PropertyOption } from "../models/property/propertyOption";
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

export interface OwnerProperty {
    tabKey: string;
    groupKey: string | null;
    sortOrder: number;
    isRequired: boolean;
    labelOverride: string | null;
    propertyDefinition: FieldDefinition;
    propertyOptions: PropertyOption[];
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

    async listForOwner(owner: PropertyOwner): Promise<OwnerProperty[]> {
        const repo = this.getOwnerPropertyRepo(owner);
        const ownerProperties = await repo.list(owner);

        if (ownerProperties.length === 0) return [];

        const ids = ownerProperties.map((p) => p.propertyDefinitionId);
        const properties = await this.uow.repos.propertyDefinitions.findByIds(ids);
        const options = await this.uow.repos.propertyOptions.findByDefinitionIds(ids);
        options.sort((a, b) => a.sortOrder - b.sortOrder);

        const defById = new Map(properties.map((p) => [p.id, p]));

        return ownerProperties
            .map((op) => {
                const propertyDefinition = defById.get(op.propertyDefinitionId);
                if (!propertyDefinition) return null; // definition borttagen, hoppa över
                return {
                    tabKey: op.tabKey,
                    groupKey: op.groupKey,
                    sortOrder: op.sortOrder,
                    isRequired: op.isRequired,
                    labelOverride: op.labelOverride,
                    propertyDefinition,
                    propertyOptions: options.filter(
                        (o) => o.propertyDefinitionId === op.propertyDefinitionId
                    ),
                };
            })
            .filter((x): x is OwnerProperty => x !== null)
            .sort((a, b) => a.sortOrder - b.sortOrder);
    }

    // if data_type === 'enum' insert a propertyOption to descirbe it!
    async createProperty(userId: number, property: Omit<FieldDefinition, "id">, owner?: PropertyOwner, tabKey?: string, propertyOption?: Omit<PropertyOption, "id" | "propertyDefinitionId" | "isActive" | "sortOrder">[]): Promise<FieldDefinition> {
        if (property.dataType === "enum" && !propertyOption) throw new ConflictError(`To create a property with an enum type you need to provide the porpertyOption object!`);

        return this.uow.run(async (repos) => {

            const created = await repos.propertyDefinitions.createProperty({
                key: property.key,
                label: property.label,
                dataType: property.dataType,
                isPublic: property.isPublic,
                eadElement: property.eadElement,
                helpText: property.helpText,
                isActive: true,
                isRepeatable: property.isRepeatable,
                hasOwnPublished: property.hasOwnPublished
            })

            await repos.changeLog.record({
                entityType: "property_definition",
                entityId: created.id,
                structureId: null,
                action: "create",
                oldValue: null,
                newValue: JSON.stringify(created),
                comment: null,
                changedBy: userId
            })

            if (property.dataType === "enum" && propertyOption) {
                var sortOrder = await this.getOptionsSortOrder(created.id, repos);
                for (let option of propertyOption) {
                    let createdOption = await repos.propertyOptions.createOption({
                        propertyDefinitionId: created.id,
                        value: option.value,
                        sortOrder: sortOrder,
                        isActive: property.isActive,
                    })

                    await repos.changeLog.record({
                        entityType: "property_option",
                        entityId: createdOption.id,
                        structureId: null,
                        action: "create",
                        oldValue: null,
                        newValue: JSON.stringify(createdOption),
                        comment: null,
                        changedBy: userId
                    })

                    sortOrder++;
                }
            }

            if (owner) {
                await this.attachPropertyToOwner(owner, created.id, tabKey, repos);
            }

            return created as FieldDefinition;
        })
    }

    async deleteProperty(userId: number, propertyId: number): Promise<FieldDefinition> {
        try {
            return await this.uow.run(async (repos) => {
                const property = await repos.propertyDefinitions.findOne(propertyId);
                if (!property) throw new NotFoundError(`Property with id: ${propertyId} could not be found!`);

                const deleted = await repos.propertyDefinitions.deleteProperty(property.id);

                await repos.changeLog.record({
                    entityType: "property_definition",
                    entityId: deleted.id,
                    structureId: null,
                    action: "delete",
                    oldValue: JSON.stringify(deleted),
                    newValue: null,
                    comment: null,
                    changedBy: userId
                })

                return property;
            })
        } catch (err) {
            if (isForeignKeyViolation(err)) {
                throw new ConflictError(`Property ${propertyId} is in use and cannot be deleted; disable it instead!`);
            }
            throw err;
        }
    }

  async editProperty(userId: number, id: number, property: Partial<Omit<FieldDefinition, "id">>): Promise<FieldDefinition> {
    return await this.uow.run(async (repos) => {
      const original = await this.uow.repos.propertyDefinitions.findOne(id);
      const edited = await this.uow.repos.propertyDefinitions.editProperty(id, property);
      await this.uow.repos.changeLog.record({
          entityType: "property_definition",
          entityId: edited.id,
          structureId: null,
          action: "update",
          oldValue: JSON.stringify(original),
          newValue: JSON.stringify(edited),
          comment: null,
          changedBy: userId
      })
      return edited;
    })
  }

  async setPropertyActive(userId: number, id: number, isActive: boolean): Promise<FieldDefinition> {
    return await this.uow.run(async (repos) => {
      const original = await repos.propertyDefinitions.findOne(id);
      const edited = await repos.propertyDefinitions.editProperty(id, { isActive: isActive });
      await repos.changeLog.record({
          entityType: "property_definition",
          entityId: edited.id,
          structureId: null,
          action: "update",
          oldValue: JSON.stringify(original),
          newValue: JSON.stringify(edited),
          comment: null,
          changedBy: userId
      })
      return edited;
    })
  }

    async attachPropertyToOwner(owner: PropertyOwner, defId: number, tabKey = "allmant", repos?: Repositories) {
        const repo = this.getOwnerPropertyRepo(owner, repos);

        const existing = await repo.list(owner);
        if (existing.some(p => p.propertyDefinitionId === defId)) throw new ConflictError("Already attached");

        var tab: any;

        if (repos) {
            tab = await repos.tabs.findTabByKey(tabKey);
        } else {
            tab = await this.uow.repos.tabs.findTabByKey(tabKey);
        }

        if (tab.kind !== "fields") throw new ConflictError(`Cannot attach fields to tab.kind == ${tab.kind}`);

        const sortOrder = Math.max(0, ...existing.map(p => p.sortOrder)) + 10;

        await repo.insert(owner, { propertyDefinitionId: defId, tabKey, groupKey: null, sortOrder, isRequired: false, labelOverride: null });
    }

    async detachProperty(owner: PropertyOwner, propertyDefinitionId: number) {
        const repo = this.getOwnerPropertyRepo(owner);
        await repo.deleteProperty(owner, propertyDefinitionId);
    }
}
