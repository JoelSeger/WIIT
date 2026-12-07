import type { Knex } from "knex";
import {
    DEFAULT_STRUCTURE_TAB_DATA,
    isEmptyFieldValue,
    type StructureTabData,
    type StructureTabDataPatch,
    type StructureTabDataStore,
    type StructureFieldDefinition,
    type StructureFieldValue,
} from "../models/structure/structureTabData";

/**
 * READY BUT NOT SWITCHED ON. The database version of StructureTabRepository.
 *
 * It needs the tables and columns of handoff/PROPOSED_structure_tab_data_migration.js. Once that
 * migration has run, replace StructureTabRepository with this class in repos/repositories.ts
 * (one line). It answers the same StructureTabDataStore interface, so no service changes, and it
 * runs inside the same transaction as the rest of a save (the Knex it is given is the trx).
 *
 */
export class DbStructureTabDataRepository implements StructureTabDataStore {
    readonly persistent = true;

    constructor(private readonly knex: Knex) {}

    private qb(table: string): Knex.QueryBuilder {
        return this.knex(table);
    }

    async findDefinitions(structureType: string): Promise<StructureFieldDefinition[]> {
        const rows = await this.qb("structure_field_definitions")
            .where({ structureType, isActive: true })
            .orderBy("sortOrder", "asc")
            .orderBy("id", "asc");
        return rows.map((r: any) => ({
            key: r.key,
            label: r.label,
            dataType: r.dataType,
            hasOwnPublished: !!r.hasOwnPublished,
            sortOrder: r.sortOrder,
        }));
    }

    async find(structureId: number): Promise<StructureTabData> {
        const structure = await this.qb("structures").where({ id: structureId }).first("isUnderWork", "isListedInNavigator");
        if (!structure) return { ...DEFAULT_STRUCTURE_TAB_DATA, fields: [] };

        const rows = await this.qb("structure_field_values as v")
            .join("structure_field_definitions as d", "d.id", "v.field_definition_id")
            .where("v.structure_id", structureId)
            .orderBy("d.sort_order", "asc")
            .select("d.key as key", "v.value_text as value", "v.is_own as isOwn", "v.published_text as publishedText");

        return {
            isUnderWork: !!structure.isUnderWork,
            isListedInNavigator: !!structure.isListedInNavigator,
            fields: rows.map((r: any): StructureFieldValue => ({
                key: r.key,
                value: r.value ?? null,
                isOwn: r.isOwn === null || r.isOwn === undefined ? null : !!r.isOwn,
                publishedText: r.publishedText ?? null,
            })),
        };
    }

    async save(structureId: number, patch: StructureTabDataPatch, userId: number | null): Promise<void> {
        const flags: Record<string, boolean> = {};
        if (patch.isUnderWork !== undefined) flags.isUnderWork = patch.isUnderWork;
        if (patch.isListedInNavigator !== undefined) flags.isListedInNavigator = patch.isListedInNavigator;
        if (Object.keys(flags).length > 0) await this.qb("structures").where({ id: structureId }).update(flags);

        if (!patch.fields || patch.fields.length === 0) return;

        const structure = await this.qb("structures").where({ id: structureId }).first("structureType");
        if (!structure) throw new Error(`Structure ${structureId} was not found`);

        const keys = patch.fields.map((f) => f.key);
        const defs: { id: number; key: string }[] = await this.qb("structure_field_definitions")
            .where({ structureType: structure.structureType })
            .whereIn("key", keys)
            .select("id", "key");
        const idByKey = new Map(defs.map((d) => [d.key, d.id]));
        for (const key of keys) {
            if (!idByKey.has(key)) throw new Error(`Field '${key}' does not exist for ${structure.structureType}`);
        }

        // Replace the stored rows of the fields in the patch; an empty field just stays removed.
        await this.qb("structure_field_values")
            .where({ structureId })
            .whereIn("fieldDefinitionId", [...idByKey.values()])
            .del();

        const rows = patch.fields.filter((f) => !isEmptyFieldValue(f)).map((f) => ({
            structureId,
            fieldDefinitionId: idByKey.get(f.key)!,
            valueText: f.value,
            isOwn: f.isOwn,
            publishedText: f.publishedText,
            updatedAt: new Date(),
            updatedBy: userId,
        }));
        if (rows.length > 0) await this.qb("structure_field_values").insert(rows);
    }
}