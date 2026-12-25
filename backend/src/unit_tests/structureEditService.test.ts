/**
 Unit tests for StructureEditService (services/structureEditService.ts).
 The service gets a UnitOfWork through the constructor, and the tests give it a fake one: plain
 objects full of jest.fn() for the repositories it uses (structures, nodes, the tab data, the
 archives, the archive creators and changeLog). getDetails reads straight from uow.repos, while
 setPublished and edit do their work inside uow.run, which normally opens a transaction.
 run just calls the work right away with the same fake repositories. Nothing touches any db.
 The checks of the Beskrivningsfält and of the previous version (structureTabDataRules) are not
 mocked, the real functions run with the fake structures.


 Test Naming Convention: _TCnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing TC id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests
    (check the highest TC id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the TCnnn part stays.
 */


import type { UnitOfWork } from '../config/db';
import type { Structure } from '../models/structure/structure';
import type { StructureFieldDefinition, StructureTabData } from '../models/structure/structureTabData';
import { ConflictError, NotFoundError, ValidationError } from '../services/errorService';
import { StructureEditService } from '../services/structureEditService';


/* setup for the tests */

const makeStructure = (overrides: Partial<Structure> = {}): Structure => ({
    id: 10,
    code: 'GV-1',
    name: 'Gallringsplan',
    structureType: 'arkivschema',
    description: 'Beskrivning',
    validFrom: new Date('2026-01-01'),
    validTo: null,

    isPublished: false,
    agencyCode: null,
    agencyName: null,

    languageCode: 'swe',
    license: null,
    version: '1',
    previousStructureId: null,
    externalId: null,
    ...overrides,

});

const makeTabData = (overrides: Partial<StructureTabData> = {}): StructureTabData =>({
    isUnderWork: false,
    isListedInNavigator: true,
    fields: [],
    ...overrides,

});


const DEFINITIONS: StructureFieldDefinition[] = [
    { key: 'beslut', label: 'Beslut om fastställande', dataType: 'text', tab: 'beskrivning', hasOwnPublished: true, sortOrder: 1 },
    { key: 'beslutsdatum', label: 'Beslutsdatum', dataType: 'date', tab: 'beskrivning', hasOwnPublished: false, sortOrder: 2 },
    { key: 'historik', label: 'Historik', dataType: 'longtext', tab: 'allmant', hasOwnPublished: false, sortOrder: 3 },
];


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('StructureEditService', () =>{
    let stored: Map<number, Structure>;
    let structures: {
        findById: jest.Mock;
        findByCode: jest.Mock;
        findSummaries: jest.Mock;
        setPublished: jest.Mock;
        update: jest.Mock;
    };
    let nodes: { setPublishedByStructure: jest.Mock; countByStructure: jest.Mock };
    let dbStructureTabData: { find: jest.Mock; findDefinitions: jest.Mock; save: jest.Mock };
    let archiveStructures: { find: jest.Mock };
    let archives: { findById: jest.Mock };
    let archiveCreators: { findById: jest.Mock };
    let changeLog: { record: jest.Mock; recordMany: jest.Mock };
    let repos: Record<string, unknown>;
    let uow: { repos: Record<string, unknown>; run: jest.Mock };
    let service: StructureEditService;

    beforeEach(() =>{
        stored = new Map([[10, makeStructure()]]);

        structures = {
            findById: jest.fn(async (id: number) => stored.get(id)),
            findByCode: jest.fn().mockResolvedValue(undefined),
            findSummaries: jest.fn(),
            setPublished: jest.fn(),
            update: jest.fn(),
        };
        nodes = { setPublishedByStructure: jest.fn().mockResolvedValue([]), countByStructure: jest.fn().mockResolvedValue(0) };
        dbStructureTabData = {
            find: jest.fn().mockResolvedValue(makeTabData()),
            findDefinitions: jest.fn().mockResolvedValue(DEFINITIONS),
            save: jest.fn(),
        };
        archiveStructures = { find: jest.fn().mockResolvedValue([]) };
        archives = { findById: jest.fn() };
        archiveCreators = { findById: jest.fn() };
        changeLog = { record: jest.fn(), recordMany: jest.fn() };

        repos = { structures, nodes, dbStructureTabData, archiveStructures, archives, archiveCreators, changeLog };
        uow = { repos, run: jest.fn(async (work: (r: typeof repos) => Promise<unknown>) => work(repos)) };

        service = new StructureEditService(uow as unknown as UnitOfWork);
    });

    const expectNothingSaved = () =>{
        expect(structures.update).not.toHaveBeenCalled();
        expect(structures.setPublished).not.toHaveBeenCalled();
        expect(nodes.setPublishedByStructure).not.toHaveBeenCalled();
        expect(dbStructureTabData.save).not.toHaveBeenCalled();
        expect(changeLog.record).not.toHaveBeenCalled();
        expect(changeLog.recordMany).not.toHaveBeenCalled();
    };



    describe('setPublished', () =>{

        /*
         Verifies publishing a structure: the structure and its nodes are published in the same
         transaction, and there is one change log row for the structure and one for every node
         that changed. The old and new values are JSON objects, since the db does not accept a
         plain true or false there.
         */
        test('_TC479_setPublished_publishesStructureAndNodes', async () =>{
            nodes.setPublishedByStructure.mockResolvedValue([{id: 21}, {id: 22}]);

            const result = await service.setPublished(10, true, 7);

            expect(uow.run).toHaveBeenCalledTimes(1);
            expect(structures.setPublished).toHaveBeenCalledWith(10, true);
            expect(nodes.setPublishedByStructure).toHaveBeenCalledWith(10, true);

            const row ={
                action: 'publish',
                oldValue: '{"isPublished":false}',
                newValue: '{"isPublished":true}' ,
                comment: 'Changed the published status',
                changedBy: 7,
                structureId: 10,
            };
            expect(changeLog.record).toHaveBeenCalledTimes(1);
            expect(changeLog.record).toHaveBeenCalledWith({ ...row, entityType: 'structure', entityId: 10 });
            expect(changeLog.recordMany).toHaveBeenCalledTimes(1);
            expect(changeLog.recordMany).toHaveBeenCalledWith([
                { ...row, entityType: 'node', entityId: 21 },
                { ...row, entityType: 'node', entityId: 22 },
            ]);

            expect(result.parent).toEqual({...makeStructure(), isPublished: true});
            expect(result.children).toEqual([{ id: 21 }, { id: 22 }]);
        });


        /*
         Verifies unpublishing without a logged in user: the action is unpublish, the values are
         the other way round and changedBy is null. A structure without nodes gets only its own
         change log row.
         */
        test('_TC480_setPublished_unpublishesWithoutUser', async () =>{
            stored.set(10, makeStructure({ isPublished: true }));

            const result = await service.setPublished(10, false, null);

            expect(structures.setPublished).toHaveBeenCalledWith(10, false);
            expect(nodes.setPublishedByStructure).toHaveBeenCalledWith(10, false);
            expect(changeLog.record).toHaveBeenCalledTimes(1);
            expect(changeLog.record).toHaveBeenCalledWith({
                entityType: 'structure', entityId: 10, structureId: 10,
                action: 'unpublish',
                oldValue: '{"isPublished":true}',
                newValue: '{"isPublished":false}',
                comment: 'Changed the published status',
                changedBy: null,
            });
            expect(changeLog.recordMany).toHaveBeenCalledWith([]);
            expect(result.parent.isPublished).toBe(false);
            expect(result.children).toEqual([]);
        });


        /*
         Verifies publishing a structure that is already published: the structure itself is not
         saved or logged again, but its nodes are still published, since some of them may have
         been unpublished by hand. Here that is node 21, which gets its own change log row. The
         db can give back 1 instead of true, that counts as published too.
         */
        test('_TC481_setPublished_sameStateOnlyChangesTheNodes', async () =>{
            stored.set(10, makeStructure({ isPublished: 1 as unknown as boolean }));
            nodes.setPublishedByStructure.mockResolvedValue([{ id: 21 }]);

            const result = await service.setPublished(10, true, 7);

            expect(structures.setPublished).not.toHaveBeenCalled();
            expect(changeLog.record).not.toHaveBeenCalled();

            expect(nodes.setPublishedByStructure).toHaveBeenCalledWith(10, true);
            expect(changeLog.recordMany).toHaveBeenCalledWith([
                expect.objectContaining({ entityType: 'node', entityId: 21, action: 'publish', changedBy: 7 }),
            ]);
            expect(result.children).toEqual([{ id: 21 }]);
        });


        /*
         Verifies that a structure that does not exist gives a NotFoundError and nothing is
         saved.
         */
        test('_TC482_setPublished_throwsWhenStructureIsMissing', async () =>{
            await expect(service.setPublished(99, true, 7)).rejects.toThrow(NotFoundError);
            await expect(service.setPublished(99, true, 7)).rejects.toThrow('Structure 99 was not found');

            expectNothingSaved();
        });
    });



    describe('findSummaries and list', () =>{

        /*
         Verifies that both ask the repository for the summaries with the type and the
         published only choice, and give back what it answers. list shows everything when
         nothing else is said.
         */
        test('_TC483_findSummaries_passesTypeAndPublicOnly', async () =>{
            const summaries = [{ id: 10, code: 'GV-1', name: 'Gallringsplan', structureType: 'arkivschema', isPublished: true, version: '1' }];
            structures.findSummaries.mockResolvedValue(summaries);

            expect(await service.findSummaries('arkivschema', true)).toBe(summaries);
            expect(structures.findSummaries).toHaveBeenLastCalledWith('arkivschema', true);

            expect(await service.list()).toBe(summaries);
            expect(structures.findSummaries).toHaveBeenLastCalledWith(undefined, false);

            await service.list('forvaring', true);
            expect(structures.findSummaries).toHaveBeenLastCalledWith('forvaring', true);
            expect(uow.run).not.toHaveBeenCalled();

        });

    });



    describe('getDetails', () =>{

        /*
         Verifies a structure with everything filled in: each value ends up on the right tab of
         the page, the flags come from the tab data, the dates are given as YYYY-MM-DD (from a
         Date and from text with a time after it), and the previous version, the archive creator
         and the archive with its creator are looked up.
         */
        test('_TC484_getDetails_putsEverythingOnTheRightTab', async () => {
            const updatedAt = new Date('2026-11-30T10:00:00Z');
            stored.set(10, makeStructure({
                isPublished: true,
                validTo: '2027-06-30 00:00:00' as unknown as Date,
                previousStructureId: 9,
                archiveCreatorId:5,
                agencyCode: 'SE2120001234',
                agencyName: 'Exempel kommun',
                license: 'CC0',
                externalId: 'ext-10',
                updatedAt,
                updatedBy: 7,

            }));

            stored.set(9, makeStructure({ id: 9, name: 'Gammal plan', version: undefined as unknown as null }));
            dbStructureTabData.find.mockResolvedValue(makeTabData({ isUnderWork: true, isListedInNavigator: false }));
            archiveCreators.findById.mockImplementation(async (id: number) =>
                ({ 5: { id: 5, name: 'Kommunstyrelsen' }, 8: { id: 8, name: 'Socialnämnden' } } as Record<number, unknown>)[id]);
            archiveStructures.find.mockResolvedValue([{ archiveId: 3 }]);
            archives.findById.mockResolvedValue({ id: 3, name: 'Kommunarkivet', archiveCreatorId: 8 });
            nodes.countByStructure.mockResolvedValue(42);

            const details = await service.getDetails(10);

            expect(details).toEqual({
                id: 10,
                code: 'GV-1',
                structureType: 'arkivschema',
                allmant: {
                    name: 'Gallringsplan',
                    version:'1',
                    isPublished: true,
                    isUnderWork: true,
                    isListedInNavigator: false,
                    previousStructure: { id: 9,name: 'Gammal plan', version: null },
                    archiveCreator: { id: 5, name: 'Kommunstyrelsen' },
                    archives: [{ archiveId: 3, archiveName: 'Kommunarkivet', creatorId: 8, creatorName: 'Socialnämnden' }],
                    validFrom: '2026-01-01',
                    validTo: '2027-06-30',
                    fields: [expect.objectContaining({key: 'historik'})],
                },
                beskrivning: {
                    description: 'Beskrivning',
                    fields: [expect.objectContaining({ key: 'beslut' }), expect.objectContaining({ key: 'beslutsdatum' })],
                },
                strukturenheter: { total: 42 },
                metadata: {
                    agencyCode: 'SE2120001234',
                    agencyName:'Exempel kommun',
                    languageCode: 'swe',
                    license: 'CC0',
                    externalId:'ext-10',
                    updatedAt,
                    updatedBy: 7,
                },
            });
            expect(archiveStructures.find).toHaveBeenCalledWith({ structureId: 10 });
            expect(dbStructureTabData.find).toHaveBeenCalledWith(10);
            expect(dbStructureTabData.findDefinitions).toHaveBeenCalledWith('arkivschema');
            expect(nodes.countByStructure).toHaveBeenCalledWith(10);
            expect(uow.run).not.toHaveBeenCalled();
        });


        /*
         Verifies a structure with almost nothing filled in: what is missing comes back as null
         (not undefined), and nothing is looked up that the structure does not point to.
         */
        test('_TC485_getDetails_givesNullForWhatIsMissing', async () =>{
            stored.set(10, makeStructure({ description: null, version: null, validFrom: null }));
            dbStructureTabData.findDefinitions.mockResolvedValue([]);

            const details = await service.getDetails(10);

            expect(details.allmant).toMatchObject({
                version: null,
                isPublished:false,
                isUnderWork: false,
                isListedInNavigator:true,

                previousStructure: null,
                archiveCreator: null,
                archives: [],
                validFrom: null,
                validTo: null,
                fields: [],

            });
            expect(details.beskrivning).toEqual({ description: null, fields: [] });
            expect(details.strukturenheter).toEqual({ total: 0 });
            expect(details.metadata).toEqual({
                agencyCode: null, agencyName: null, languageCode: 'swe', license: null,
                externalId: null, updatedAt: null, updatedBy: null,
            });

            expect(structures.findById).toHaveBeenCalledTimes(1);
            expect(archiveCreators.findById).not.toHaveBeenCalled();
            expect(archives.findById).not.toHaveBeenCalled();

        });


        /*
         Verifies the archives of an arkivschema: an archive link that points to nothing is
         skipped, an archive without a creator still shows with the creator as null, and an
         archive creator id that is not found gives null too.
         */
        test('_TC486_getDetails_listsArchivesWithTheirCreators', async () =>{
            stored.set(10, makeStructure({ archiveCreatorId: 77 }));
            archiveStructures.find.mockResolvedValue([{ archiveId: 3 }, { archiveId: 4 }, { archiveId: 6 }]);
            archives.findById.mockImplementation(async (id: number) => ({
                3: { id: 3, name: 'Kommunarkivet', archiveCreatorId: 8 },
                6: { id: 6, name: 'Arkiv utan arkivbildare', archiveCreatorId: null },
            } as Record<number, unknown>)[id]);
            archiveCreators.findById.mockImplementation(async (id: number) =>
                (id === 8 ? { id: 8, name: 'Socialnämnden' } : undefined));

            const details = await service.getDetails(10);
            expect(details.allmant.archiveCreator).toBeNull();
            expect(details.allmant.archives).toEqual([
                { archiveId: 3, archiveName: 'Kommunarkivet', creatorId: 8, creatorName: 'Socialnämnden' },
                { archiveId: 6, archiveName: 'Arkiv utan arkivbildare', creatorId: null, creatorName: null },
            ]);
        });


        /*
         Verifies the Beskrivningsfält: each field is shown only on the tab its definition says,
         in the order of the definitions, filled in with what is stored. A field that has
         nothing stored is still shown, with its parts as null.
         */
        test('_TC487_getDetails_showsEachFieldOnItsOwnTab', async () => {
            dbStructureTabData.find.mockResolvedValue(makeTabData({
                fields: [
                    { key: 'beslut', value: 'KS 2024-03-01 §12', isOwn: true, publishedText: 'Fastställd' },
                    { key: 'historik', value: 'Ny plan från 2026', isOwn: null, publishedText: null },
                ],
            }));

            const details = await service.getDetails(10);

            expect(details.allmant.fields).toEqual([
                { key: 'historik', label: 'Historik', dataType: 'longtext', hasOwnPublished: false, value: 'Ny plan från 2026', isOwn: null,
                    publishedText: null },
            ]);
            expect(details.beskrivning.fields).toEqual([
                { key: 'beslut', label: 'Beslut om fastställande', dataType: 'text', hasOwnPublished: true,
                    value: 'KS 2024-03-01 §12', isOwn: true, publishedText: 'Fastställd' },
                { key: 'beslutsdatum', label: 'Beslutsdatum', dataType: 'date', hasOwnPublished: false,
                    value: null, isOwn: null, publishedText: null },
            ]);
        });


        /*
         Verifies that a structure that does not exist gives a NotFoundError, before anything
         else is read.
         */
        test('_TC488_getDetails_throwsWhenStructureIsMissing', async () => {
            await expect(service.getDetails(99)).rejects.toThrow(NotFoundError);
            await expect(service.getDetails(99)).rejects.toThrow('Structure 99 was not found');

            expect(dbStructureTabData.find).not.toHaveBeenCalled();
            expect(nodes.countByStructure).not.toHaveBeenCalled();
        });
    });



    describe('edit - the columns of the structure', () => {

        /*
         Verifies a normal edit: only the columns that are really different are saved, with
         updatedAt and the user who did it. The description and the start date are sent too
         but are the same as before (the stored date is a Date, the sent one text), so they are
         left out. The change log row has the old and new values of only the changed columns,
         and the fresh details are given back.
         */
        test('_TC489_edit_savesOnlyChangedColumns', async () => {
            const result = await service.edit({
                structureId: 10, updatedBy: 7,
                code: 'GV-1', name: 'Ny plan', version: '2', description: 'Beskrivning',
                validFrom: '2026-01-01', validTo: '2027-12-31',
            });

            expect(uow.run).toHaveBeenCalledTimes(1);
            expect(structures.update).toHaveBeenCalledTimes(1);
            expect(structures.update).toHaveBeenCalledWith(10, {
                name: 'Ny plan', version: '2', validTo: '2027-12-31', updatedAt: expect.any(Date), updatedBy: 7,
            });
            /* the code did not change, so there is no need to check it */
            expect(structures.findByCode).not.toHaveBeenCalled();
            expect(dbStructureTabData.save).not.toHaveBeenCalled();

            expect(changeLog.record).toHaveBeenCalledTimes(1);
            const row = changeLog.record.mock.calls[0][0];
            expect(row).toMatchObject({
                entityType: 'structure', entityId: 10, structureId: 10, action: 'update', comment: null, changedBy: 7,
            });
            expect(JSON.parse(row.oldValue)).toEqual({ name: 'Gallringsplan', version: '1', validTo: null });
            expect(JSON.parse(row.newValue)).toEqual({ name: 'Ny plan', version: '2', validTo: '2027-12-31' });

            expect(result).toEqual(await service.getDetails(10));
        });


        /*
         Verifies that nothing is saved or logged when every value sent is the one the
         structure already has, and that the details are given back anyway.
         */
        test('_TC490_edit_doesNothingWhenNothingChanged', async () => {
            dbStructureTabData.find.mockResolvedValue(makeTabData({
                fields: [{ key: 'beslut', value: 'KS §12', isOwn: true, publishedText: null }],
            }));

            const result = await service.edit({
                structureId: 10, updatedBy: 7,
                name: 'Gallringsplan', validFrom: '2026-01-01', validTo: null, license: null,
                previousStructureId: null, isUnderWork: false, isListedInNavigator: true,
                fields: [{ key: 'beslut', value: 'KS §12', isOwn: true }],
            });

            expectNothingSaved();
            expect(result.id).toBe(10);
        });


        /*
         Verifies that the start date may not be after the end date. The check uses the new
         value when one is sent and the stored one when not, so a new start date is checked
         against the stored end date too.
         */
        test('_TC491_edit_rejectsValidFromAfterValidTo', async () => {
            await expect(service.edit({ structureId: 10, updatedBy: 7, validFrom: '2027-01-01', validTo: '2026-06-30' }))
                .rejects.toThrow('validFrom must be before validTo');

            stored.set(10, makeStructure({ validTo: new Date('2026-06-30') }));
            await expect(service.edit({ structureId: 10, updatedBy: 7, validFrom: '2026-07-01' }))
                .rejects.toThrow(ValidationError);

            expectNothingSaved();

            /* the same day for both is fine */
            await service.edit({ structureId: 10, updatedBy: 7, validFrom: '2026-06-30' });
            expect(structures.update).toHaveBeenCalledTimes(1);
        });


        /*
         Verifies a new code: a code that another structure already has gives a ConflictError
         and nothing is saved. When the code that is found belongs to this structure itself it
         is not a conflict.
         */
        test('_TC492_edit_rejectsCodeOfAnotherStructure', async () => {
            structures.findByCode.mockResolvedValue(makeStructure({ id: 11, code: 'GV-2' }));

            await expect(service.edit({ structureId: 10, updatedBy: 7, code: 'GV-2' })).rejects.toThrow(ConflictError);
            await expect(service.edit({ structureId: 10, updatedBy: 7, code: 'GV-2' }))
                .rejects.toThrow("A structure with code 'GV-2' already exists");
            expect(structures.findByCode).toHaveBeenCalledWith('GV-2');
            expectNothingSaved();

            structures.findByCode.mockResolvedValue(makeStructure({ code: 'GV-2' }));
            await service.edit({ structureId: 10, updatedBy: 7, code: 'GV-2' });
            expect(structures.update).toHaveBeenCalledWith(10, expect.objectContaining({ code: 'GV-2' }));
        });


        /*
         Verifies the previous version (Föregående version): it must be another structure of the
         same type that exists, and it may not be a later version of this one. Each wrong choice
         gives its own error and nothing is saved. A good one is saved, and taking the previous
         version away (null) needs no check.
         */
        test('_TC493_edit_checksThePreviousVersion', async () => {
            stored.set(20, makeStructure({ id: 20, code: 'GV-0' }));
            stored.set(30, makeStructure({ id: 30, structureType: 'klassificering' }));
            stored.set(40, makeStructure({ id: 40, previousStructureId: 10 }));

            const editPrevious = (previousStructureId: number | null) =>
                service.edit({ structureId: 10, updatedBy: 7, previousStructureId });

            await expect(editPrevious(10)).rejects.toThrow('A structure cannot be its own previous version');
            await expect(editPrevious(30)).rejects.toThrow('The previous version must be a structure of the same type');
            await expect(editPrevious(99)).rejects.toThrow(NotFoundError);
            await expect(editPrevious(99)).rejects.toThrow('Previous version 99 was not found');
            await expect(editPrevious(40)).rejects.toThrow('That structure is already a later version of this one');
            expectNothingSaved();

            await editPrevious(20);
            expect(structures.update).toHaveBeenLastCalledWith(10, expect.objectContaining({ previousStructureId: 20 }));

            stored.set(10, makeStructure({ previousStructureId: 20 }));
            structures.findById.mockClear();
            await editPrevious(null);
            expect(structures.update).toHaveBeenLastCalledWith(10, expect.objectContaining({ previousStructureId: null }));
            /* the structure is read in the edit and again for the answer, the old previous version only for the answer */
            expect(structures.findById.mock.calls.map((c) => c[0])).toEqual([10, 10, 20]);
        });


        /*
         Verifies that a structure that does not exist gives a NotFoundError and nothing is
         saved.
         */
        test('_TC498_edit_throwsWhenStructureIsMissing', async () => {
            await expect(service.edit({ structureId: 99, updatedBy: 7, name: 'Ny plan' })).rejects.toThrow(NotFoundError);
            await expect(service.edit({ structureId: 99, updatedBy: 7, name: 'Ny plan' }))
                .rejects.toThrow('Structure 99 was not found');

            expectNothingSaved();
        });
    });



    describe('edit - the tab data', () =>{

        /*
         Verifies Under arbete and Listas i navigatorn: only a flag that really changes is
         saved with the tab data. The structure still gets updatedAt and updatedBy, since the
         page was edited, and the change log row has the flag under tabData.
         */
        test('_TC494_edit_savesOnlyChangedFlags', async () => {
            await service.edit({ structureId: 10, updatedBy: 7, isUnderWork: true, isListedInNavigator: true });

            expect(dbStructureTabData.save).toHaveBeenCalledTimes(1);
            expect(dbStructureTabData.save).toHaveBeenCalledWith(10, { isUnderWork: true }, 7);
            expect(structures.update).toHaveBeenCalledWith(10, { updatedAt: expect.any(Date), updatedBy: 7 });

            const row = changeLog.record.mock.calls[0][0];
            expect(JSON.parse(row.oldValue)).toEqual({ tabData: { isUnderWork: false } });
            expect(JSON.parse(row.newValue)).toEqual({ tabData: { isUnderWork: true } });
        });


        /*
         Verifies the Beskrivningsfält: the fields sent are cleaned (spaces removed) and only
         the ones that really change are saved. A field that is sent empty and has nothing
         stored counts as the same. In the change log a field that had nothing stored is null
         as old value, and the columns and the tab data are in the same row.
         */
        test('_TC495_edit_savesOnlyChangedFields', async () => {
            const before = { key: 'beslut', value: 'KS §12', isOwn: true, publishedText: null };
            dbStructureTabData.find.mockResolvedValue(makeTabData({ fields: [before] }));

            await service.edit({
                structureId: 10, updatedBy: 7, name: 'Ny plan',
                fields: [
                    { key: 'beslut', value: '  KS §20 ', isOwn: true },
                    { key: 'beslutsdatum', value: '' },
                    { key: 'historik', value: 'Ny historik' },
                ],
            });

            const beslut = { key: 'beslut',value: 'KS §20', isOwn: true, publishedText: null };
            const historik = { key: 'historik', value: 'Ny historik', isOwn: null, publishedText: null };

            expect(dbStructureTabData.findDefinitions).toHaveBeenCalledWith('arkivschema');
            expect(dbStructureTabData.save).toHaveBeenCalledWith(10, { fields: [beslut, historik] }, 7);
            expect(structures.update).toHaveBeenCalledWith(10, { name: 'Ny plan', updatedAt: expect.any(Date), updatedBy: 7 });
            expect(changeLog.record).toHaveBeenCalledTimes(1);

            const row = changeLog.record.mock.calls[0][0];
            expect(JSON.parse(row.oldValue)).toEqual({ name: 'Gallringsplan', tabData: { fields: { beslut: before, historik: null } } });
            expect(JSON.parse(row.newValue)).toEqual({ name: 'Ny plan', tabData: { fields: { beslut, historik } } });
        });


        /*
         Verifies clearing a field that has a value: the empty field is saved (the repository
         then removes it) and the change log shows null as the new value.
         */
        test('_TC496_edit_clearsAStoredField', async () =>{
            const before = { key: 'historik', value: 'Gammal historik', isOwn: null, publishedText: null };
            dbStructureTabData.find.mockResolvedValue(makeTabData({ fields: [before] }));

            await service.edit({ structureId: 10, updatedBy: null, fields: [{ key: 'historik', value: '   ' }] });

            expect(dbStructureTabData.save).toHaveBeenCalledWith(
                10, { fields: [{ key: 'historik', value: null, isOwn: null, publishedText: null }] }, null,
            );

            const row = changeLog.record.mock.calls[0][0];
            expect(row.changedBy).toBeNull();
            expect(JSON.parse(row.oldValue)).toEqual({ tabData: { fields: { historik: before } } });
            expect(JSON.parse(row.newValue)).toEqual({ tabData: { fields: { historik: null } } });
        });

        /*
         Verifies that a wrong field stops the whole edit before anything is written, also the
         columns that were fine: a field the structure type does not have, a date that is not a
         real date, and Eget on a field that has no Eget column.
         */
        test('_TC497_edit_rejectsWrongFieldsAndSavesNothing', async () => {
            await expect(service.edit({ structureId: 10, updatedBy: 7, name: 'Ny plan', fields: [{ key: 'okant', value: 'x' }] }))
                .rejects.toThrow("Field 'okant' does not exist for this kind of structure");
            await expect(service.edit({ structureId: 10, updatedBy: 7, fields: [{ key: 'beslutsdatum', value: '2026-02-31' }] }))
                .rejects.toThrow("Field 'Beslutsdatum' must be a date as YYYY-MM-DD");
            await expect(service.edit({ structureId: 10, updatedBy: 7, fields: [{ key: 'historik', value: 'x', isOwn: true }] }))
                .rejects.toThrow(ValidationError);

            expectNothingSaved();
        });
    });
});
