/**
 Unit tests for NodePropertyController (controllers/nodePropertyController.ts): editing a
 node, its form, its property values, its activities and publishing it.
 The three services (NodePropertyService, NodeActivityService and NodeEditService) are mocked
 with jest.fn() and req/res are small fake objects, so no express server and no db is needed.
 The logger is mocked too, otherwise importing BaseController would start pino and write to
 logs/server.log.
 Covers parseEditNodeBody (all the checks on what the client sends) and every endpoint: the
 normal answer, the wrong requests that must never reach the service, who is logged in, and
 how errors from the service are turned into an answer.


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
import { NodePropertyController, parseEditNodeBody } from '../controllers/nodePropertyController';
import { ConflictError, NotFoundError, ValidationError } from '../services/errorService';
import type { NodeActivityService } from '../services/nodeActivityService';
import type { NodeEditService } from '../services/nodeEditService';
import type { NodePropertyService } from '../services/nodePropertyService';


jest.mock('../config/logger', () => ({
    __esModule: true,
    default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));


/* setup for the tests */

/* fake express request. */
const makeReq = (overrides: Record<string, unknown> = {}): Request => ({
    params: { id: '5' },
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

const FORM = { nodeId: 5, nodeTypeCode: 'process' };


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('NodePropertyController', () => {
    let properties: { getForm: jest.Mock; saveValues: jest.Mock };
    let activities: { list: jest.Mock; replace: jest.Mock };
    let editing: { editNode: jest.Mock; publishUnpublishNode: jest.Mock };
    let controller: NodePropertyController;
    let res: ReturnType<typeof makeRes>;

    beforeEach(() => {
        properties = { getForm: jest.fn(), saveValues: jest.fn() };
        activities = { list: jest.fn(), replace: jest.fn() };
        editing = { editNode: jest.fn(), publishUnpublishNode: jest.fn() };

        properties.getForm.mockResolvedValue(FORM);
        properties.saveValues.mockResolvedValue(FORM);
        editing.editNode.mockResolvedValue(FORM);

        controller = new NodePropertyController(
            properties as unknown as NodePropertyService,
            activities as unknown as NodeActivityService,
            editing as unknown as NodeEditService,
        );
        res = makeRes();
    });

    /* /// Sends the request to one of the endpoints and gives back the answer */
    const call = async (endpoint: keyof NodePropertyController, req: Request) => {
        res = makeRes();
        await (controller[endpoint] as (q: Request, s: Response) => Promise<void>)(req, res as unknown as Response);
        return res;
    };



    describe('parseEditNodeBody', () => {

        /*
         Verifies that only the fields that were sent end up in the request, with spaces
         around the text removed. A field that is left out must stay out, since the service
         then does not touch it.
         */
        test('_TC444_parseEditNodeBody_keepsOnlySentFields', () => {
            const request = parseEditNodeBody(5, {
                title: '  Nytt namn ', referenceCode: ' 1.2 ', validFrom: '2026-01-01', validTo: '2026-01-01',
            }, 7);

            expect(request).toEqual({
                nodeId: 5,
                updatedBy: 7,
                title: 'Nytt namn',
                referenceCode: '1.2',
                validFrom: '2026-01-01',
                validTo: '2026-01-01',
                expectedRowVersion: null,
            });
            expect('description' in request).toBe(false);
            expect('previousReferenceCode' in request).toBe(false);
        });


        /*
         Verifies that an empty text or null clears a field that may be empty.
         */
        test('_TC445_parseEditNodeBody_turnsEmptyTextIntoNull', () => {
            const request = parseEditNodeBody(5, {
                referenceCode: '', previousReferenceCode: '   ', description: null, validFrom: '', validTo: null,
            }, 7);

            expect(request).toMatchObject({
                referenceCode: null, previousReferenceCode: null, description: null, validFrom: null, validTo: null,
            });
        });


        /*
         Verifies that the node id must be a whole number above 0.
         */
        test('_TC446_parseEditNodeBody_rejectsInvalidNodeId', () => {
            for (const id of [0, -1, 1.5, Number.NaN, '5', undefined]) {
                expect(() => parseEditNodeBody(id, { title: 'X' }, 7)).toThrow(ValidationError);
                expect(() => parseEditNodeBody(id, { title: 'X' }, 7)).toThrow('A valid node id is required');
            }
        });


        /*
         Verifies the title: it cannot be cleared or be something else than text, and 500
         characters is the longest allowed.
         */
        test('_TC447_parseEditNodeBody_checksTitle', () => {
            for (const title of ['', '   ', null, 42]) {
                expect(() => parseEditNodeBody(5, { title }, 7)).toThrow('title cannot be empty');
            }
            expect(() => parseEditNodeBody(5, { title: 'a'.repeat(501) }, 7)).toThrow('title must be at most 500 characters');
            expect(parseEditNodeBody(5, { title: 'a'.repeat(500) }, 7).title).toHaveLength(500);
        });


        /*
         Verifies the other text fields: they must be text, and each one has its own max
         length.
         */
        test('_TC448_parseEditNodeBody_checksOtherTextFields', () => {
            expect(() => parseEditNodeBody(5, { referenceCode: 12 }, 7)).toThrow('referenceCode must be a string');
            expect(() => parseEditNodeBody(5, { referenceCode: 'a'.repeat(101) }, 7)).toThrow(
                'referenceCode must be at most 100 characters',
            );
            expect(() => parseEditNodeBody(5, { previousReferenceCode: 'a'.repeat(101) }, 7)).toThrow(
                'previousReferenceCode must be at most 100 characters',
            );
            expect(() => parseEditNodeBody(5, { description: 'a'.repeat(10001) }, 7)).toThrow(
                'description must be at most 10000 characters',
            );
        });


        /*
         Verifies the dates: only real dates written as YYYY-MM-DD are accepted (30 February
         does not exist), and validFrom cannot be after validTo.
         */
        test('_TC449_parseEditNodeBody_checksDates', () => {
            for (const date of ['2026-02-30', '2026-1-1', '01/02/2026', 20260101]) {
                expect(() => parseEditNodeBody(5, { validFrom: date }, 7)).toThrow('validFrom must be a date as YYYY-MM-DD');
                expect(() => parseEditNodeBody(5, { validTo: date }, 7)).toThrow('validTo must be a date as YYYY-MM-DD');
            }
            expect(() => parseEditNodeBody(5, { validFrom: '2026-02-01', validTo: '2026-01-31' }, 7)).toThrow(
                'validFrom must be before validTo',
            );
        });


        /*
         Verifies the property values: they must be a list and every one needs a key. The
         message says which one in the list is wrong. Correct ones are passed on as they are.
         */
        test('_TC450_parseEditNodeBody_checksProperties', () => {
            const properties = [{ key: 'sekretess', value: 'Ja' }, { key: 'lagrum', value: null, rowIndex: 1 }];
            expect(parseEditNodeBody(5, { properties }, 7).properties).toEqual(properties);

            expect(() => parseEditNodeBody(5, { properties: 'sekretess' }, 7)).toThrow('properties must be a list');
            for (const wrong of [null, {}, { key: ' ' }, { key: 3 }]) {
                expect(() => parseEditNodeBody(5, { properties: [{ key: 'sekretess' }, wrong] }, 7)).toThrow(
                    'properties[1].key is required',
                );
            }
        });


        /*
         Verifies the row version, which is used to see if someone else changed the node. It is
         sent as base64 and must be exactly 8 bytes. Without it we get null (no check).
         */
        test('_TC451_parseEditNodeBody_readsRowVersion', () => {
            const version = Buffer.from([0, 0, 0, 0, 0, 0, 7, 209]);

            const request = parseEditNodeBody(5, { title: 'X', rowVersion: version.toString('base64') }, 7);
            expect(request.expectedRowVersion).toEqual(version);

            for (const empty of [undefined, null, '']) {
                expect(parseEditNodeBody(5, { title: 'X', rowVersion: empty }, 7).expectedRowVersion).toBeNull();
            }
            expect(() => parseEditNodeBody(5, { title: 'X', rowVersion: 2001 }, 7)).toThrow('rowVersion must be a string');
            expect(() => parseEditNodeBody(5, { title: 'X', rowVersion: 'AQID' }, 7)).toThrow('rowVersion is not valid');
        });


        /*
         Verifies that a request that changes nothing is refused: no body, an empty one, only a
         row version or an empty list of properties.
         */
        test('_TC452_parseEditNodeBody_rejectsRequestWithoutChanges', () => {
            for (const body of [undefined, null, {}, { rowVersion: 'AAAAAAAAB9E=' }, { properties: [] }, { properties: null }]) {
                expect(() => parseEditNodeBody(5, body, 7)).toThrow('Nothing to update');
            }
        });


        /*
         Verifies that the client cannot decide who made the change or edit things that are not
         part of this endpoint: updatedBy, nodeId, parentId and isPublished in the body are
         ignored.
         */
        test('_TC453_parseEditNodeBody_ignoresFieldsThatCannotBeEdited', () => {
            const request = parseEditNodeBody(5, {
                title: 'X', updatedBy: 99, nodeId: 88, parentId: 1, isPublished: true,
            }, 7);

            expect(request).toEqual({ nodeId: 5, updatedBy: 7, title: 'X', expectedRowVersion: null });
        });

    });



    describe('editNode', () => {

        /*
         Verifies the normal case: the service gets the checked request with the logged-in
         user, and the answer is the updated form. Without a user, updatedBy is null.
         */
        test('_TC454_editNode_answersWithUpdatedForm', async () => {
            await call('editNode', makeReq({ body: { title: ' Nytt namn ' } }));

            expect(editing.editNode).toHaveBeenCalledWith({
                nodeId: 5, updatedBy: 7, title: 'Nytt namn', expectedRowVersion: null,
            });
            expect(res.status).not.toHaveBeenCalled();
            expect(res.json).toHaveBeenCalledWith({ success: true, data: FORM, message: 'Node updated' });

            await call('editNode', makeReq({ body: { title: 'X' }, user: undefined }));
            expect(editing.editNode).toHaveBeenLastCalledWith(expect.objectContaining({ updatedBy: null }));
        });


        /*
         Verifies that a wrong id or body gives a 400 and never reaches the service.
         */
        test('_TC455_editNode_rejectsWrongRequest', async () => {
            expectError(await call('editNode', makeReq({ params: { id: 'abc' }, body: { title: 'X' } })), 400, 'A valid node id is required');
            expectError(await call('editNode', makeReq({ body: { title: '' } })), 400, 'title cannot be empty');
            expect(editing.editNode).not.toHaveBeenCalled();
        });


        /*
         Verifies how errors from the service are answered: our own errors keep their status
         and message, and a unique key error from the db becomes a 409. Anything unexpected is a
         500 with a general message, so details about the db never reach the client.
         */
        test('_TC456_editNode_turnsServiceErrorsIntoAnswers', async () => {
            const req = makeReq({ body: { title: 'X' } });

            editing.editNode.mockRejectedValueOnce(new NotFoundError('Node 5 was not found'));
            expectError(await call('editNode', req), 404, 'Node 5 was not found');

            editing.editNode.mockRejectedValueOnce(new ConflictError('The node was changed by someone else'));
            expectError(await call('editNode', req), 409, 'The node was changed by someone else');

            editing.editNode.mockRejectedValueOnce(Object.assign(new Error('uq_nodes'), { number: 2627 }));
            expectError(await call('editNode', req), 409, 'A node or structure with the same unique key already exists');

            editing.editNode.mockRejectedValueOnce(new Error('Login failed for user sa'));
            expectError(await call('editNode', req), 500, 'An unexpected error occurred');
        });

    });



    describe('getForm and saveProperties', () => {

        /*
         Verifies that getForm answers with the form of the node in the address, and that an id
         that is not a whole number above 0 gives a 400 without asking the service.
         */
        test('_TC457_getForm_answersWithForm', async () => {
            await call('getForm', makeReq());
            expect(properties.getForm).toHaveBeenCalledWith(5);
            expect(res.json).toHaveBeenCalledWith({ success: true, data: FORM, message: undefined });

            properties.getForm.mockClear();
            for (const id of ['abc', '0', '-5', '1.5']) {
                expectError(await call('getForm', makeReq({ params: { id } })), 400, 'A valid node id is required');
            }
            expect(properties.getForm).not.toHaveBeenCalled();
        });


        /*
         Verifies that saveProperties sends the values and the logged-in user to the service.
         Without a user it sends null.
         */
        test('_TC458_saveProperties_savesValues', async () => {
            const values = [{ key: 'sekretess', value: 'Ja' }];

            await call('saveProperties', makeReq({ body: { values } }));
            expect(properties.saveValues).toHaveBeenCalledWith(5, values, 7);
            expect(res.json).toHaveBeenCalledWith({ success: true, data: FORM, message: 'Values saved' });

            await call('saveProperties', makeReq({ body: { values }, user: undefined }));
            expect(properties.saveValues).toHaveBeenLastCalledWith(5, values, null);
        });


        /*
         Verifies that the values must be a list where every one has a key. Nothing is saved
         otherwise.
         */
        test('_TC459_saveProperties_rejectsWrongBody', async () => {
            for (const body of [undefined, {}, { values: 'x' }]) {
                expectError(await call('saveProperties', makeReq({ body })), 400, 'Body must be { values: [...] }');
            }
            for (const wrong of [null, {}, { key: 3 }]) {
                expectError(
                    await call('saveProperties', makeReq({ body: { values: [{ key: 'a' }, wrong] } })), 400, 'values[1].key is required',
                );
            }
            expect(properties.saveValues).not.toHaveBeenCalled();
        });

    });



    describe('getActivities and saveActivities', () => {

        /*
         Verifies that getActivities answers with the activities of the node, and that a node
         that does not exist gives a 404.
         */
        test('_TC460_getActivities_answersWithList', async () => {
            const list = [{ id: 50, name: 'Diarieföra' }];
            activities.list.mockResolvedValueOnce(list);

            await call('getActivities', makeReq());
            expect(activities.list).toHaveBeenCalledWith(5);
            expect(res.json).toHaveBeenCalledWith({ success: true, data: list, message: undefined });

            activities.list.mockRejectedValueOnce(new NotFoundError('Node 5 was not found'));
            expectError(await call('getActivities', makeReq()), 404, 'Node 5 was not found');
        });


        /*
         Verifies that the new list is sent to the service with the user first and then the
         node. The order matters: both are numbers, so a mix-up would not be noticed by
         TypeScript.
         */
        test('_TC461_saveActivities_savesList', async () => {
            const list = [{ name: 'Diarieföra', handlingstypNodeIds: [8] }, { name: 'Arkivera' }];
            activities.replace.mockResolvedValue(list);

            await call('saveActivities', makeReq({ body: { activities: list } }));

            expect(activities.replace).toHaveBeenCalledWith(7, 5, list);
            expect(res.json).toHaveBeenCalledWith({ success: true, data: list, message: 'Activities saved' });
        });


        /*
         Verifies that the controller does not check the login itself anymore, the route does
         that with requireRole('editor'). Without a user it sends null as the user to the
         service.
         */
        test('_TC462_saveActivities_sendsNullWithoutUser', async () => {
            activities.replace.mockResolvedValue([]);

            await call('saveActivities', makeReq({ user: undefined, session: {}, body: { activities: [] } }));

            expect(activities.replace).toHaveBeenCalledWith(null, 5, []);
            expect(res.status).not.toHaveBeenCalled();
            expect(res.json).toHaveBeenCalledWith({ success: true, data: [], message: 'Activities saved' });
        });


        /*
         Verifies that the activities must be a list, that every one has a name, and that a
         checklist is a list too. The message says which activity is wrong.
         */
        test('_TC463_saveActivities_rejectsWrongBody', async () => {
            const send = (body: unknown) => call('saveActivities', makeReq({ body }));

            expectError(await send(undefined), 400, 'Body must be { activities: [...] }');
            expectError(await send({ activities: {} }), 400, 'Body must be { activities: [...] }');
            expectError(await send({ activities: [{ name: 'A' }, null] }), 400, 'activities[1].name is required');
            expectError(await send({ activities: [{ name: 3 }] }), 400, 'activities[0].name is required');
            expectError(
                await send({ activities: [{ name: 'A', handlingstypNodeIds: 8 }] }), 400, 'activities[0].handlingstypNodeIds must be a list',
            );
            expect(activities.replace).not.toHaveBeenCalled();
        });

    });



    describe('publishUnpublishNode', () => {

        /*
         Verifies that the node, the state asked for in the body and the logged-in user are sent
         to the service, and that the answer is the node with its new status. Without a user it
         sends null, the route checks the login.
         */
        test('_TC464_publishUnpublishNode_answersWithNode', async () => {
            const node = { id: 5, isPublished: true };
            editing.publishUnpublishNode.mockResolvedValue(node);

            await call('publishUnpublishNode', makeReq({ body: { isPublished: true } }));

            expect(editing.publishUnpublishNode).toHaveBeenCalledWith(5, true, 7);
            expect(res.json).toHaveBeenCalledWith({ success: true, data: node, message: undefined });

            await call('publishUnpublishNode', makeReq({ body: { isPublished: false }, user: undefined }));
            expect(editing.publishUnpublishNode).toHaveBeenLastCalledWith(5, false, null);
        });


        /*
         Verifies that the body must say which state is wanted, as true or false. Nothing else
         is accepted, not even the text "true", and nothing reaches the service.
         */
        test('_TC465_publishUnpublishNode_requiresIsPublishedInBody', async () => {
            for (const body of [undefined, {}, { isPublished: 'true' }, { isPublished: 1 }, { isPublished: null }]) {
                expectError(await call('publishUnpublishNode', makeReq({ body })), 400, 'isPublished must be true or false');
            }
            expect(editing.publishUnpublishNode).not.toHaveBeenCalled();
        });


        /*
         Verifies that a wrong id gives a 400 and a node that does not exist a 404.
         */
        test('_TC466_publishUnpublishNode_rejectsWrongOrMissingNode', async () => {
            const body = { isPublished: true };
            expectError(await call('publishUnpublishNode', makeReq({ params: { id: 'abc' }, body })), 400, 'A valid node id is required');
            expect(editing.publishUnpublishNode).not.toHaveBeenCalled();

            editing.publishUnpublishNode.mockRejectedValue(new NotFoundError('Node 5 was not found'));
            expectError(await call('publishUnpublishNode', makeReq({ body })), 404, 'Node 5 was not found');
        });

    });


});
