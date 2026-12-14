/**
 Unit tests for StructureCreationController (controllers/structureCreationController.ts),
 which creates a new structure.
 StructureCreationService is mocked with jest.fn() and req/res are small fake objects, so no
 express server and no db is needed. The logger is mocked too, otherwise importing
 BaseController would start pino and write to logs/server.log.
 The controller only checks that the request has the right form. Rules that need the db (is
 the code taken, does the archive exist) are tested in structureCreatorService.test.ts.
 Covers create: the normal answer, who is saved as the creator, the checks on code, name, the
 tab data, the Beskrivningsfält and the archive, and how errors from the service are answered.


 Test Naming Convention: _TCnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing TC id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests
    (check the highest TC id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the TCnnn part stays.
 */


import type { Request, Response } from 'express';
import { StructureCreationController } from '../controllers/structureCreationController';
import { ConflictError, NotFoundError } from '../services/errorService';
import type { StructureCreationService } from '../services/structureCreatorService';


jest.mock('../config/logger', () => ({
    __esModule: true,
    default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));


// setup for the tests

// fake express response, status() returns itself so res.status(…).json(…) works!
const makeRes = () => {
    const res = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    return res;
};

// Smallest valid structure and body
const makeStructure = (overrides: Record<string, unknown> = {}) => ({
    code: 'KLA-1', name: 'Klassificering', structure_type: 'klassificering', ...overrides,
});
const makeBody = (overrides: Record<string, unknown> = {}) => ({
    archiveId: 20, structure: makeStructure(), ...overrides,
});

const RESULT = { archive: { id: 20 }, structure: { id: 10 } };


// ──────────────────────────────────────
// The Tests
// ──────────────────────────────────────

describe('StructureCreationController', () => {
    let structureService: { create: jest.Mock };
    let controller: StructureCreationController;

    beforeEach(() => {
        structureService = { create: jest.fn() };
        structureService.create.mockResolvedValue(RESULT);
        controller = new StructureCreationController(structureService as unknown as StructureCreationService);
    });

    // Sends a body as the logged-in user (id 7) and gives back the answer
    const send = async (body: unknown, user: unknown = { id: 7 }) => {
        const res = makeRes();
        await controller.create({ body, user } as unknown as Request, res as unknown as Response);
        return res;
    };

    // Checks that the body is refused with a 400 and this message, and never reaches the service
    const expectRejected = async (body: unknown, message: string) => {
        const res = await send(body);
        expect(res.status).toHaveBeenCalledTimes(1);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ success: false, error: message });
        expect(structureService.create).not.toHaveBeenCalled();
    };



    describe('create - normal answer', () => {

        /*
         Verifies the normal case: the body is sent to the service, and the answer is 201
         (created) with what the service gave back.
         */
        test('_TC467_create_answersWithCreatedStructure', async () => {
            const res = await send(makeBody());

            expect(structureService.create).toHaveBeenCalledTimes(1);
            expect(structureService.create).toHaveBeenCalledWith({ ...makeBody(), createdBy: 7 });
            expect(res.status).toHaveBeenCalledWith(201);
            expect(res.json).toHaveBeenCalledWith({
                success: true, data: RESULT, message: 'Structure created successfully.',
            });
        });


        /*
         Verifies that the creator is always the logged-in user. A createdBy in the body is
         ignored, also when nobody is logged in (then it is null).
         */
        test('_TC468_create_takesCreatorFromLoggedInUser', async () => {
            await send(makeBody({ createdBy: 99 }));
            expect(structureService.create).toHaveBeenLastCalledWith(expect.objectContaining({ createdBy: 7 }));

            await send(makeBody({ createdBy: 99 }), null);
            expect(structureService.create).toHaveBeenLastCalledWith(expect.objectContaining({ createdBy: null }));
        });

    });



    describe('create - code and name', () => {

        /*
         Verifies that a request without structure data is refused.
         */
        test('_TC469_create_rejectsMissingStructure', async () => {
            for (const body of [undefined, null, {}, { structure: 'KLA-1' }]) {
                await expectRejected(body, 'Structure data is required.');
            }
        });


        /*
         Verifies the code: it must be text, cannot be empty or only spaces, and 50 characters
         is the longest allowed.
         */
        test('_TC470_create_checksCode', async () => {
            for (const code of [undefined, '', '   ', 12]) {
                await expectRejected(makeBody({ structure: makeStructure({ code }) }), 'Structure code is required.');
            }
            await expectRejected(
                makeBody({ structure: makeStructure({ code: 'a'.repeat(51) }) }), 'Structure code must be at most 50 characters.',
            );

            const res = await send(makeBody({ structure: makeStructure({ code: 'a'.repeat(50) }) }));
            expect(res.status).toHaveBeenCalledWith(201);
        });


        /*
         Verifies the name: same rules as the code, but up to 255 characters.
         */
        test('_TC471_create_checksName', async () => {
            for (const name of [undefined, '', '   ', 12]) {
                await expectRejected(makeBody({ structure: makeStructure({ name }) }), 'Structure name is required.');
            }
            await expectRejected(
                makeBody({ structure: makeStructure({ name: 'a'.repeat(256) }) }), 'Structure name must be at most 255 characters.',
            );

            const res = await send(makeBody({ structure: makeStructure({ name: 'a'.repeat(255) }) }));
            expect(res.status).toHaveBeenCalledWith(201);
        });

    });



    describe('create - tab data', () => {

        /*
         Verifies that everything from the Allmänt and Beskrivning tabs can be sent, and that
         "no previous version" and "no fields" can be sent as null.
         */
        test('_TC472_create_acceptsTabData', async () => {
            const full = makeStructure({
                previousStructureId: 3,
                isUnderWork: true,
                isListedInNavigator: false,
                fields: [{ key: 'beslut', value: 'Ja', isOwn: true, publishedText: 'Text' }, { key: 'datum', value: null }],
            });
            expect((await send(makeBody({ structure: full }))).status).toHaveBeenCalledWith(201);
            expect(structureService.create).toHaveBeenCalledWith(expect.objectContaining({ structure: full }));

            const empty = makeStructure({ previousStructureId: null, fields: null });
            expect((await send(makeBody({ structure: empty }))).status).toHaveBeenCalledWith(201);
        });


        /*
         Verifies that "Föregående version" must be an id, and that "Under arbete" and "Listas i
         navigatorn" must be true or false. The text "true" is not accepted.
         */
        test('_TC473_create_rejectsWrongTabData', async () => {
            for (const previousStructureId of [0, -1, 1.5, '3']) {
                await expectRejected(
                    makeBody({ structure: makeStructure({ previousStructureId }) }),
                    'previousStructureId must be a positive integer or null',
                );
            }
            await expectRejected(
                makeBody({ structure: makeStructure({ isUnderWork: 'true' }) }), 'structure.isUnderWork must be true or false',
            );
            await expectRejected(
                makeBody({ structure: makeStructure({ isListedInNavigator: 1 }) }), 'structure.isListedInNavigator must be true or false',
            );
        });


        /*
         Verifies the rows of the Beskrivningsfält: they must be a list, every row needs a key
         that is only used once (spaces around it do not count), and the values must be of the
         right kind. The message says which row is wrong.
         */
        test('_TC474_create_rejectsWrongFieldRows', async () => {
            const withFields = (fields: unknown) => makeBody({ structure: makeStructure({ fields }) });

            await expectRejected(withFields({ key: 'beslut' }), 'fields must be a list');
            for (const row of [null, {}, { key: '  ' }]) {
                await expectRejected(withFields([{ key: 'beslut' }, row]), 'fields[1].key is required');
            }
            await expectRejected(withFields([{ key: 'beslut' }, { key: ' beslut ' }]), "fields contains 'beslut' twice");
            await expectRejected(withFields([{ key: 'beslut', value: 5 }]), 'fields[0].value must be text or null');
            await expectRejected(withFields([{ key: 'beslut', isOwn: 'ja' }]), 'fields[0].isOwn must be true or false');
            await expectRejected(withFields([{ key: 'beslut', publishedText: 5 }]), 'fields[0].publishedText must be text or null');
        });

    });



    describe('create - archive and arkivbildare', () => {

        /*
         Verifies that the ids of an existing archive and an existing arkivbildare must be
         whole numbers above 0.
         */
        test('_TC475_create_rejectsWrongIds', async () => {
            for (const id of [0, -1, 1.5, '20', null]) {
                await expectRejected(makeBody({ archiveId: id }), 'archiveId must be a positive integer.');
                await expectRejected(makeBody({ archiveCreatorId: id }), 'archiveCreatorId must be a positive integer.');
            }
        });


        /*
         Verifies that a new archive and a new arkivbildare both need a name.
         */
        test('_TC476_create_rejectsNewArchiveOrCreatorWithoutName', async () => {
            for (const name of [undefined, '  ', 5]) {
                await expectRejected(makeBody({ newArchive: { referenceCode: 'SE/1', name } }), 'newArchive.name is required.');
                await expectRejected(makeBody({ newArchiveCreator: { name } }), 'newArchiveCreator.name is required.');
            }
        });

    });



    describe('create - errors from the service', () => {

        /*
         Verifies that errors from the service keep their status and message: a code that is
         taken is a 409 and an archive that does not exist a 404. The answer is never 201 then.
         */
        test('_TC477_create_turnsServiceErrorsIntoAnswers', async () => {
            structureService.create.mockRejectedValueOnce(new ConflictError("A structure with code 'KLA-1' already exists."));
            const taken = await send(makeBody());
            expect(taken.status.mock.calls).toEqual([[409]]);
            expect(taken.json).toHaveBeenCalledWith({ success: false, error: "A structure with code 'KLA-1' already exists." });

            structureService.create.mockRejectedValueOnce(new NotFoundError('Archive not found.'));
            const missing = await send(makeBody());
            expect(missing.status.mock.calls).toEqual([[404]]);
            expect(missing.json).toHaveBeenCalledWith({ success: false, error: 'Archive not found.' });
        });


        /*
         Verifies that an unexpected error is a 500 with a general message, so details about
         the db never reach the client.
         */
        test('_TC478_create_hidesUnexpectedErrors', async () => {
            structureService.create.mockRejectedValue(new Error('Login failed for user sa'));

            const res = await send(makeBody());

            expect(res.status.mock.calls).toEqual([[500]]);
            expect(res.json).toHaveBeenCalledWith({ success: false, error: 'An unexpected error occurred' });
        });

    });


});
