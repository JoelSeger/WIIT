import type { Knex } from "knex";
import {
    DEFAULT_STRUCTURE_TAB_DATA,
    isEmptyFieldValue,
    type StructureTabData,
    type StructureTabDataPatch,
    type StructureTabDataStore,
    type StructureFieldDefinition,
} from "../models/structure/structureTabData";

/**
 * TEMPORARY storage for the structure page tab data, used until the database has a place for them.
 *
 *  - Nothing is written to the database. The values live in this process and are LOST ON RESTART.
 *  - The repositories are created again for every request / transaction (createRepositories),
 *    so the data is kept in a module level Map that all instances share.
 *  - A rollback of the surrounding transaction does not undo a save here. The services therefore
 *    save tab data as the last step of a transaction, after every check has passed.
 *
 * To switch to the database: see handoff/README.md (new migration, then use
 * DbStructureTabDataRepository in repos/repositories.ts instead of this class).
 */

/** The fields every kind of structure has. Later this is the table structure_field_definitions. */
const FIELD_CATALOG: Record<string, StructureFieldDefinition[]> = {
    klassificering: [
        { key: "beslut_om_faststallande", label: "Beslut om fastställande", dataType: "text",tab: "beskrivning", hasOwnPublished: true, sortOrder: 1 },
        { key: "beslut_om_faststallande_datum", label: "Beslut om fastställande, datum", dataType: "date", tab: "beskrivning", hasOwnPublished: true, sortOrder: 2 },
        { key: "beslut_om_faststallande_lank", label: "Beslut om fastställande, länk", dataType: "url", tab: "beskrivning", hasOwnPublished: true, sortOrder: 3 },
    ],
};

const memory = new Map<number, StructureTabData>();

export class StructureTabDataRepository implements StructureTabDataStore {
    readonly persistent = false;

    // The registry (repos/repositories.ts) builds every repository with a Knex. This one does not use it.
    constructor(_knex?: Knex) {}

    async findDefinitions(structureType: string): Promise<StructureFieldDefinition[]> {
        return (FIELD_CATALOG[structureType] ?? []).map((d) => ({ ...d }));
    }

    async find(structureId: number): Promise<StructureTabData> {
        const stored = memory.get(structureId);
        return stored
            ? { ...stored, fields: stored.fields.map((f) => ({ ...f })) }
            : { ...DEFAULT_STRUCTURE_TAB_DATA, fields: [] };
    }

    async save(structureId: number, patch: StructureTabDataPatch, _userId: number | null): Promise<void> {
        const current = await this.find(structureId);

        const next: StructureTabData = {
            isUnderWork: patch.isUnderWork ?? current.isUnderWork,
            isListedInNavigator: patch.isListedInNavigator ?? current.isListedInNavigator,
            fields: current.fields,
        };

        if (patch.fields) {
            const byKey = new Map(current.fields.map((f) => [f.key, f]));
            for (const f of patch.fields) {
                if (isEmptyFieldValue(f)) byKey.delete(f.key);
                else byKey.set(f.key, { ...f });
            }
            next.fields = [...byKey.values()];
        }
        memory.set(structureId, next);
    }

    /** For tests only: forget everything. */
    static clearForTests(): void {
        memory.clear();
    }
}
