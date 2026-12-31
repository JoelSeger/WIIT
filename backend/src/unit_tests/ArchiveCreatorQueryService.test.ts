/**
 Unit tests for ArchiveCreatorQueryService. The repositories are fakes, the field service is real.
 Test Naming Convention: _TCnnn_<function>_<description>. Test ids are permanent.
 */
import type { UnitOfWork } from '../config/db';
import { ArchiveCreatorFieldService } from '../services/archiveCreatorFieldService';
import { ArchiveCreatorQueryService } from '../services/archiveCreatorQueryService';
import { NotFoundError } from '../services/errorService';
import { makeCreator, makeField, makeRepos, makeTab } from './archiveCreatorFakes';

const setup = () => {
    const { m, repos } = makeRepos();
    const service = new ArchiveCreatorQueryService({ repos } as unknown as UnitOfWork, new ArchiveCreatorFieldService());
    return { m, service };
};

/** The tabs of an arkivbildare in the database after migration 017, in their order. */
const CREATOR_TABS = [
    makeTab('allmant'),
    makeTab('beskrivning'),
    makeTab('ingaende_arkivbildare', 'children'),
    makeTab('ingaende_arkiv', 'archives'),
    makeTab('klassificeringsstrukturer', 'structures'),
    makeTab('historik'),
];

describe('ArchiveCreatorQueryService', () => {
    // The list is what the repository returns
    test('_TC566_list_returnsSummaries', async () => {
        const { m, service } = setup();
        m.archiveCreators.findSummaries.mockResolvedValue([{ id: 1, name: 'A' }]);
        await expect(service.list()).resolves.toEqual([{ id: 1, name: 'A' }]);
    });

    // A missing creator is 404
    test('_TC567_getDetails_missingCreator', async () => {
        await expect(setup().service.getDetails(9)).rejects.toThrow(NotFoundError);
    });

    // Each of the six tabs of an arkivbildare gets the content of its kind
    test('_TC568_getDetails_buildsEveryTabKind', async () => {
        const { m, service } = setup();
        const creator = makeCreator({ parentId: 2 });
        m.archiveCreators.findById.mockImplementation(async (id: number) =>
            id === 1 ? creator : makeCreator({ id: 2, name: 'Parent' }));
        m.propertyDefinitions.findActiveTabs.mockResolvedValue(CREATOR_TABS);
        m.archiveCreatorProperties.findConfiguredTabs.mockResolvedValue(CREATOR_TABS);
        m.archiveCreatorProperties.findActiveFields.mockResolvedValue([
            makeField({ id: 1, key: 'organisationskod' }),
            makeField({ id: 2, key: 'arkivbildarens_historik', dataType: 'longtext', tabKey: 'historik' }),
        ]);
        m.archiveCreatorProperties.findValues.mockResolvedValue([
            { propertyDefinitionId: 1, valueText: '202100-4920', valueOrder: 0 },
            { propertyDefinitionId: 2, valueText: 'History', valueOrder: 0 },
        ]);
        m.archiveCreators.findChildren.mockResolvedValue([makeCreator({ id: 3, name: 'Child' })]);
        m.archives.findByCreator.mockResolvedValue([{ id: 4, name: 'Arkiv' }]);
        m.archiveCreators.findClassificationStructures.mockResolvedValue(
            [{ id: 5, name: 'Plan', structureType: 'klassificering' }]);

        const d = await service.getDetails(1);

        expect(d.general.parent).toEqual({ id: 2, name: 'Parent' });
        expect(d.tabs.map((t) => [t.tabKey, t.kind])).toEqual(CREATOR_TABS.map((t) => [t.key, t.kind]));
        const [allmant, beskrivning, barn, arkiv, strukturer, historik] = d.tabs;
        expect(allmant!.fields).toMatchObject([{ key: 'organisationskod', values: [{ value: '202100-4920' }] }]);
        expect(beskrivning!.fields).toEqual([]);
        expect(barn!.children).toEqual([{ id: 3, name: 'Child', startYear: null, endYear: null }]);
        expect(arkiv!.archives).toEqual([{ id: 4, name: 'Arkiv', referenceCode: null }]);
        expect(strukturer!.structures)
            .toEqual([{ id: 5, name: 'Plan', version: null, structureType: 'klassificering' }]);
        expect(historik!.fields).toMatchObject([{ key: 'arkivbildarens_historik', values: [{ value: 'History' }] }]);
    });

    // Lists for tabs that are not shown are not read, and empty columns become null
    test('_TC569_getDetails_skipsUnshownListsAndNormalizes', async () => {
        const { m, service } = setup();
        m.archiveCreators.findById.mockResolvedValue(makeCreator({ isPublished: null }));
        const d = await service.getDetails(1);
        expect(m.archiveCreators.findChildren).not.toHaveBeenCalled();
        expect(m.archives.findByCreator).not.toHaveBeenCalled();
        expect(m.archiveCreators.findClassificationStructures).not.toHaveBeenCalled();
        expect(d.general).toEqual({
            name: 'Malmö universitet', creatorType: 'corporate', isPublished: false, isUnderWork: false,
            parent: null, startYear: null, endYear: null, description: null, externalId: null,
        });
        expect(d.metadata).toEqual({ createdAt: null, createdBy: null, updatedAt: null, updatedBy: null });
    });

    // Each tab gets only its own fields, and each field only its own values and choices
    test('_TC606_getDetails_keepsFieldsValuesAndOptionsApart', async () => {
        const { m, service } = setup();
        m.archiveCreators.findById.mockResolvedValue(makeCreator());
        m.archiveCreatorProperties.findConfiguredTabs.mockResolvedValue([makeTab('allmant'), makeTab('beskrivning')]);
        m.propertyDefinitions.findActiveTabs.mockResolvedValue([makeTab('allmant'), makeTab('beskrivning')]);
        m.archiveCreatorProperties.findActiveFields.mockResolvedValue([
            makeField({ id: 1, key: 'a', dataType: 'enum' }),
            makeField({ id: 2, key: 'b', dataType: 'enum', tabKey: 'beskrivning' }),
        ]);
        m.archiveCreatorProperties.findValues.mockResolvedValue([
            { propertyDefinitionId: 1, valueText: 'x', valueOrder: 0 },
            { propertyDefinitionId: 2, valueText: 'y', valueOrder: 0 },
        ]);
        m.propertyDefinitions.findActiveOptions.mockResolvedValue([
            { propertyDefinitionId: 1, value: 'x' },
            { propertyDefinitionId: 2, value: 'y' },
        ]);

        const d = await service.getDetails(1);

        expect(d.tabs.map((t) => t.fields.map((f) => [f.key, f.options, f.values.map((v) => v.value)]))).toEqual([
            [['a', ['x'], ['x']]],
            [['b', ['y'], ['y']]],
        ]);
    });

    // Stored columns and metadata are passed through to the page
    test('_TC607_getDetails_returnsStoredColumnsAndMetadata', async () => {
        const { m, service } = setup();
        const createdAt = new Date('2026-01-01');
        const updatedAt = new Date('2026-02-01');
        m.archiveCreators.findById.mockResolvedValue(makeCreator({
            startYear: 1998, endYear: 2020, description: 'Text', externalId: 'e1',
            isPublished: true, isUnderWork: true, createdAt, createdBy: 3, updatedAt, updatedBy: 4,
        }));

        const d = await service.getDetails(1);

        expect(d.general).toMatchObject({
            startYear: 1998, endYear: 2020, description: 'Text', externalId: 'e1',
            isPublished: true, isUnderWork: true,
        });
        expect(d.metadata).toEqual({ createdAt, createdBy: 3, updatedAt, updatedBy: 4 });
    });

    // Repository errors must propagate to the caller.
    test('_TC611_list_propagatesRepositoryError', async () => {
        const { m, service } = setup();
        const error = new Error('Database error');

        m.archiveCreators.findSummaries.mockRejectedValue(error);

        await expect(service.list()).rejects.toBe(error);
        expect(m.archiveCreators.findSummaries).toHaveBeenCalledTimes(1);
    });

    // A missing creator must stop the details-building process.
    test('_TC612_getDetails_stopsWhenCreatorIsMissing', async () => {
        const { m, service } = setup();

        m.archiveCreators.findById.mockResolvedValue(undefined);

        await expect(service.getDetails(9)).rejects.toThrow(
            'Archive creator 9 was not found',
        );

        expect(m.archiveCreators.findById).toHaveBeenCalledWith(9);
        expect(m.archiveCreatorProperties.findConfiguredTabs).not.toHaveBeenCalled();
        expect(m.archiveCreatorProperties.findValues).not.toHaveBeenCalled();
        expect(m.archiveCreators.findChildren).not.toHaveBeenCalled();
        expect(m.archives.findByCreator).not.toHaveBeenCalled();
        expect(m.archiveCreators.findClassificationStructures).not.toHaveBeenCalled();
    });

    // When there is no parent, the repository must only be queried for the creator itself.
    test('_TC613_getDetails_doesNotFetchParentWhenParentIdIsNull', async () => {
        const { m, service } = setup();

        m.archiveCreators.findById.mockResolvedValue(
            makeCreator({ id: 1, parentId: null }),
        );

        const details = await service.getDetails(1);

        expect(m.archiveCreators.findById).toHaveBeenCalledTimes(1);
        expect(m.archiveCreators.findById).toHaveBeenCalledWith(1);
        expect(details.general.parent).toBeNull();
    });

    // Values and options belonging to one field must never appear on another field.
    test('_TC614_getDetails_keepsFieldValuesAndOptionsSeparated', async () => {
        const { m, service } = setup();

        m.archiveCreators.findById.mockResolvedValue(makeCreator());

        // Both tabs must exist in the active tabs repository.
        m.propertyDefinitions.findActiveTabs.mockResolvedValue([
            makeTab('allmant'),
            makeTab('beskrivning'),
        ]);

        m.archiveCreatorProperties.findConfiguredTabs.mockResolvedValue([
            makeTab('allmant'),
            makeTab('beskrivning'),
        ]);

        m.archiveCreatorProperties.findActiveFields.mockResolvedValue([
            makeField({
                id: 1,
                key: 'first',
                tabKey: 'allmant',
                dataType: 'enum',
            }),
            makeField({
                id: 2,
                key: 'second',
                tabKey: 'beskrivning',
                dataType: 'enum',
            }),
        ]);

        m.archiveCreatorProperties.findValues.mockResolvedValue([
            { propertyDefinitionId: 1, valueText: 'first-value', valueOrder: 0 },
            { propertyDefinitionId: 2, valueText: 'second-value', valueOrder: 0 },
        ]);

        m.propertyDefinitions.findActiveOptions.mockResolvedValue([
            { propertyDefinitionId: 1, value: 'first-option' },
            { propertyDefinitionId: 2, value: 'second-option' },
        ]);

        const details = await service.getDetails(1);

        expect(details.tabs).toHaveLength(2);

        expect(details.tabs[0]!.fields).toHaveLength(1);
        expect(details.tabs[1]!.fields).toHaveLength(1);

        expect(details.tabs[0]!.fields[0]).toMatchObject({
            key: 'first',
            options: ['first-option'],
            values: [{ value: 'first-value' }],
        });

        expect(details.tabs[1]!.fields[0]).toMatchObject({
            key: 'second',
            options: ['second-option'],
            values: [{ value: 'second-value' }],
        });
    });

    // Defensive case: no migration gives an arkivbildare these node tabs, but the foreign key of
    // archive_creator_tabs allows such a row, and the service must leave it out of the page.
    test('_TC615_getDetails_ignoresActivitiesAndDiagramTabs', async () => {
        const { m, service } = setup();

        m.archiveCreators.findById.mockResolvedValue(makeCreator());

        m.archiveCreatorProperties.findConfiguredTabs.mockResolvedValue([
            makeTab('activities', 'activities'),
            makeTab('diagram', 'diagram'),
        ]);

        const details = await service.getDetails(1);

        expect(details.tabs).toEqual([]);

        expect(m.archiveCreators.findChildren).not.toHaveBeenCalled();
        expect(m.archives.findByCreator).not.toHaveBeenCalled();
        expect(m.archiveCreators.findClassificationStructures).not.toHaveBeenCalled();
    });

    // Each visible list must be fetched using the current creator's ID.
    test('_TC616_getDetails_fetchesVisibleListsWithCreatorId', async () => {
        const { m, service } = setup();

        m.archiveCreators.findById.mockResolvedValue(
            makeCreator({ id: 42, parentId: null }),
        );

        m.archiveCreatorProperties.findConfiguredTabs.mockResolvedValue([
            makeTab('ingaende_arkivbildare', 'children'),
            makeTab('ingaende_arkiv', 'archives'),
            makeTab('klassificeringsstrukturer', 'structures'),
        ]);

        await service.getDetails(42);

        expect(m.archiveCreators.findChildren).toHaveBeenCalledTimes(1);
        expect(m.archiveCreators.findChildren).toHaveBeenCalledWith(42);

        expect(m.archives.findByCreator).toHaveBeenCalledTimes(1);
        expect(m.archives.findByCreator).toHaveBeenCalledWith(42);

        expect(m.archiveCreators.findClassificationStructures).toHaveBeenCalledTimes(1);
        expect(m.archiveCreators.findClassificationStructures).toHaveBeenCalledWith(42);
    });

    // A failure in one of the parallel repository calls must reject getDetails.
    test('_TC617_getDetails_propagatesRepositoryError', async () => {
        const { m, service } = setup();
        const error = new Error('Could not load creator properties');

        m.archiveCreators.findById.mockResolvedValue(makeCreator());
        m.archiveCreatorProperties.findValues.mockRejectedValue(error);

        await expect(service.getDetails(1)).rejects.toBe(error);
    });

    // Choices are read once, and only for the enum fields.
    test('_TC618_getDetails_loadsOptionsOnlyForEnumFields', async () => {
        const { m, service } = setup();

        m.archiveCreators.findById.mockResolvedValue(makeCreator());

        m.propertyDefinitions.findActiveTabs.mockResolvedValue([
            makeTab('allmant'),
        ]);

        m.archiveCreatorProperties.findConfiguredTabs.mockResolvedValue([
            makeTab('allmant'),
        ]);

        m.archiveCreatorProperties.findActiveFields.mockResolvedValue([
            makeField({ id: 1, key: 'status', dataType: 'enum' }),
            makeField({ id: 2, key: 'name', dataType: 'text' }),
            makeField({ id: 3, key: 'category', dataType: 'enum' }),
            makeField({ id: 4, key: 'date', dataType: 'date' }),
        ]);

        m.archiveCreatorProperties.findValues.mockResolvedValue([]);
        m.propertyDefinitions.findActiveOptions.mockResolvedValue([]);
        await service.getDetails(1);
        expect(m.propertyDefinitions.findActiveOptions)
            .toHaveBeenCalledTimes(1);
        expect(m.propertyDefinitions.findActiveOptions)
            .toHaveBeenCalledWith([1, 3]);
    });
});