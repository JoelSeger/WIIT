/**
 Unit tests for StructureEditController (controllers/structureEditController.ts): the details
 of a structure (the Allmänt and Beskrivning tabs), editing it and its list of units.
 The two services (StructureEditService and StructureUnitsService) are mocked with jest.fn()
 and req/res are small fake objects, so no express server and no db is needed.
 The logger is mocked too, otherwise importing BaseController would start pino and write to
 logs/server.log.
 Covers parseStructureId, parseEditStructureBody (all the checks on what the client sends) and
 every endpoint: the normal answer, the wrong requests that must never reach the service, who
 is logged in, and how errors from the service are turned into an answer.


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
import {
    StructureEditController,
    parseEditStructureBody,
    parseStructureId,
} from '../controllers/structureEditController';
import { ConflictError, NotFoundError, ValidationError } from '../services/errorService';
import type { StructureEditService } from '../services/structureEditService';
import type { StructureUnitsService } from '../services/structureUnitsService';


jest.mock('../config/logger', () => ({
    __esModule: true,
    default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));


/* setup for the tests */

/* fake express request. */
const makeReq = (overrides: Record<string, unknown> = {}): Request => ({
    params: { id: '10' },
    body: {},
    user: { id: 7 },
    session: { user: { id: 7 } },
    ...overrides,
}) as unknown as Request;

/* fake express response */
const makeRes = () => {
    const res = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    return res;
};


const expectError = (res: ReturnType<typeof makeRes>, status: number, message: string) => {
    expect(res.status).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith({ success: false, error: message });
};


const DETAILS = { id: 10, code: 'GV-1', structureType: 'arkivschema' };
const UNITS = { structureId: 10, total: 2, rows: [] };

const errorOf = (body: unknown): string | undefined => {
    try {
        parseEditStructureBody('10', body, 7);
        return undefined;
    } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        return (err as Error).message;
    }
};


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('StructureEditController', () =>{
    let details: { getDetails: jest.Mock; edit: jest.Mock };
    let units: { list: jest.Mock };
    let controller: StructureEditController;
    let res: ReturnType<typeof makeRes>;

    beforeEach(() =>{
        details = { getDetails: jest.fn(), edit: jest.fn() };
        units = { list: jest.fn() };

        details.getDetails.mockResolvedValue(DETAILS);
        details.edit.mockResolvedValue(DETAILS);
        units.list.mockResolvedValue(UNITS);

        controller = new StructureEditController(
            details as unknown as StructureEditService,
            units as unknown as StructureUnitsService,
        );
        res = makeRes();

    });

    /* /// Sends the request to one of the endpoints and gives back the answer */
    const call = async (endpoint: 'getDetails' | 'edit' | 'getUnits', req: Request) => {
        res = makeRes();
        await controller[endpoint](req, res as unknown as Response);
        return res;
    };


    describe('parseStructureId', () =>{

        /*
         Verifies that the id from the url must be a whole positive number written only with
         digits. Anything else gives a ValidationError.
         */
        test('_TC499_parseStructureId_acceptsOnlyPositiveWholeNumbers', () =>{
            expect(parseStructureId('10')).toBe(10);
            expect(parseStructureId('007')).toBe(7);

            for (const raw of ['0', '-1', '1.5', 'abc', ' 5', '5a', '', undefined, null, 5]){
                expect(() => parseStructureId(raw)).toThrow(ValidationError);
                expect(() => parseStructureId(raw)).toThrow('A valid structure id is required');
            }
        });
    });



    describe('parseEditStructureBody', () =>{

        /*
         Verifies that only the fields that were sent end up in the request, with spaces
         around the text removed and the language code in small letters. A field that is left
         out must stay out, since the service then does not touch it.
         */
        test('_TC500_parseEditStructureBody_keepsOnlySentFields', () =>{
            const request = parseEditStructureBody('10', {
                code: ' GV-2 ', name: '  Ny plan ', version: ' 2 ', validFrom: '2026-01-01', validTo: '2026-01-01',
                languageCode: ' SWE ', previousStructureId: 9, isUnderWork: true, isListedInNavigator: false,
                fields: [{ key: ' beslut ', value: 'KS §12', isOwn: true }],
            }, 7);

            expect(request).toEqual({
                structureId:10,
                updatedBy: 7,
                code: 'GV-2',
                name: 'Ny plan',
                version: '2',
                validFrom: '2026-01-01',
                validTo:'2026-01-01',
                languageCode: 'swe',
                previousStructureId: 9,
                isUnderWork: true,
                isListedInNavigator: false,
                fields: [{ key: 'beslut', value: 'KS §12', isOwn: true, publishedText: undefined }],
            });
            expect('description' in request).toBe(false);
            expect('license' in request).toBe(false);
        });


        /*
         Verifies that the fields this endpoint may not change are refused with a message that
         says where to change them instead: the structure type, Publicerad and Arkivbildare.
         */
        test('_TC501_parseEditStructureBody_refusesLockedFields', () => {
            expect(errorOf({ name: 'Ny plan', structureType: 'forvaring' }))
                .toBe('structureType: The structure type cannot be changed');
            expect(errorOf({ isPublished: true }))
                .toBe('isPublished: Use PUT /api/structures/:id/publish to change Publicerad');
            expect(errorOf({ archives: [] })).toBe('archives: Arkivbildare cannot be changed here');
            /* false and null are still sent, only undefined means left out */
            expect(errorOf({ isPublished: false })).toContain('isPublished');
            expect(errorOf({ archives: null })).toContain('archives');
        });


        /*
         Verifies code and name: they cannot be emptied and have a max length. The length is
         counted without the spaces around the text.
         */
        test('_TC502_parseEditStructureBody_checksCodeAndName', () => {
            for (const empty of ['', '   ', null, 12]) {
                expect(errorOf({ code: empty })).toBe('code cannot be empty');
                expect(errorOf({ name: empty })).toBe('name cannot be empty');
            }
            expect(errorOf({ code: 'x'.repeat(51) })).toBe('code must be at most 50 characters');
            expect(errorOf({ name: 'x'.repeat(256) })).toBe('name must be at most 255 characters');

            expect(errorOf({ code: ` ${'x'.repeat(50)} `, name: 'x'.repeat(255) })).toBeUndefined();
        });


        /*
         Verifies the text fields that may be empty: an empty text or null clears them, a
         value that is not text is refused, and each one has its own max length.
         */
        test('_TC503_parseEditStructureBody_checksOptionalTextFields', () => {
            const request = parseEditStructureBody('10', {
                description: '', version: '   ', agencyCode: null, agencyName: '', license: null, externalId: ' ',
            }, 7);
            expect(request).toMatchObject({
                description: null, version: null, agencyCode: null, agencyName: null, license: null, externalId: null,
            });

            const limits: Record<string, number> = {
                description: 10000, version: 50, agencyCode: 50, agencyName: 255, license: 100, externalId: 255,
            };
            for (const [field, max] of Object.entries(limits)) {
                expect(errorOf({ [field]: 'x'.repeat(max) })).toBeUndefined();
                expect(errorOf({ [field]: 'x'.repeat(max + 1) })).toBe(`${field} must be at most ${max} characters`);
                expect(errorOf({ [field]: 5 })).toBe(`${field} must be a string`);
            }
        });


        /*
         Verifies the dates: an empty text or null clears a date, a date that is not a real
         YYYY-MM-DD date is refused, and the start date may not be after the end date when
         both are sent.
         */
        test('_TC504_parseEditStructureBody_checksDates', () => {
            expect(parseEditStructureBody('10', { validFrom: '', validTo: null }, 7))
                .toMatchObject({ validFrom: null, validTo: null });

            expect(errorOf({ validFrom: '2026-02-31' })).toBe('validFrom must be a date as YYYY-MM-DD');
            expect(errorOf({ validTo: '31/12/2026' })).toBe('validTo must be a date as YYYY-MM-DD');
            expect(errorOf({ validTo: 20261231 })).toBe('validTo must be a date as YYYY-MM-DD');
            expect(errorOf({ validFrom: '2027-01-01', validTo: '2026-12-31' })).toBe('validFrom must be before validTo');
        });


        /*
         Verifies the language code: it cannot be emptied and must be three letters.
         */
        test('_TC505_parseEditStructureBody_checksLanguageCode', () =>{
            for (const wrong of ['','sv', 'swed', 's1e', null, 123]) {
                expect(errorOf({ languageCode: wrong })).toBe("languageCode must be three letters, e.g. 'swe'");
            }

            expect(parseEditStructureBody('10', { languageCode: 'Eng' }, 7).languageCode).toBe('eng');
        });


        /*
         Verifies the previous version and the two flags: the previous version is a positive
         number or null for none, and the flags must be true or false.
         */
        test('_TC506_parseEditStructureBody_checksPreviousVersionAndFlags', () => {
            expect(parseEditStructureBody('10', { previousStructureId: null }, 7).previousStructureId).toBeNull();
            for (const wrong of [0, -3, 1.5, '9']) {
                expect(errorOf({ previousStructureId: wrong })).toBe('previousStructureId must be a positive integer or null');
            }

            for (const wrong of ['true', 1, null]) {

                expect(errorOf({ isUnderWork: wrong })).toBe('isUnderWork must be true or false');
                expect(errorOf({ isListedInNavigator: wrong })).toBe('isListedInNavigator must be true or false');
            }
        });


        /*
         Verifies the Beskrivningsfält rows: they must come as a list, every row needs a key,
         a key may not be sent twice and the parts must be of the right kind. A list that is
         null is just ignored.
         */
        test('_TC507_parseEditStructureBody_checksFieldRows', () => {
            expect(errorOf({ fields: 'beslut' })).toBe('fields must be a list');
            expect(errorOf({ fields: [{ value: 'x' }] })).toBe('fields[0].key is required');
            expect(errorOf({ fields: [{ key: 'beslut' }, { key: ' beslut' }] })).toBe("fields contains 'beslut' twice");
            expect(errorOf({ fields: [{ key: 'beslut', value: 12 }] })).toBe('fields[0].value must be text or null');
            expect(errorOf({ fields: [{ key: 'beslut', isOwn: 'ja' }] })).toBe('fields[0].isOwn must be true or false');
            expect(errorOf({ fields: [{ key: 'beslut', publishedText: true }] }))
                .toBe('fields[0].publishedText must be text or null');

            const request = parseEditStructureBody('10', { name: 'Ny plan', fields: null }, 7);
            expect('fields' in request).toBe(false);
        });


        /*
         Verifies that a body that changes nothing is refused: empty, missing, only keys that
         the endpoint does not know, or an empty list of fields. Who made the change is never
         taken from the body, only from the logged in user.
         */
        test('_TC508_parseEditStructureBody_refusesBodyThatChangesNothing', () => {
            for (const body of [{}, undefined, null, { colour: 'red' }, { fields: [] }, { fields: null }, { updatedBy: 99 }]) {
                expect(errorOf(body)).toBe('Nothing to update');
            }

            expect(parseEditStructureBody('10', { name: 'Ny plan', updatedBy: 99 }, 7).updatedBy).toBe(7);
            expect(parseEditStructureBody('10', { name: 'Ny plan', updatedBy: 99 }, null).updatedBy).toBeNull();
            expect(errorOf({ name: 'Ny plan', structureId: 99 })).toBeUndefined();
            expect(parseEditStructureBody('10', { name: 'Ny plan', structureId: 99 }, 7).structureId).toBe(10);
        });


        /*
         Verifies that a wrong id in the url is refused before the body is looked at.
         */
        test('_TC509_parseEditStructureBody_refusesWrongId', () => {
            expect(() => parseEditStructureBody('abc', { isPublished: true }, 7)).toThrow('A valid structure id is required');
            expect(() => parseEditStructureBody(undefined, { name: 'Ny plan' }, 7)).toThrow(ValidationError);
        });
    });



    describe('getDetails', () => {

        /*
         Verifies the normal answer: the details from the service with success true, for the
         id in the url.
         */
        test('_TC510_getDetails_answersWithTheDetails', async () => {
            const answer = await call('getDetails', makeReq());

            expect(details.getDetails).toHaveBeenCalledWith(10);
            expect(answer.status).not.toHaveBeenCalled();
            expect(answer.json).toHaveBeenCalledWith({ success: true, data: DETAILS, message: undefined });
        });


        /*
         Verifies that a wrong id gives 400 and never reaches the service, and that a
         structure that is not found gives 404.
         */
        test('_TC511_getDetails_handlesWrongIdAndMissingStructure', async () => {
            expectError(await call('getDetails', makeReq({ params: { id: 'abc' } })), 400, 'A valid structure id is required');
            expect(details.getDetails).not.toHaveBeenCalled();

            details.getDetails.mockRejectedValueOnce(new NotFoundError('Structure 10 was not found'));
            expectError(await call('getDetails', makeReq()), 404, 'Structure 10 was not found');
        });
    });



    describe('edit', () => {

        /*
         Verifies the normal edit: the checked request goes to the service with the logged in
         user as updatedBy, and the answer is the updated structure with a message.
         */
        test('_TC512_edit_sendsTheCheckedRequestToTheService', async () => {
            const answer = await call('edit', makeReq({ body: { name: ' Ny plan ', isUnderWork: true } }));

            expect(details.edit).toHaveBeenCalledTimes(1);
            expect(details.edit).toHaveBeenCalledWith({ structureId: 10, updatedBy: 7, name: 'Ny plan', isUnderWork: true });
            expect(answer.status).not.toHaveBeenCalled();
            expect(answer.json).toHaveBeenCalledWith({ success: true, data: DETAILS, message: 'Structure updated' });

            /* without a logged in user updatedBy is null */
            await call('edit', makeReq({ user: undefined, body: { name: 'Ny plan' } }));
            expect(details.edit).toHaveBeenLastCalledWith({ structureId: 10, updatedBy: null, name: 'Ny plan' });
        });


        /*
         Verifies that a wrong request gives 400 with the reason and never reaches the service:
         a wrong id, a locked field and a body that changes nothing.
         */
        test('_TC513_edit_refusesWrongRequests', async () => {
            expectError(await call('edit', makeReq({ params: { id: '0' }, body: { name: 'Ny plan' } })),
                400, 'A valid structure id is required');
            expectError(await call('edit', makeReq({ body: { isPublished: true } })),
                400, 'isPublished: Use PUT /api/structures/:id/publish to change Publicerad');
            expectError(await call('edit', makeReq({ body: {} })), 400, 'Nothing to update');

            expect(details.edit).not.toHaveBeenCalled();
        });


        /*
         Verifies how errors from the service are answered: a ValidationError is 400, a missing
         structure 404, a code that is taken 409, a unique key error from the db also 409 and
         anything unexpected 500 without the details of the error.
         */
        test('_TC514_edit_turnsServiceErrorsIntoAnswers', async () => {
            const req = makeReq({ body: { code: 'GV-2' } });

            details.edit.mockRejectedValueOnce(new ValidationError('validFrom must be before validTo'));
            expectError(await call('edit', req), 400, 'validFrom must be before validTo');

            details.edit.mockRejectedValueOnce(new NotFoundError('Previous version 99 was not found'));
            expectError(await call('edit', req), 404, 'Previous version 99 was not found');

            details.edit.mockRejectedValueOnce(new ConflictError("A structure with code 'GV-2' already exists"));
            expectError(await call('edit', req), 409, "A structure with code 'GV-2' already exists");

            details.edit.mockRejectedValueOnce(Object.assign(new Error('uq_structures_code'), { number: 2627 }));
            expectError(await call('edit', req), 409, 'A node or structure with the same unique key already exists');

            details.edit.mockRejectedValueOnce(new Error('connection lost'));
            expectError(await call('edit', req), 500, 'An unexpected error occurred');
        });
    });



    describe('getUnits', () => {

        /*
         Verifies the list of units: the page from the units service with success true, a
         wrong id gives 400 without asking the service, and an unexpected error gives 500.
         */
        test('_TC515_getUnits_answersWithTheUnits', async () => {
            const answer = await call('getUnits', makeReq());
            expect(units.list).toHaveBeenCalledWith(10);
            expect(answer.json).toHaveBeenCalledWith({ success: true, data: UNITS, message: undefined });

            expectError(await call('getUnits', makeReq({ params: { id: '-4' } })), 400, 'A valid structure id is required');
            expect(units.list).toHaveBeenCalledTimes(1);

            units.list.mockRejectedValueOnce(new Error('timeout'));
            expectError(await call('getUnits', makeReq()), 500, 'An unexpected error occurred');
        });
    });
});
