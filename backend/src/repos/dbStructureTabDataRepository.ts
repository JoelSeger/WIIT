import type { Knex } from "knex";
import {
    DEFAULT_STRUCTURE_TAB_DATA,
    isEmptyFieldValue,
    type StructureFieldDataType,
    type StructureFieldDefinition,
    type StructureFieldValue,
    type StructureTabData,
    type StructureTabDataPatch,
    type StructureTabDataStore,
    type StructureTabKey,
} from "../models/structure/structureTabData";

/**
 * The database version of the structure page tab data (migrations 013-015). It answers the same
 * StructureTabDataStore interface as the in-memory StructureTabDataRepository, so no service
 * changes, and it runs inside the same transaction as the rest of a save (the Knex it is given
 * is the trx).
 *
 *   Under arbete, Listas i navigatorn   columns of structures (is_under_work, is_listed_in_navigator)
 *   which fields a kind of structure has  property_definitions (the field) + structure_type_properties
 *                                         (where it sits: tab, order, label on this structure type)
 *   the values                          structure_property_values (value_text / value_date, Eget, Publicerad)
 *
 * What this class handles of what the tables can hold (the rest is left out of the answer, not
 * dropped from the database):
 *   - data types text, longtext, url and date. A field of another type (number, integer, boolean,
 *     enum) is not returned until the services can validate and show that type.
 *   - tabs allmant and beskrivning, the tabs StructureDetails has a section for.
 *   - fields that are not repeatable: one value per field (value_order 0).
 *   - is_required, group_key and help_text of a field are not used here yet.
 */

const SUPPORTED_TYPES: StructureFieldDataType[] = ["text", "longtext", "url", "date"];
const SUPPORTED_TABS: StructureTabKey[] = ["allmant", "beskrivning"];

interface DefinitionRow {
    key: string;
    label: string;
    labelOverride: string | null;
    dataType: StructureFieldDataType;
    tab: StructureTabKey;
    hasOwnPublished: boolean | number | null;
    sortOrder: number;
}

interface ValueRow {
    key: string;
    dataType: StructureFieldDataType;
    valueText: string | null;
    valueDate: Date | string | null;
    isOwn: boolean | number | null;
    publishedText: string | null;
}

export class DbStructureTabDataRepository implements StructureTabDataStore {
    readonly persistent = true;

    constructor(private readonly knex: Knex) {}

    private qb(table: string): Knex.QueryBuilder {
        return this.knex(table);
    }

    /** The fields placed on a structure type, as the table of the page shows them (placement order). */
    private placedFields(structureType: string): Knex.QueryBuilder {
        return this.qb("structure_type_properties as l")
            .join("property_definitions as d", "d.id", "l.property_definition_id")
            .where("l.structure_type", structureType)
            .where("d.is_active", true)
            .where("d.is_repeatable", false)
            .whereIn("d.data_type", SUPPORTED_TYPES)
            .whereIn("l.tab_key", SUPPORTED_TABS);
    }

    async findDefinitions(structureType: string): Promise<StructureFieldDefinition[]> {
        const rows: DefinitionRow[] = await this.placedFields(structureType)
            .orderBy("l.sort_order", "asc")
            .orderBy("d.id", "asc")
            .select(
                "d.key as key",
                "d.label as label",
                "l.label_override as labelOverride",
                "d.data_type as dataType",
                "l.tab_key as tab",
                "d.has_own_published as hasOwnPublished",
                "l.sort_order as sortOrder",
            );

        return rows.map((r) => ({
            key: r.key,
            label: r.labelOverride || r.label,          // the label on THIS structure type, else the field's own
            dataType: r.dataType,
            tab: r.tab,
            hasOwnPublished: !!r.hasOwnPublished,
            sortOrder: r.sortOrder,
        }));
    }

    async find(structureId: number): Promise<StructureTabData> {
        const structure = await this.qb("structures").where({ id: structureId })
            .first("isUnderWork", "isListedInNavigator");
        if (!structure) return { ...DEFAULT_STRUCTURE_TAB_DATA, fields: [] };

        const rows: ValueRow[] = await this.qb("structure_property_values as v")
            .join("property_definitions as d", "d.id", "v.property_definition_id")
            .where("v.structure_id", structureId)
            .where("v.value_order", 0)
            .whereIn("d.data_type", SUPPORTED_TYPES)
            .orderBy("v.property_definition_id", "asc")
            .select(
                "d.key as key",
                "d.data_type as dataType",
                "v.value_text as valueText",
                "v.value_date as valueDate",
                "v.is_own as isOwn",
                "v.published_text as publishedText",
            );

        return {
            isUnderWork: !!structure.isUnderWork,
            isListedInNavigator: !!structure.isListedInNavigator,
            fields: rows.map((r): StructureFieldValue => ({
                key: r.key,
                value: r.dataType === "date" ? this.toDateString(r.valueDate) : (r.valueText ?? null),
                isOwn: r.isOwn === null || r.isOwn === undefined ? null : !!r.isOwn,
                publishedText: r.publishedText ?? null,
            })),
        };
    }

    async save(structureId: number, patch: StructureTabDataPatch, userId: number | null): Promise<void> {
        // Check first, write after: a field that cannot be saved must not leave the flags half saved.
        const fields = patch.fields ?? [];
        const defs: { id: number; key: string; dataType: StructureFieldDataType }[] = [];
        if (fields.length > 0) {
            const structure = await this.qb("structures").where({ id: structureId }).first("structureType");
            if (!structure) throw new Error(`Structure ${structureId} was not found`);

            // Only fields that are placed on this kind of structure can get a value.
            const keys = fields.map((f) => f.key);
            defs.push(...await this.placedFields(structure.structureType)
                .whereIn("d.key", keys)
                .select("d.id as id", "d.key as key", "d.data_type as dataType"));
            const found = new Set(defs.map((d) => d.key));
            for (const key of keys) {
                if (!found.has(key)) throw new Error(`Field '${key}' is not a field of ${structure.structureType}`);
            }
        }

        const flags: Record<string, boolean> = {};
        if (patch.isUnderWork !== undefined) flags.isUnderWork = patch.isUnderWork;
        if (patch.isListedInNavigator !== undefined) flags.isListedInNavigator = patch.isListedInNavigator;
        if (Object.keys(flags).length > 0) await this.qb("structures").where({ id: structureId }).update(flags);

        if (fields.length === 0) return;
        const defByKey = new Map(defs.map((d) => [d.key, d]));

        // Replace the stored rows of the fields in the patch; an empty field just stays removed.
        await this.qb("structure_property_values")
            .where({ structureId, valueOrder: 0 })
            .whereIn("propertyDefinitionId", defs.map((d) => d.id))
            .del();

        const rows = fields.filter((f) => !isEmptyFieldValue(f)).map((f) => {
            const def = defByKey.get(f.key)!;
            const isDate = def.dataType === "date";
            return {
                structureId,
                propertyDefinitionId: def.id,
                valueText: isDate ? null : f.value,
                valueDate: isDate ? f.value : null,
                valueOrder: 0,
                isOwn: f.isOwn,
                publishedText: f.publishedText,
                updatedAt: new Date(),
                updatedBy: userId,
            };
        });
        if (rows.length > 0) await this.qb("structure_property_values").insert(rows);
    }

    private toDateString(d: Date | string | null): string | null {
        if (!d) return null;
        return d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
    }
}