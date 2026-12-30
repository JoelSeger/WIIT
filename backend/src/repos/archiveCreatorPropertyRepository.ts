import type { Knex } from "knex";
import type { ArchiveCreatorField, ArchiveCreatorPropertyValue } from "../models/archive/archiveCreatorProperty";
import type { PropertyTab } from "../models/property/propertyTab";
import { CrudRepository } from "./crudRepository";
import { ArchiveCreatorProperty } from "../models/property/archiveCreatorProperty";
import { IPropertyRepo, PropertyOwner } from "../services/propertyService";
import { ConflictError, NotFoundError } from "../helper/errors";

/**
 * The fields and tabs of the arkivbildare page and the values saved in them (migration 014):
 *
 *   which fields an arkivbildare has, and where   archive_creator_properties  (+ property_definitions)
 *   which tabs it shows, in which order           archive_creator_tabs        (+ property_tabs)
 *   the values                                    archive_creator_property_values
 *
 * Same job as PropertyDefinitionRepository + NodePropertyRepository have for a node, but there is
 * one set of fields for ALL arkivbildare, so no node type is involved.
 */
export class ArchiveCreatorPropertyRepository extends CrudRepository<ArchiveCreatorProperty> implements IPropertyRepo<ArchiveCreatorProperty> {
    constructor(knex: Knex,) { super(knex, "archive_creator_properties") }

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

    /** The active fields of the arkivbildare, in display order. */
    async findActiveFields(): Promise<ArchiveCreatorField[]> {
        return this.qb("property_definitions as d")
            .join("archive_creator_properties as l", "l.property_definition_id", "d.id")
            .where("d.is_active", true)
            .select(
                "d.id", "d.key",
                this.knex.raw("COALESCE(l.label_override, d.label) AS label"),
                "d.data_type", "d.is_public", "d.ead_element", "d.help_text",
                "d.is_active", "d.is_repeatable", "d.has_own_published",
                "l.tab_key", "l.group_key", "l.sort_order", "l.is_required",
            )
            .orderBy("l.sort_order", "asc")
            .orderBy("d.id", "asc");
    }

    /**
     * The tabs the arkivbildare shows (archive_creator_tabs), in that order. Retired tabs are left
     * out. Empty = nothing is configured: the caller then falls back to the tabs that have fields.
     */
    async findConfiguredTabs(): Promise<PropertyTab[]> {
        return this.qb("archive_creator_tabs as a")
            .join("property_tabs as t", "t.key", "a.tab_key")
            .where("t.is_active", true)
            .orderBy("a.sort_order", "asc")
            .orderBy("t.key", "asc")
            .select("t.key", "t.label", "t.kind", "a.sort_order", "t.is_active");
    }

    async findValues(archiveCreatorId: number): Promise<ArchiveCreatorPropertyValue[]> {
        return this.qb("archive_creator_property_values")
            .where({ archiveCreatorId })
            .orderBy("propertyDefinitionId", "asc")
            .orderBy("valueOrder", "asc");
    }

    /**
     * Replaces ALL stored values of the given fields of one arkivbildare. Fields not listed are
     * untouched, so one tab can be saved at a time. Call inside a transaction.
     */
    async replaceValues(
        archiveCreatorId: number,
        definitionIds: number[],
        rows: Omit<ArchiveCreatorPropertyValue, "id">[],
    ): Promise<void> {
        if (definitionIds.length > 0) {
            await this.qb("archive_creator_property_values")
                .where({ archiveCreatorId })
                .whereIn("propertyDefinitionId", definitionIds)
                .del();
        }
        if (rows.length > 0) {
            await this.qb("archive_creator_property_values").insert(rows);
        }
    }
}
