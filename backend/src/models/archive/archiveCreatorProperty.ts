import type { FieldDefinition } from "../property/propertyDefinition";

/**
 * A field as it is placed on the arkivbildare: the field (property_definitions, migration 013)
 * plus its row in archive_creator_properties (migration 014). `label` is already the label for
 * the arkivbildare (label_override if set, otherwise the field's own). Every arkivbildare has the
 * same fields, so there is no owner type in the key.
 */
export interface ArchiveCreatorField extends FieldDefinition {
    /** Tab the field is placed on (property_tabs.key). */
    tabKey: string | null;
    /** Fields with the same groupKey are the columns of one table. */
    groupKey: string | null;
    sortOrder: number;
    isRequired: boolean | null;
}

/** One row in archive_creator_property_values (migration 014): the same columns as node_property_values. */
export interface ArchiveCreatorPropertyValue {
    id: number;
    archiveCreatorId: number;
    propertyDefinitionId: number;
    valueText?: string | null;
    valueNumber?: number | null;
    valueDate?: Date | string | null;
    valueBoolean?: boolean | null;
    /** Row number inside a repeatable field or table. */
    valueOrder: number;
    /** The Eget checkbox – only for fields with hasOwnPublished. */
    isOwn?: boolean | null;
    /** The Publicerad text box – only for fields with hasOwnPublished. */
    publishedText?: string | null;
    updatedAt?: Date;
    updatedBy?: number | null;
}
