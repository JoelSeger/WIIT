
/**
 * Unit tests for ArchiveCreatorFieldService.
 * The repositories are fakes; the value checks in
 * propertyValueHelper are NOT mocked, the real functions run.
 *
 * Test Naming Convention: _TCnnn_<function>_<description>.
 * Test ids are permanent.
 */
import type { PropertyValueInput } from '../types/node.properties.types';
import type {
    ArchiveCreatorField,
    ArchiveCreatorPropertyValue,
} from '../models/archive/archiveCreatorProperty';
import { ArchiveCreatorFieldService } from '../services/archiveCreatorFieldService';
import { ValidationError } from '../services/errorService';
import { makeField, makeRepos, makeTab } from './archiveCreatorFakes';

const service = new ArchiveCreatorFieldService();

const layoutOf = (...fields: ArchiveCreatorField[]) => ({
    tabs: [makeTab('allmant')],
    fields,
    tabOf: new Map(fields.map((f) => [f.id, 'allmant'])),
});

const prepare = (
    fields: ArchiveCreatorField[],
    inputs: PropertyValueInput[] | undefined,
    requireAll = false,
) => service.prepare(
    makeRepos().repos,
    layoutOf(...fields),
    inputs,
    requireAll,
    7,
);

describe('ArchiveCreatorFieldService', () => {

    // Configured tabs decide what is shown; fields on other tabs are hidden.
    test('_TC550_loadLayout_usesConfiguredTabs', async () => {
        const { m, repos } = makeRepos();

        m.propertyDefinitions.findActiveTabs.mockResolvedValue([
            makeTab('allmant'),
            makeTab('beskrivning'),
        ]);

        m.archiveCreatorProperties.findConfiguredTabs.mockResolvedValue([
            makeTab('allmant'),
        ]);

        m.archiveCreatorProperties.findActiveFields.mockResolvedValue([
            makeField({ id: 1 }),
            makeField({ id: 2, tabKey: 'beskrivning' }),
        ]);

        const layout = await service.loadLayout(repos);

        expect(layout.tabs.map((t) => t.key)).toEqual(['allmant']);
        expect(layout.fields.map((f) => f.id)).toEqual([1]);

        // The original tab mapping is preserved even for hidden fields.
        expect(layout.tabOf.get(1)).toBe('allmant');
        expect(layout.tabOf.get(2)).toBe('beskrivning');
    });

    // Without configuration, tabs that have fields are shown;
    // unknown or missing tab falls back to Allmänt.
    test('_TC551_loadLayout_fallsBackToTabsWithFields', async () => {
        const { m, repos } = makeRepos();

        m.propertyDefinitions.findActiveTabs.mockResolvedValue([
            makeTab('allmant'),
            makeTab('empty'),
            makeTab('barn', 'children'),
        ]);

        m.archiveCreatorProperties.findActiveFields.mockResolvedValue([
            makeField({ id: 1, tabKey: 'retired' }),
            makeField({ id: 2, tabKey: null }),
        ]);

        const layout = await service.loadLayout(repos);

        expect(layout.tabs.map((t) => t.key)).toEqual(['allmant']);
        expect([...layout.tabOf.values()]).toEqual(['allmant', 'allmant']);
        expect(layout.fields).toHaveLength(2);
    });

    // Nothing sent and nothing required: no database work.
    test('_TC552_prepare_nothingToDo', async () => {
        const { m, repos } = makeRepos();

        const out = await service.prepare(
            repos,
            layoutOf(makeField()),
            undefined,
            false,
            1,
        );

        expect(out.byKey.size).toBe(0);
        expect(m.propertyDefinitions.findActiveOptions).not.toHaveBeenCalled();
    });

    // A value becomes a row with the user and the right column.
    test('_TC553_prepare_buildsRow', async () => {
        const out = await prepare(
            [makeField()],
            [{ key: 'beteckning', value: ' SE ' }],
        );

        expect(out.byKey.get('beteckning')!.rows).toEqual([
            expect.objectContaining({
                propertyDefinitionId: 1,
                valueText: 'SE',
                valueOrder: 0,
                updatedBy: 7,
                isOwn: null,
                publishedText: null,
            }),
        ]);
    });

    // Unknown fields are refused, not ignored.
    test('_TC554_prepare_refusesUnknownField', async () => {
        await expect(
            prepare([makeField()], [{ key: 'nope', value: 'x' }]),
        ).rejects.toThrow('does not exist');
    });

    // Each data type is checked and stored in its own column.
    test('_TC555_prepare_coercesEveryDataType', async () => {
        const cases = [
            ['number', '1,5', { valueNumber: 1.5 }],
            ['integer', '3', { valueNumber: 3 }],
            ['integer', 3, { valueNumber: 3 }],
            ['date', '2026-02-28', { valueDate: '2026-02-28' }],
            ['boolean', 'true', { valueBoolean: true }],
            ['boolean', false, { valueBoolean: false }],
            ['url', 'https://mau.se', { valueText: 'https://mau.se' }],
            ['longtext', 'long', { valueText: 'long' }],
        ] as const;

        for (const [dataType, value, expected] of cases) {
            const out = await prepare(
                [makeField({ dataType })],
                [{ key: 'beteckning', value }],
            );

            expect(out.byKey.get('beteckning')!.rows[0])
                .toMatchObject(expected);
        }
    });

    // Wrong values are refused.
    test('_TC556_prepare_refusesWrongValues', async () => {
        const cases = [
            ['number', 'abc'],
            ['integer', '1.5'],
            ['date', '2026-02-30'],
            ['date', '28/02/2026'],
            ['date', '2026-13-01'],
            ['boolean', 'ja'],
            ['url', 'mau.se'],
            ['url', 'ftp://example.com'],
        ] as const;

        for (const [dataType, value] of cases) {
            await expect(
                prepare(
                    [makeField({ dataType })],
                    [{ key: 'beteckning', value }],
                ),
            ).rejects.toThrow(ValidationError);
        }
    });

    // Enum values must be among the active choices of that field.
    test('_TC557_prepare_checksEnumChoices', async () => {
        const { m, repos } = makeRepos();

        m.propertyDefinitions.findActiveOptions.mockResolvedValue([
            { propertyDefinitionId: 1, value: 'a' },
        ]);

        const layout = layoutOf(makeField({ dataType: 'enum' }));

        await expect(
            service.prepare(
                repos,
                layout,
                [{ key: 'beteckning', value: 'a' }],
                false,
                1,
            ),
        ).resolves.toBeDefined();

        await expect(
            service.prepare(
                repos,
                layout,
                [{ key: 'beteckning', value: 'z' }],
                false,
                1,
            ),
        ).rejects.toThrow('one of: a');

        expect(m.propertyDefinitions.findActiveOptions)
            .toHaveBeenCalledWith([1]);
    });

    // Repeatable fields number their rows by position,
    // or use the sent rowIndex.
    test('_TC558_prepare_numbersRepeatableRows', async () => {
        const f = makeField({ isRepeatable: true });

        const out = await prepare(
            [f],
            [
                { key: f.key, value: 'a' },
                { key: f.key, value: 'b', rowIndex: 5 },
            ],
        );

        expect(
            out.byKey.get(f.key)!.rows.map((r) => r.valueOrder),
        ).toEqual([0, 5]);

        // Explicit row indexes are preserved, not reordered.
        const ordered = await prepare(
            [f],
            [
                { key: f.key, value: 'second', rowIndex: 2 },
                { key: f.key, value: 'first', rowIndex: 0 },
            ],
        );

        expect(
            ordered.byKey.get(f.key)!.rows.map((r) => r.valueOrder),
        ).toEqual([2, 0]);
    });

    // Duplicate rows, two values on a single field and a negative row are refused.
    test('_TC559_prepare_refusesBadRows', async () => {
        const two = [
            { key: 'beteckning', value: 'a', rowIndex: 0 },
            { key: 'beteckning', value: 'b', rowIndex: 0 },
        ];

        await expect(
            prepare([makeField({ isRepeatable: true })], two),
        ).rejects.toThrow('sent twice');

        await expect(
            prepare([makeField()], two),
        ).rejects.toThrow('only have one value');

        await expect(
            prepare(
                [makeField({ isRepeatable: true })],
                [{ key: 'beteckning', value: 'a', rowIndex: -1 }],
            ),
        ).rejects.toThrow('rowIndex');
    });

    // Eget/Publicerad: kept only on fields that have them;
    // an empty unchecked row stores nothing.
    test('_TC560_prepare_handlesOwnAndPublished', async () => {
        const own = makeField({ hasOwnPublished: true });

        const checked = await prepare(
            [own],
            [{ key: own.key, value: null, isOwn: true }],
        );

        expect(checked.byKey.get(own.key)!.rows[0])
            .toMatchObject({
                isOwn: true,
                valueText: null,
            });

        const published = await prepare(
            [own],
            [{ key: own.key, value: '', publishedText: ' p ' }],
        );

        expect(published.byKey.get(own.key)!.rows[0])
            .toMatchObject({ publishedText: 'p' });

        const empty = await prepare(
            [own],
            [{ key: own.key, value: '', isOwn: false }],
        );

        expect(empty.byKey.get(own.key)!.rows).toEqual([]);

        // Null value with no additional information is also empty.
        const nullEmpty = await prepare(
            [own],
            [{ key: own.key, value: null }],
        );

        expect(nullEmpty.byKey.get(own.key)!.rows).toEqual([]);

        await expect(
            prepare(
                [makeField()],
                [{ key: 'beteckning', value: 'a', isOwn: true }],
            ),
        ).rejects.toThrow('no Eget/Publicerad');
    });

    // A required field cannot be cleared,
    // and must be present when creating.
    test('_TC561_prepare_enforcesRequired', async () => {
        const req = makeField({ isRequired: true });

        await expect(
            prepare([req], [{ key: req.key, value: '' }]),
        ).rejects.toThrow('is required');

        await expect(
            prepare([req], undefined, true),
        ).rejects.toThrow('is required');

        await expect(
            prepare([req], undefined, false),
        ).resolves.toBeDefined();

        await expect(
            prepare([req], [{ key: req.key, value: 'x' }], true),
        ).resolves.toBeDefined();
    });

    // Only fields whose values really change are reported,
    // with before and after.
    test('_TC562_diff_reportsOnlyRealChanges', async () => {
        const { m, repos } = makeRepos();

        const a = makeField();
        const b = makeField({ id: 2, key: 'b' });

        m.archiveCreatorProperties.findValues.mockResolvedValue([
            {
                propertyDefinitionId: 1,
                valueText: 'same',
                valueOrder: 0,
            },
            {
                propertyDefinitionId: 2,
                valueText: 'old',
                valueOrder: 0,
            },
        ]);

        const prepared = await prepare(
            [a, b],
            [
                { key: a.key, value: 'same' },
                { key: 'b', value: 'new' },
            ],
        );

        const changes = await service.diff(repos, 1, prepared);

        expect(changes.keys).toEqual(['b']);
        expect(changes.before.b![0]!.value).toBe('old');
        expect(changes.after.b![0]!.value).toBe('new');
    });

    // Without prepared fields nothing is read or written.
    test('_TC563_diffAndWrite_skipWhenEmpty', async () => {
        const { m, repos } = makeRepos();

        expect(
            (await service.diff(repos, 1, { byKey: new Map() })).keys,
        ).toEqual([]);

        await service.write(
            repos,
            1,
            { byKey: new Map() },
            [],
        );

        expect(m.archiveCreatorProperties.findValues)
            .not.toHaveBeenCalled();

        expect(m.archiveCreatorProperties.replaceValues)
            .not.toHaveBeenCalled();
    });

    // Writing replaces exactly the given fields
    // and sets the creator id on every row.
    test('_TC564_write_replacesGivenFields', async () => {
        const { m, repos } = makeRepos();

        const prepared = await prepare(
            [
                makeField(),
                makeField({ id: 2, key: 'b' }),
            ],
            [
                { key: 'beteckning', value: 'x' },
                { key: 'b', value: 'y' },
            ],
        );

        await service.write(repos, 42, prepared, ['b']);

        expect(m.archiveCreatorProperties.replaceValues)
            .toHaveBeenCalledWith(
                42,
                [2],
                [
                    expect.objectContaining({
                        archiveCreatorId: 42,
                        valueText: 'y',
                    }),
                ],
            );
    });

    // The form field has plain booleans and its values sorted by row.
    test('_TC565_toFormField_shapesFieldAndSortsValues', () => {
        const def = makeField({
            isPublic: null,
            isRequired: null,
            isRepeatable: true,
        });

        const out = service.toFormField(
            def,
            [
                {
                    id: 2,
                    archiveCreatorId: 1,
                    propertyDefinitionId: 1,
                    valueText: 'b',
                    valueOrder: 1,
                },
                {
                    id: 1,
                    archiveCreatorId: 1,
                    propertyDefinitionId: 1,
                    valueText: 'a',
                    valueOrder: 0,
                },
            ],
            ['o'],
        );

        expect(out).toMatchObject({
            isPublic: true,
            isRequired: false,
            isRepeatable: true,
            options: ['o'],
        });

        expect(out.values.map((v) => v.value))
            .toEqual(['a', 'b']);

        // Explicit metadata values must also be preserved.
        const explicit = service.toFormField(
            makeField({
                isPublic: false,
                isRequired: true,
            }),
            [],
            ['A', 'B'],
        );

        expect(explicit).toMatchObject({
            key: 'beteckning',
            isPublic: false,
            isRequired: true,
            options: ['A', 'B'],
            values: [],
        });
    });

    // shape sorts stored values by row index.
    test('_TC601_shape_sortsValuesByRowIndex', () => {
        const rows = [
            {
                valueOrder: 2,
                valueText: 'Second',
            },
            {
                valueOrder: 0,
                valueText: 'First',
            },
        ] as Partial<ArchiveCreatorPropertyValue>[];

        const result = service.shape(makeField(), rows);

        expect(result.map((v) => v.value))
            .toEqual(['First', 'Second']);
    });

    // Identical values must not be reported as changes.
    test('_TC602_diff_ignoresIdenticalValues', async () => {
        const { m, repos } = makeRepos();

        m.archiveCreatorProperties.findValues.mockResolvedValue([
            {
                propertyDefinitionId: 1,
                valueText: 'same',
                valueOrder: 0,
            },
        ]);

        const prepared = await service.prepare(
            repos,
            layoutOf(makeField()),
            [{ key: 'beteckning', value: 'same' }],
            false,
            7,
        );

        const changes = await service.diff(repos, 1, prepared);

        expect(changes.keys).toEqual([]);
        expect(changes.before).toEqual({});
        expect(changes.after).toEqual({});
    });

    // Choices of one enum field are not valid for another.
    test('_TC603_prepare_keepsEnumChoicesPerField', async () => {
        const { m, repos } = makeRepos();
        m.propertyDefinitions.findActiveOptions.mockResolvedValue([
            { propertyDefinitionId: 1, value: 'a' },
            { propertyDefinitionId: 2, value: 'b' },
        ]);
        const layout = layoutOf(
            makeField({ dataType: 'enum' }),
            makeField({ id: 2, key: 'other', dataType: 'enum' }),
        );

        await expect(
            service.prepare(repos, layout, [{ key: 'beteckning', value: 'b' }], false, 1),
        ).rejects.toThrow('one of: a');
    });

    // Database types (Date, 0/1, numeric text) must not look like changes.
    test('_TC604_diff_ignoresDatabaseRepresentation', async () => {
        const { m, repos } = makeRepos();
        const fields = [
            makeField({ id: 1, key: 'd', dataType: 'date' }),
            makeField({ id: 2, key: 'b', dataType: 'boolean' }),
            makeField({ id: 3, key: 'n', dataType: 'number' }),
        ];
        m.archiveCreatorProperties.findValues.mockResolvedValue([
            { propertyDefinitionId: 1, valueDate: new Date('2026-02-28T00:00:00Z'), valueOrder: 0 },
            { propertyDefinitionId: 2, valueBoolean: 1, valueOrder: 0 },
            { propertyDefinitionId: 3, valueNumber: '1.5000', valueOrder: 0 },
        ]);
        const prepared = await prepare(fields, [
            { key: 'd', value: '2026-02-28' },
            { key: 'b', value: true },
            { key: 'n', value: 1.5 },
        ]);

        expect((await service.diff(repos, 1, prepared)).keys).toEqual([]);
    });

    // Publicerad is refused on a field without it, and isOwn must be a boolean.
    test('_TC605_prepare_refusesWrongOwnPublishedInput', async () => {
        await expect(
            prepare([makeField()], [{ key: 'beteckning', value: 'a', publishedText: 'p' }]),
        ).rejects.toThrow('no Eget/Publicerad');

        await expect(
            prepare(
                [makeField({ hasOwnPublished: true })],
                [{ key: 'beteckning', value: 'a', isOwn: 'yes' as unknown as boolean }],
            ),
        ).rejects.toThrow('isOwn must be true or false');
    });
});