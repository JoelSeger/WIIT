import { ValidationError } from "../helper/errors";
import type { ArchiveCreatorField, ArchiveCreatorPropertyValue } from "../models/archive/archiveCreatorProperty";
import type { PropertyTab } from "../models/property/propertyTab";
import type { Repositories } from "../repos/repositories";
import type { FormField, FormFieldValue, PropertyValueInput } from "../types/node.properties.types";

import { EMPTY, checkOwnPublished, coerce, isEmpty, toFormValue } from "./propertyValueHelper";

type NewValueRow = Omit<ArchiveCreatorPropertyValue, "id" | "archiveCreatorId">;

/** The tabs the page shows and the fields on them (a field on a tab that is not shown is hidden). */
export interface ArchiveCreatorLayout {
    tabs: PropertyTab[];
    fields: ArchiveCreatorField[];
    /** Effective tab key of each field (a field on a retired or unknown tab is on Allmänt). */
    tabOf: Map<number, string>;
}

/** The fields of a request, checked and ready to store: one entry per field that was sent. */
export interface PreparedFields {
    byKey: Map<string, { def: ArchiveCreatorField; rows: NewValueRow[] }>;
}

export interface FieldChanges {
    /** The keys of the fields whose values really change. */
    keys: string[];
    before: Record<string, FormFieldValue[]>;
    after: Record<string, FormFieldValue[]>;
}

/**
 * The field engine of the arkivbildare page: which tabs and fields there are, checking the values
 * that are sent, finding out what changes and writing the values (migrations 013-014).
 *
 * It knows nothing about the arkivbildare's own columns, about creating or editing, or about how the
 * page is answered: ArchiveCreatorService (commands) and ArchiveCreatorQueryService (reading) both
 * use it. It has no state; every method gets the repositories of the transaction it runs in.
 */
export class ArchiveCreatorFieldService {

    /**
     * Which tabs the page shows and which fields are on them. archive_creator_tabs decides; if it
     * has no rows, every tab that has fields is shown (same rule as for a node type without tabs).
     * Fields on a tab that is not shown are hidden, not deleted.
     */
    async loadLayout(repos: Repositories): Promise<ArchiveCreatorLayout> {
        const [allTabs, configured, fields] = await Promise.all([
            repos.propertyDefinitions.findActiveTabs(),
            repos.archiveCreatorProperties.findConfiguredTabs(),
            repos.archiveCreatorProperties.findActiveFields(),
        ]);

        const tabKeys = new Set(allTabs.map((t) => t.key));
        const tabOf = new Map<number, string>(fields.map((f) =>
            [f.id, f.tabKey && tabKeys.has(f.tabKey) ? f.tabKey : "allmant"]));

        const tabs = configured.length > 0
            ? configured
            : allTabs.filter((t) => t.kind === "fields" && fields.some((f) => tabOf.get(f.id) === t.key));

        const shownFieldTabs = new Set(tabs.filter((t) => t.kind === "fields").map((t) => t.key));
        return { tabs, fields: fields.filter((f) => shownFieldTabs.has(tabOf.get(f.id)!)), tabOf };
    }

    /**
     * Checks the field values of a request and turns them into rows. Nothing is written.
     * requireAll = true (creating): every required field must be filled in.
     * requireAll = false (editing): only the fields that are sent are checked.
     */
    async prepare(
        repos: Repositories,
        layout: ArchiveCreatorLayout,
        inputs: PropertyValueInput[] | undefined,
        requireAll: boolean,
        userId: number | null,
    ): Promise<PreparedFields> {
        const list = inputs ?? [];
        const byKey: PreparedFields["byKey"] = new Map();
        if (list.length === 0 && !(requireAll && layout.fields.some((d) => d.isRequired))) return { byKey };

        const defsByKey = new Map(layout.fields.map((d) => [d.key, d]));
        const options = await repos.propertyDefinitions.findActiveOptions(
            layout.fields.filter((d) => d.dataType === "enum").map((d) => d.id));

        // 1. group by field; an unknown field is an error, not silently ignored
        const groups = new Map<string, PropertyValueInput[]>();
        for (const input of list) {
            if (!defsByKey.has(input.key)) {
                throw new ValidationError(`Field '${input.key}' does not exist for archive creators`);
            }
            groups.set(input.key, [...(groups.get(input.key) ?? []), input]);
        }

        // 2. validate and build the rows
        for (const [key, group] of groups) {
            const def = defsByKey.get(key)!;
            const allowed = options.filter((o) => o.propertyDefinitionId === def.id).map((o) => o.value);
            const seenRows = new Set<number>();
            const rows: NewValueRow[] = [];

            group.forEach((input, position) => {
                const { isOwn, publishedText } = checkOwnPublished(def, input);
                const hasValue = !isEmpty(input.value);
                // An unchecked Eget with nothing else in the row means "not filled in": nothing is stored.
                if (!hasValue && isOwn !== true && publishedText === null) return;

                const rowIndex = def.isRepeatable ? (input.rowIndex ?? position) : 0;
                if (!Number.isInteger(rowIndex) || rowIndex < 0) {
                    throw new ValidationError(`Field '${key}': rowIndex must be 0 or higher`);
                }
                if (seenRows.has(rowIndex)) {
                    throw new ValidationError(def.isRepeatable
                        ? `Field '${key}': row ${rowIndex} was sent twice`
                        : `Field '${key}' can only have one value`);
                }
                seenRows.add(rowIndex);

                rows.push({
                    propertyDefinitionId: def.id,
                    ...(hasValue ? coerce(def, input.value, allowed) : EMPTY),
                    valueOrder: rowIndex,
                    isOwn,
                    publishedText,
                    updatedAt: new Date(),
                    updatedBy: userId,
                });
            });

            if (def.isRequired && rows.length === 0) throw new ValidationError(`Field '${def.label}' is required`);
            byKey.set(key, { def, rows });
        }

        if (requireAll) {
            for (const def of layout.fields) {
                if (def.isRequired && !byKey.has(def.key)) throw new ValidationError(`Field '${def.label}' is required`);
            }
        }
        return { byKey };
    }

    /** Compares the prepared fields with the stored values: which fields really change, before and after. */
    async diff(repos: Repositories, archiveCreatorId: number, prepared: PreparedFields): Promise<FieldChanges> {
        const result: FieldChanges = { keys: [], before: {}, after: {} };
        if (prepared.byKey.size === 0) return result;

        const stored = await repos.archiveCreatorProperties.findValues(archiveCreatorId);
        for (const [key, { def, rows }] of prepared.byKey) {
            const before = this.shape(def, stored.filter((r) => r.propertyDefinitionId === def.id));
            const after = this.shape(def, rows);
            if (JSON.stringify(before) === JSON.stringify(after)) continue;
            result.keys.push(key);
            result.before[key] = before;
            result.after[key] = after;
        }
        return result;
    }

    /** Replaces the stored values of exactly the given fields. */
    async write(repos: Repositories, archiveCreatorId: number, prepared: PreparedFields, keys: string[]): Promise<void> {
        if (keys.length === 0) return;
        const ids: number[] = [];
        const rows: Omit<ArchiveCreatorPropertyValue, "id">[] = [];
        for (const key of keys) {
            const entry = prepared.byKey.get(key)!;
            ids.push(entry.def.id);
            rows.push(...entry.rows.map((r) => ({ ...r, archiveCreatorId })));
        }
        await repos.archiveCreatorProperties.replaceValues(archiveCreatorId, ids, rows);
    }

    /** The values of one field as the form shows them, in row order. */
    shape(def: ArchiveCreatorField, rows: Array<Partial<ArchiveCreatorPropertyValue>>): FormFieldValue[] {
        return rows.map((r) => toFormValue(def, r)).sort((a, b) => a.rowIndex - b.rowIndex);
    }

    /** A field of the layout as the form shows it, with its stored values. */
    toFormField(def: ArchiveCreatorField, stored: ArchiveCreatorPropertyValue[], allowedValues: string[]): FormField {
        return {
            key: def.key,
            label: def.label,
            dataType: def.dataType,
            isRequired: !!def.isRequired,
            isPublic: def.isPublic !== false,
            isRepeatable: !!def.isRepeatable,
            hasOwnPublished: !!def.hasOwnPublished,
            groupKey: def.groupKey,
            helpText: def.helpText,
            options: allowedValues,
            values: this.shape(def, stored),
        };
    }
}
