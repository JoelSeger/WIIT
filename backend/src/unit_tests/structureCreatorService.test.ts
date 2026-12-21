/**
 Unit tests for StructureCreationService (services/structureCreatorService.ts).
 The service gets its repositories from a UnitOfWork. The test gives it a fake one:
 uow.repos holds plain objects full of jest.fn() (structures, archiveCreators and
 dbStructureTabData), and uow.run, which normally opens a transaction, just runs the work
 right away with those same objects. Nothing here touches any db.
 Since migration 017 a structure belongs directly to an EXISTING arkivbildare
 (archiveCreatorId). The service no longer makes archives or arkivbildare (that is
 ArchiveCreatorService), so the old tests for that were rewritten under the same ids.
 Covers create from start to end: the checks on code, name and archiveCreatorId, the
 duplicate code check, the arkivbildare lookup, the default values the new structure gets,
 the tab data (Under arbete, Listas i navigatorn, Beskrivningsfält) and Föregående version.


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
import type { ArchiveCreator } from '../models/archive/archiveCreator';
import type { Structure } from '../models/structure/structure';
import type { StructureFieldDefinition } from '../models/structure/structureTabData';
import type { CreateStructureRequest } from '../types/structureCreation.types';
import { ConflictError, NotFoundError, ValidationError } from '../services/errorService';
import { StructureCreationService } from '../services/structureCreatorService';


// setup for the tests

const makeStructure = (overrides: Partial<Structure> = {}): Structure => ({
    id: 10,
    code: 'KLA-1',
    name: 'Klassificering',
    structureType: 'klassificering',
    description: null,
    validFrom: null,

    validTo: null,
    isPublished: false,
    agencyCode: null,
    agencyName: null,
    languageCode: 'swe',

    license: null,
    version: null,
    previousStructureId: null,
    externalId: null,
    ...overrides,
});

const makeCreator = (overrides: Partial<ArchiveCreator> = {}): ArchiveCreator => ({
    id: 30,
    creatorType: 'corporate',
    name: 'Kommunen',
    isPublished: false,
    ...overrides,
});

const BESLUT = {
    key: 'beslut', label: 'Beslut', dataType: 'text', tab: 'beskrivning', hasOwnPublished: true, sortOrder: 1,
} as StructureFieldDefinition;

// Smallest valid request!
const makeRequest = (overrides: Partial<CreateStructureRequest> = {}): CreateStructureRequest => ({
    createdBy: 7,
    archiveCreatorId: 30,
    structure: {
        code: 'KLA-1',
        name: 'Klassificering',
        structure_type: 'klassificering',

    },
    ...overrides,
});

// Same request, with extra fields inside "structure"
const withStructure = (extra: Partial<CreateStructureRequest['structure']>) =>
    makeRequest({ structure: { code: 'KLA-1', name: 'Klassificering', structure_type: 'klassificering', ...extra } });


// ──────────────────────────────────────
// The Tests
// ──────────────────────────────────────

describe('StructureCreationService', () =>{
    let creators: { findById: jest.Mock; create: jest.Mock };
    let structures: { findByCode: jest.Mock; findById: jest.Mock; create: jest.Mock };
    let tabData: { find: jest.Mock; save: jest.Mock; findDefinitions: jest.Mock };
    let uow: { repos: unknown; run: jest.Mock };
    let service: StructureCreationService;

    beforeEach(() => {
        jest.clearAllMocks();

        creators = { findById: jest.fn(), create: jest.fn() };
        structures = { findByCode: jest.fn(), findById: jest.fn(), create: jest.fn() };
        tabData = { find: jest.fn(), save: jest.fn(), findDefinitions: jest.fn() };

        structures.findByCode.mockResolvedValue(undefined);
        structures.create.mockResolvedValue(makeStructure());
        creators.findById.mockResolvedValue(makeCreator());
        tabData.findDefinitions.mockResolvedValue([BESLUT]);

        tabData.find.mockResolvedValue({isUnderWork: false, isListedInNavigator: true, fields: []});

        const repos = {
            structures,
            archiveCreators: creators,
            dbStructureTabData: tabData,
        };
        uow = {
            repos,
            run: jest.fn(async (work: (r: typeof repos) => Promise<unknown>) => work(repos)),
        };

        service = new StructureCreationService(uow as unknown as UnitOfWork);

    });



    describe('create - before the transaction', () =>{

        /*
         Verifies that a code made of only spaces counts as missing: we get a ValidationError
         and the service stops before it even looks for duplicates or opens a transaction.
         */
        test('_TC045_create_rejectsBlankCode', async () =>{
            const request =makeRequest({ structure: { code: '   ', name: 'Namn', structure_type: 'klassificering' } });

            await expect(service.create(request)).rejects.toThrow(ValidationError);
            await expect(service.create(request)).rejects.toThrow('Structure code is required.');
            expect(structures.findByCode).not.toHaveBeenCalled();
            expect(uow.run).not.toHaveBeenCalled();

        });


        /*
         Verifies that a code that is already taken gives a ConflictError and that no
         transaction is started, so nothing gets written.
         */
        test('_TC046_create_rejectsCodeThatAlreadyExists', async () =>{
            structures.findByCode.mockResolvedValue(makeStructure());

            await expect(service.create(makeRequest())).rejects.toThrow(ConflictError);
            await expect(service.create(makeRequest())).rejects.toThrow("A structure with code 'KLA-1' already exists.");
            expect(uow.run).not.toHaveBeenCalled();
            expect(structures.create).not.toHaveBeenCalled();

        });

    });



    describe('create - existing arkivbildare', () =>{

        /*
         Verifies the simple case: an archiveCreatorId is given, the arkivbildare is looked up
         and the new structure points at it directly (migration 017, no archive in between).
         No arkivbildare is created here. Also checks the defaults the structure gets when
         only code and name are sent (klassificering, unpublished, language 'swe', rest null),
         and that the result has the structure and its tab data.
         (Before migration 017: _TC047_create_linksStructureToExistingArchive)
         */
        test('_TC047_create_makesStructureUnderExistingArchiveCreator', async () =>{
            const result = await service.create(makeRequest());

            expect(creators.findById).toHaveBeenCalledWith(30);
            expect(creators.create).not.toHaveBeenCalled();
            expect(structures.create).toHaveBeenCalledWith(expect.objectContaining({
                code: 'KLA-1',
                structureType: 'klassificering',
                isPublished:false,
                languageCode: 'swe',

                description: null,
                previousStructureId: null,
                archiveCreatorId: 30,
                createdBy:7,
                updatedBy:7,

            }));

            expect(result.structure.id).toBe(10);
            expect(tabData.find).toHaveBeenCalledWith(10);
            expect(result.tabData).toEqual({ isUnderWork: false, isListedInNavigator: true, fields: [] });
        });


        /*
         Verifies that a request without archiveCreatorId is a ValidationError: a structure
         always has to belong to an arkivbildare. The service stops before it looks for
         duplicates or opens a transaction.
         (Before migration 017: _TC048_create_throwsWhenArchiveNotFound)
         */
        test('_TC048_create_rejectsMissingArchiveCreatorId', async () =>{
            const request = makeRequest({ archiveCreatorId: undefined as unknown as number });

            await expect(service.create(request)).rejects.toThrow(ValidationError);
            await expect(service.create(request)).rejects.toThrow('archiveCreatorId is required.');
            expect(structures.findByCode).not.toHaveBeenCalled();
            expect(uow.run).not.toHaveBeenCalled();
        });


        /*
         Verifies that an archiveCreatorId that doesn't exist gives a NotFoundError,
         and the structure is never created.
         */
        test('_TC055_create_throwsWhenCreatorNotFound', async () =>{
            creators.findById.mockResolvedValue(undefined);

            const request = makeRequest({ archiveCreatorId: 999 });

            await expect(service.create(request)).rejects.toThrow(NotFoundError);
            await expect(service.create(request)).rejects.toThrow('Archive creator not found.');
            expect(creators.findById).toHaveBeenCalledWith(999);
            expect(structures.create).not.toHaveBeenCalled();
            expect(tabData.save).not.toHaveBeenCalled();


        });

    });




    describe('create - tab data', () =>{

        /*
         Verifies that Under arbete and Listas i navigatorn are saved for the new structure,
         by the user who created it, and that the result has the tab data read back afterwards.
         (Before migration 017: _TC049_create_makesNewCreatorAndNewArchive)
         */
        test('_TC049_create_savesTabDataOfNewStructure', async () =>{
            tabData.find.mockResolvedValue({ isUnderWork: true, isListedInNavigator: false, fields: [] });

            const result = await service.create(withStructure({ isUnderWork: true, isListedInNavigator: false }));

            expect(tabData.save).toHaveBeenCalledTimes(1);
            expect(tabData.save).toHaveBeenCalledWith(10, { isUnderWork: true, isListedInNavigator: false }, 7);
            expect(result.tabData).toEqual({ isUnderWork: true, isListedInNavigator: false, fields: [] });

        });


        /*
         Verifies that nothing is saved for the tabs when the request has no tab data (also
         not for an empty list of fields), so the new structure keeps the db defaults. The
         field definitions are not even looked up then.
         (Before migration 017: _TC053_create_makesNewArchiveWithExistingCreator)
         */
        test('_TC053_create_savesNoTabDataWhenNoneSent', async () =>{
            await service.create(makeRequest());
            await service.create(withStructure({ fields: [] }));

            expect(tabData.save).not.toHaveBeenCalled();
            expect(tabData.findDefinitions).not.toHaveBeenCalled();
            expect(tabData.find).toHaveBeenCalledTimes(2);

        });


        /*
         Verifies that the Beskrivningsfält rows are checked against the fields a
         klassificering has and saved in their cleaned form (spaces around the text removed).
         (Before migration 017: _TC054_create_rejectsCreatorIdTogetherWithNewCreator)
         */
        test('_TC054_create_savesFieldsCheckedAgainstDefinitions', async () =>{
            await service.create(withStructure({ fields: [{ key: 'beslut', value: '  Ja  ', isOwn: true }] }));

            expect(tabData.findDefinitions).toHaveBeenCalledWith('klassificering');
            expect(tabData.save).toHaveBeenCalledWith(
                10,
                { fields: [{ key: 'beslut', value: 'Ja', isOwn: true, publishedText: null }] },
                7,
            );
        });


        /*
         Verifies that a Beskrivningsfält that a klassificering doesn't have is a
         ValidationError, and that the structure is not created then.
         (Before migration 017: _TC056_create_rejectsNewArchiveWithoutCreator)
         */

        test('_TC056_create_rejectsFieldThatDoesNotExist', async () =>{
            const request = withStructure({ fields: [{ key: 'finnsInte', value: 'x' }] });

            await expect(service.create(request)).rejects.toThrow(ValidationError);
            await expect(service.create(request)).rejects.toThrow(
                "Field 'finnsInte' does not exist for this kind of structure",
            );

            expect(structures.create).not.toHaveBeenCalled();
            expect(tabData.save).not.toHaveBeenCalled();

        });


        /*
         Verifies that Föregående version is looked up and, when it is another klassificering,
         saved as previousStructureId of the new structure.
         (Before migration 017: _TC057_create_keepsOptionalCreatorFields)
         */
        test('_TC057_create_keepsValidPreviousVersion', async() =>{
            structures.findById.mockResolvedValue(makeStructure({ id: 3, code: 'KLA-0' }));

            await service.create(withStructure({ previousStructureId: 3 }));

            expect(structures.findById).toHaveBeenCalledWith(3);
            expect(structures.create).toHaveBeenCalledWith(expect.objectContaining({ previousStructureId: 3 }));

        });

    });



    describe('create - other request checks', () =>{
        /*
         Verifies that a blank name is a ValidationError, same as the code,
         and nothing else happens.
         */

        test('_TC058_create_rejectsBlankName', async () =>{
            const request =makeRequest({structure: { code: 'KLA-1',name: '  ', structure_type: 'klassificering' } });

            await expect(service.create(request)).rejects.toThrow('Structure name is required.');
            expect(structures.findByCode).not.toHaveBeenCalled();
            expect(uow.run).not.toHaveBeenCalled();

        });



        /*
         Verifies that a Föregående version that doesn't exist gives an error, and that one of
         another type (not a klassificering) is refused too. In both cases the structure is
         not created.
         (Before migration 017: _TC059_create_rejectsArchiveIdTogetherWithNewArchive)
         */
        test('_TC059_create_rejectsWrongPreviousVersion', async () =>{
            structures.findById.mockResolvedValueOnce(undefined);
            await expect(service.create(withStructure({ previousStructureId: 99 }))).rejects.toThrow(
                'Previous version 99 was not found',
            );

            structures.findById.mockResolvedValueOnce(makeStructure({ id: 4, structureType: 'arkivschema' }));
            await expect(service.create(withStructure({ previousStructureId: 4 }))).rejects.toThrow(
                'The previous version must be a structure of the same type',
            );

            expect(structures.create).not.toHaveBeenCalled();
        });


        /*
         Verifies that archiveCreatorId null is rejected the same way as a missing one,
         a structure always has to belong to an arkivbildare.
         (Before migration 017: _TC060_create_rejectsRequestWithoutAnyArchive)
         */
        test('_TC060_create_rejectsNullArchiveCreatorId', async() =>{
            const request = makeRequest({ archiveCreatorId: null as unknown as number });

            await expect(service.create(request)).rejects.toThrow('archiveCreatorId is required.');
            expect(uow.run).not.toHaveBeenCalled();
            expect(structures.create).not.toHaveBeenCalled();

        });


        /*
         Verifies that a request where code and name are missing completely (not just blank)
         is handled the same way and doesn't crash on the trim.
         */
        test('_TC061_create_rejectsMissingCode', async () =>{
            const request = makeRequest({
                structure: { structure_type: 'klassificering' } as unknown as CreateStructureRequest['structure'],
            });

            await expect(service.create(request)).rejects.toThrow('Structure code is required.');
        });


        /*
         Verifies that the optional structure fields the client does send are saved as they
         are, and that the language from the request wins over the 'swe' default.
         */
        test('_TC062_create_keepsOptionalStructureFields', async () =>{
            const validFrom = new Date('2026-01-01');
            const validTo = new Date('2030-12-31');
            const request =makeRequest({
                structure: {
                    code: 'KLA-2',
                    name: 'Med allt',
                    structure_type: 'klassificering',
                    description:'En beskrivning',
                    validFrom,
                    validTo,

                    agencyCode: 'SE2120000000',
                    agencyName: 'Myndigheten',
                    languageCode: 'eng',
                    license: 'CC0',
                    version: '2',
                    externalId: 'ext-1',

                },

            });

            await service.create(request);
            expect(structures.create).toHaveBeenCalledWith(expect.objectContaining({
                description: 'En beskrivning',
                validFrom,
                validTo,
                agencyCode: 'SE2120000000',
                agencyName: 'Myndigheten',
                languageCode: 'eng',
                license: 'CC0',
                version: '2',
                externalId: 'ext-1',
            }));
        });


    });


});
