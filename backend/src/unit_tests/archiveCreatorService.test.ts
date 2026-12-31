/**
 Unit tests for ArchiveCreatorService (create and edit). The UnitOfWork is fake: run() calls the
 work with fake repositories. The field service and the rules are real; the query service is faked.
 Test Naming Convention: _TCnnn_<function>_<description>. Test ids are permanent.
 */
import type { UnitOfWork } from '../config/db';
import { ArchiveCreatorFieldService } from '../services/archiveCreatorFieldService';
import type { ArchiveCreatorQueryService } from '../services/archiveCreatorQueryService';
import { ArchiveCreatorService } from '../services/archiveCreatorService';
import { ConflictError, NotFoundError, ValidationError } from '../services/errorService';
import { makeCreator, makeField, makeRepos } from './archiveCreatorFakes';

const setup = () => {
    const { m, repos } = makeRepos();
    const uow = { repos, run: jest.fn((work: (r: typeof repos) => Promise<unknown>) => work(repos)) };
    const queries = { getDetails: jest.fn().mockResolvedValue({ id: 1 }) };
    const service = new ArchiveCreatorService(uow as unknown as UnitOfWork, new ArchiveCreatorFieldService(),
        queries as unknown as ArchiveCreatorQueryService);
    m.archiveCreators.create.mockImplementation(async (row: object) => ({ id: 1, ...row }));
    return { m, uow, queries, service };
};
const nothingWritten = (m: ReturnType<typeof setup>['m']) => {
    expect(m.archiveCreators.create).not.toHaveBeenCalled();
    expect(m.archiveCreators.update).not.toHaveBeenCalled();
    expect(m.archiveCreatorProperties.replaceValues).not.toHaveBeenCalled();
    expect(m.changeLog.record).not.toHaveBeenCalled();
};

describe('ArchiveCreatorService.create', () => {
    // Defaults are set, the change is logged and the page is returned, all in one transaction
    test('_TC570_create_writesDefaultsAndLog', async () => {
        const { m, uow, queries, service } = setup();
        await expect(service.create({ creator: { name: '  New ' }, createdBy: 7 })).resolves.toEqual({ id: 1 });
        expect(uow.run).toHaveBeenCalledTimes(1);
        expect(m.archiveCreators.create).toHaveBeenCalledWith(expect.objectContaining({
            name: 'New', creatorType: 'corporate', parentId: null, isPublished: false, isUnderWork: false,
            externalId: null, createdBy: 7, updatedBy: 7,
        }));
        expect(m.changeLog.record).toHaveBeenCalledWith(expect.objectContaining({
            entityType: 'archive_creator', entityId: 1, action: 'create', oldValue: null,
            newValue: JSON.stringify({ name: 'New', parentId: null }), changedBy: 7,
        }));
        expect(queries.getDetails).toHaveBeenCalledWith(1);
    });

    // Parent, external id and fields are stored
    test('_TC571_create_withParentExternalIdAndFields', async () => {
        const { m, service } = setup();
        m.archiveCreators.findById.mockResolvedValue(makeCreator({ id: 2 }));
        m.archiveCreatorProperties.findActiveFields.mockResolvedValue([makeField()]);
        await service.create({ createdBy: null, creator: {
                name: 'N', parentId: 2, externalId: ' e1 ', fields: [{ key: 'beteckning', value: 'X' }] } });
        expect(m.archiveCreators.create).toHaveBeenCalledWith(expect.objectContaining({ parentId: 2, externalId: 'e1' }));
        expect(m.archiveCreatorProperties.replaceValues).toHaveBeenCalledWith(1, [1], expect.any(Array));
        expect(m.archiveCreators.findSiblings).toHaveBeenCalledWith(2);
        expect(m.archiveCreators.findByExternalId).toHaveBeenCalledWith('e1');
    });

    // Every refusal happens before anything is written
    test('_TC572_create_refusalsWriteNothing', async () => {
        const run = async (creator: any, error: new (message: string) => Error, prep: (m: ReturnType<typeof setup>['m']) => void = () => {}) => {
            const { m, service } = setup();
            prep(m);
            await expect(service.create({ creator, createdBy: 1 })).rejects.toThrow(error);
            nothingWritten(m);
        };
        await run({ name: '  ' }, ValidationError);
        await run({ name: 'N', startYear: 2001, endYear: 2000 }, ValidationError);
        await run({ name: 'N', parentId: 9 }, NotFoundError);
        await run({ name: 'N' }, ConflictError, (m) => m.archiveCreators.findSiblings.mockResolvedValue([{ id: 2, name: 'n' }]));
        await run({ name: 'N', externalId: 'e' }, ConflictError,
            (m) => m.archiveCreators.findByExternalId.mockResolvedValue(makeCreator({ id: 2 })));
        await run({ name: 'N' }, ValidationError,
            (m) => m.archiveCreatorProperties.findActiveFields.mockResolvedValue([makeField({ isRequired: true })]));
    });

    // Every sent column and field value reaches the repositories
    test('_TC610_create_storesSentColumnsAndValues', async () => {
        const { m, service } = setup();
        m.archiveCreatorProperties.findActiveFields.mockResolvedValue([makeField()]);

        await service.create({ createdBy: 7, creator: {
                name: 'N', startYear: 1998, endYear: 2020, description: ' Text ',
                fields: [{ key: 'beteckning', value: 'X' }] } });

        expect(m.archiveCreators.create).toHaveBeenCalledWith(expect.objectContaining({
            startYear: 1998, endYear: 2020, description: 'Text',
        }));
        expect(m.archiveCreatorProperties.replaceValues).toHaveBeenCalledWith(1, [1], [
            expect.objectContaining({ archiveCreatorId: 1, propertyDefinitionId: 1, valueText: 'X' }),
        ]);
    });

    // Without an external id there is nothing to check for uniqueness
    test('_TC619_create_withoutExternalId_skipsUniquenessCheck', async () => {
        const { m, service } = setup();

        await service.create({
            createdBy: 1,
            creator: { name: 'New creator' },
        });

        expect(m.archiveCreators.findByExternalId).not.toHaveBeenCalled();
    });

    // Creating at the top level reads no parent and checks the top-level names
    test('_TC620_create_withNullParent_skipsParentValidation', async () => {
        const { m, service } = setup();

        await service.create({
            createdBy: 1,
            creator: {
                name: 'New creator',
                parentId: null,
            },
        });

        expect(m.archiveCreators.findById).not.toHaveBeenCalled();
        expect(m.archiveCreators.findSiblings).toHaveBeenCalledWith(null);
    });
});

describe('ArchiveCreatorService.edit', () => {
    const edit = (service: ArchiveCreatorService, changes: object) =>
        service.edit({ archiveCreatorId: 1, changes, updatedBy: 8 });

    // A missing creator is 404
    test('_TC573_edit_missingCreator', async () => {
        const { m, service } = setup();
        await expect(edit(service, { name: 'x' })).rejects.toThrow(NotFoundError);
        nothingWritten(m);
    });

    // Changed columns are written and logged with old and new values
    test('_TC574_edit_writesColumnsAndLog', async () => {
        const { m, queries, service } = setup();
        m.archiveCreators.findById.mockResolvedValue(makeCreator({ name: 'Old' }));
        await edit(service, { name: 'New' });
        expect(m.archiveCreators.update).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'New', updatedBy: 8 }));
        expect(m.changeLog.record).toHaveBeenCalledWith(expect.objectContaining({
            action: 'update', oldValue: '{"name":"Old"}', newValue: '{"name":"New"}', changedBy: 8,
        }));
        expect(queries.getDetails).toHaveBeenCalledWith(1);
        expect(m.archiveCreators.findSiblings).toHaveBeenCalledWith(null);
        expect(m.archiveCreators.findByExternalId).not.toHaveBeenCalled();
    });

    // Sending what is already stored writes and logs nothing
    test('_TC575_edit_noRealChange', async () => {
        const { m, service } = setup();
        m.archiveCreators.findById.mockResolvedValue(makeCreator({ name: 'Same' }));
        await edit(service, { name: ' Same ' });
        nothingWritten(m);
        expect(m.archiveCreators.findSiblings).not.toHaveBeenCalled();
        expect(m.archiveCreators.findByExternalId).not.toHaveBeenCalled();
    });

    // A change of fields only is written and logged under "fields"
    test('_TC576_edit_fieldOnlyChange', async () => {
        const { m, service } = setup();
        m.archiveCreators.findById.mockResolvedValue(makeCreator());
        m.archiveCreatorProperties.findActiveFields.mockResolvedValue([makeField()]);
        await edit(service, { fields: [{ key: 'beteckning', value: 'X' }] });
        expect(m.archiveCreatorProperties.replaceValues).toHaveBeenCalled();
        const log = m.changeLog.record.mock.calls[0]![0];
        expect(JSON.parse(log.oldValue)).toEqual({ fields: { beteckning: [] } });
        expect(JSON.parse(log.newValue).fields.beteckning[0].value).toBe('X');
        expect(m.archiveCreators.findSiblings).not.toHaveBeenCalled();
        expect(m.archiveCreators.findByExternalId).not.toHaveBeenCalled();
    });

    // Moving checks the parent and that the name is free there
    test('_TC577_edit_moveChecksParentAndName', async () => {
        const { m, service } = setup();
        m.archiveCreators.findById.mockImplementation(async (id: number) => makeCreator({ id, name: 'N' }));
        m.archiveCreators.findSiblings.mockResolvedValue([{ id: 3, name: 'n' }]);
        await expect(edit(service, { parentId: 2 })).rejects.toThrow(ConflictError);
        expect(m.archiveCreators.findSiblings).toHaveBeenCalledWith(2);
        await expect(edit(service, { parentId: 1 })).rejects.toThrow('own parent');
        nothingWritten(m);
    });

    // Year check uses the stored year together with the sent one
    test('_TC578_edit_refusesYearsAgainstStored', async () => {
        const { m, service } = setup();
        m.archiveCreators.findById.mockResolvedValue(makeCreator({ startYear: 2000 }));
        await expect(edit(service, { endYear: 1999 })).rejects.toThrow(ValidationError);
        nothingWritten(m);
    });

    // An external id used by another creator is a conflict; its own is fine
    test('_TC579_edit_externalIdUniqueness', async () => {
        const { m, service } = setup();
        m.archiveCreators.findById.mockResolvedValue(makeCreator());
        m.archiveCreators.findByExternalId.mockResolvedValue(makeCreator({ id: 2 }));
        await expect(edit(service, { externalId: 'e' })).rejects.toThrow(ConflictError);
        m.archiveCreators.findByExternalId.mockResolvedValue(makeCreator({ id: 1 }));
        await expect(edit(service, { externalId: 'e' })).resolves.toBeDefined();
    });

    // Renaming checks the siblings under the current parent; moving to the top checks the top level
    test('_TC608_edit_nameCheckUsesRightParent', async () => {
        const { m, service } = setup();
        m.archiveCreators.findById.mockResolvedValue(makeCreator({ name: 'Old', parentId: 5 }));
        m.archiveCreators.findSiblings.mockResolvedValue([{ id: 2, name: 'Taken' }]);

        await expect(edit(service, { name: 'taken' })).rejects.toThrow(ConflictError);
        expect(m.archiveCreators.findSiblings).toHaveBeenLastCalledWith(5);

        m.archiveCreators.findSiblings.mockResolvedValue([{ id: 2, name: 'Old' }]);
        await expect(edit(service, { parentId: null })).rejects.toThrow('at the top level');
        expect(m.archiveCreators.findSiblings).toHaveBeenLastCalledWith(null);
        nothingWritten(m);
    });

    // Columns and fields changed together are both in the log, inside one transaction
    test('_TC609_edit_logsColumnsAndFieldsInOneTransaction', async () => {
        const { m, uow, service } = setup();
        m.archiveCreators.findById.mockResolvedValue(makeCreator({ name: 'Old' }));
        m.archiveCreatorProperties.findActiveFields.mockResolvedValue([makeField()]);

        await edit(service, { name: 'New', fields: [{ key: 'beteckning', value: 'X' }] });

        expect(uow.run).toHaveBeenCalledTimes(1);
        const log = m.changeLog.record.mock.calls[0]![0];
        expect(JSON.parse(log.newValue)).toMatchObject({ name: 'New', fields: { beteckning: [{ value: 'X' }] } });
        expect(JSON.parse(log.oldValue)).toEqual({ name: 'Old', fields: { beteckning: [] } });
    });
});