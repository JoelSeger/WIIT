/**
 * Unit tests for ArchiveCreatorController.
 * Both services are jest.fn(); req and res are plain fakes.
 * Test Naming Convention: _TCnnn_<function>_<description>.
 * Existing test IDs are permanent; a new test gets the next free number across all test files.
 */
import type { Request, Response } from 'express';
import { ArchiveCreatorController } from '../controllers/archiveCreatorController';
import type { ArchiveCreatorQueryService } from '../services/archiveCreatorQueryService';
import type { ArchiveCreatorService } from '../services/archiveCreatorService';
import { ConflictError, NotFoundError } from '../helper/errors';

jest.mock('../config/logger', () => ({
    __esModule: true,
    default: {
        warn: jest.fn(),
        error: jest.fn(),
        info: jest.fn(),
    },
}));

const setup = () => {
    const commands = {
        create: jest.fn(),
        edit: jest.fn(),
        setPublished: jest.fn(),
    };

    const queries = {
        list: jest.fn(),
        getDetails: jest.fn(),
    };

    const controller = new ArchiveCreatorController(
        commands as unknown as ArchiveCreatorService,
        queries as unknown as ArchiveCreatorQueryService,
    );

    const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
    };

    return {
        commands,
        queries,
        controller,
        res,
        response: res as unknown as Response,
    };
};

const req = (o: object) =>
    ({ params: {}, body: {}, ...o }) as unknown as Request;

describe('ArchiveCreatorController', () => {
    // list answers with the summaries
    test('_TC580_list_success', async () => {
        const { queries, controller, res, response } = setup();
        queries.list.mockResolvedValue([{ id: 1 }]);

        await controller.list(req({}), response);

        expect(queries.list).toHaveBeenCalledTimes(1);
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            data: [{ id: 1 }],
            message: undefined,
        });
    });

    // An unexpected error is a generic 500 without details
    test('_TC581_list_unexpectedError', async () => {
        const { queries, controller, res, response } = setup();
        queries.list.mockRejectedValue(new Error('secret'));

        await controller.list(req({}), response);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            error: 'An unexpected error occurred',
        });
    });

    // getDetails passes the numeric id; missing is 404 and invalid is 400
    test('_TC582_getDetails_successAndErrors', async () => {
        const { queries, controller, res, response } = setup();
        queries.getDetails
            .mockResolvedValueOnce({ id: 3 })
            .mockRejectedValueOnce(new NotFoundError('gone'));

        await controller.getDetails(req({ params: { id: '3' } }), response);
        expect(queries.getDetails).toHaveBeenCalledWith(3);

        await controller.getDetails(req({ params: { id: '4' } }), response);
        expect(res.status).toHaveBeenCalledWith(404);

        await controller.getDetails(req({ params: { id: 'x' } }), response);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(queries.getDetails).toHaveBeenCalledTimes(2);
    });

    // create answers 201 and takes createdBy from the session user, never from the body
    test('_TC583_create_usesSessionUser', async () => {
        const { commands, controller, res, response } = setup();
        commands.create.mockResolvedValue({ id: 1 });

        await controller.create(
            req({
                body: { name: 'N', createdBy: 999 },
                user: { id: 5 },
            }),
            response,
        );

        expect(commands.create).toHaveBeenCalledWith({
            creator: expect.objectContaining({ name: 'N' }),
            createdBy: 5,
        });
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            data: { id: 1 },
            message: 'Archive creator created successfully.',
        });
    });

    // Without a user createdBy is null; conflicts map to 409 and invalid body maps to 400
    test('_TC584_create_nullUserAndErrors', async () => {
        const { commands, controller, res, response } = setup();
        commands.create
            .mockResolvedValueOnce({})
            .mockRejectedValueOnce(new ConflictError('dup'));

        await controller.create(req({ body: { name: 'N' } }), response);
        expect(commands.create).toHaveBeenCalledWith(
            expect.objectContaining({ createdBy: null }),
        );

        await controller.create(req({ body: { name: 'N' } }), response);
        expect(res.status).toHaveBeenCalledWith(409);

        await controller.create(req({ body: {} }), response);
        expect(res.status).toHaveBeenCalledWith(400);
    });

    // edit passes id, changes and user
    test('_TC585_edit_success', async () => {
        const { commands, controller, res, response } = setup();
        commands.edit.mockResolvedValue({ id: 2 });

        await controller.edit(
            req({
                params: { id: '2' },
                body: { isUnderWork: true },
                user: { id: 5 },
            }),
            response,
        );

        expect(commands.edit).toHaveBeenCalledWith({
            archiveCreatorId: 2,
            changes: { isUnderWork: true },
            updatedBy: 5,
        });
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            data: { id: 2 },
            message: 'Archive creator updated',
        });
    });

    // Without a user updatedBy is null; an empty edit is 400; SQL unique violation is 409
    test('_TC586_edit_errors', async () => {
        const { commands, controller, res, response } = setup();

        await controller.edit(req({ params: { id: '2' } }), response);
        expect(res.status).toHaveBeenCalledWith(400);

        commands.edit.mockRejectedValue({ number: 2627 });
        await controller.edit(
            req({ params: { id: '2' }, body: { name: 'N' } }),
            response,
        );

        expect(commands.edit).toHaveBeenCalledWith(
            expect.objectContaining({ updatedBy: null }),
        );
        expect(res.status).toHaveBeenCalledWith(409);
    });

    // getDetails maps unexpected service errors to a generic 500
    test('_TC587_getDetails_unexpectedError', async () => {
        const { queries, controller, res, response } = setup();
        queries.getDetails.mockRejectedValue(new Error('database details'));

        await controller.getDetails(req({ params: { id: '3' } }), response);

        expect(queries.getDetails).toHaveBeenCalledWith(3);
        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            error: 'An unexpected error occurred',
        });
    });

    // An invalid edit id must be rejected before the command service is called
    test('_TC588_edit_invalidId_doesNotCallService', async () => {
        const { commands, controller, res, response } = setup();

        await controller.edit(
            req({
                params: { id: 'not-a-number' },
                body: { name: 'New name' },
            }),
            response,
        );

        expect(res.status).toHaveBeenCalledWith(400);
        expect(commands.edit).not.toHaveBeenCalled();
    });

    // An invalid create body must be rejected before the command service is called
    test('_TC589_create_invalidBody_doesNotCallService', async () => {
        const { commands, controller, res, response } = setup();

        await controller.create(req({ body: {} }), response);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(commands.create).not.toHaveBeenCalled();
    });

    // A client-supplied createdBy must not be used when there is no session user
    test('_TC590_create_ignoresBodyCreatedByWithoutSessionUser', async () => {
        const { commands, controller, response } = setup();
        commands.create.mockResolvedValue({ id: 7 });

        await controller.create(
            req({
                body: { name: 'N', createdBy: 999 },
            }),
            response,
        );

        expect(commands.create).toHaveBeenCalledWith({
            creator: expect.objectContaining({ name: 'N' }),
            createdBy: null,
        });
    });

    // Unexpected create service errors must be handled as generic 500 responses
    test('_TC591_create_unexpectedError', async () => {
        const { commands, controller, res, response } = setup();
        commands.create.mockRejectedValue(new Error('sensitive internal detail'));

        await controller.create(req({ body: { name: 'N' } }), response);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            error: 'An unexpected error occurred',
        });
    });

    // Unexpected edit service errors must be handled as generic 500 responses
    test('_TC592_edit_unexpectedError', async () => {
        const { commands, controller, res, response } = setup();
        commands.edit.mockRejectedValue(new Error('sensitive internal detail'));

        await controller.edit(
            req({
                params: { id: '2' },
                body: { name: 'New name' },
            }),
            response,
        );

        expect(commands.edit).toHaveBeenCalledWith({
            archiveCreatorId: 2,
            changes: { name: 'New name' },
            updatedBy: null,
        });
        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            error: 'An unexpected error occurred',
        });
    });

    // A missing archive creator is mapped to 404 when editing
    test('_TC593_edit_notFound', async () => {
        const { commands, controller, res, response } = setup();
        commands.edit.mockRejectedValue(new NotFoundError('gone'));

        await controller.edit(
            req({
                params: { id: '2' },
                body: { name: 'New name' },
            }),
            response,
        );

        expect(commands.edit).toHaveBeenCalledTimes(1);
        expect(res.status).toHaveBeenCalledWith(404);
    });

    // setPublished succeeds and uses the logged-in user
    test('_TC622_setPublished_success_usesSessionUser', async () => {
        const { commands, controller, res, response } = setup();
        commands.setPublished.mockResolvedValue({ id: 2, isPublished: true });

        await controller.setPublished(
            req({
                params: { id: '2' },
                body: { isPublished: true },
                user: { id: 5 },
            }),
            response,
        );

        expect(commands.setPublished).toHaveBeenCalledTimes(1);
        expect(commands.setPublished).toHaveBeenCalledWith(2, true, 5);
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            data: { id: 2, isPublished: true },
            message: undefined,
        });
    });

    // Without a session user, updatedBy must be null
    test('_TC623_setPublished_withoutSessionUser', async () => {
        const { commands, controller, response } = setup();
        commands.setPublished.mockResolvedValue({ id: 2, isPublished: false });

        await controller.setPublished(
            req({
                params: { id: '2' },
                body: { isPublished: false },
            }),
            response,
        );

        expect(commands.setPublished).toHaveBeenCalledWith(2, false, null);
    });

    // An invalid id must be rejected before calling the service
    test('_TC624_setPublished_invalidId_doesNotCallService', async () => {
        const { commands, controller, res, response } = setup();

        await controller.setPublished(
            req({
                params: { id: 'invalid' },
                body: { isPublished: true },
            }),
            response,
        );

        expect(res.status).toHaveBeenCalledWith(400);
        expect(commands.setPublished).not.toHaveBeenCalled();
    });

    // An invalid publish body must be rejected before calling the service
    test('_TC625_setPublished_invalidBody_doesNotCallService', async () => {
        const { commands, controller, res, response } = setup();

        await controller.setPublished(
            req({
                params: { id: '2' },
                body: { isPublished: 'yes' },
            }),
            response,
        );

        expect(res.status).toHaveBeenCalledWith(400);
        expect(commands.setPublished).not.toHaveBeenCalled();
    });

    // A missing archive creator must return 404
    test('_TC626_setPublished_notFound', async () => {
        const { commands, controller, res, response } = setup();
        commands.setPublished.mockRejectedValue(new NotFoundError('Archive creator not found'));

        await controller.setPublished(
            req({
                params: { id: '2' },
                body: { isPublished: true },
            }),
            response,
        );

        expect(commands.setPublished).toHaveBeenCalledWith(2, true, null);
        expect(res.status).toHaveBeenCalledWith(404);
    });

    // A publish conflict must return 409
    test('_TC627_setPublished_conflict', async () => {
        const { commands, controller, res, response } = setup();
        commands.setPublished.mockRejectedValue(new ConflictError('conflict'));

        await controller.setPublished(
            req({
                params: { id: '2' },
                body: { isPublished: true },
            }),
            response,
        );

        expect(commands.setPublished).toHaveBeenCalledTimes(1);
        expect(res.status).toHaveBeenCalledWith(409);
    });

    // Unexpected service errors must return a generic 500
    test('_TC628_setPublished_unexpectedError', async () => {
        const { commands, controller, res, response } = setup();
        commands.setPublished.mockRejectedValue(
            new Error('sensitive internal detail'),
        );

        await controller.setPublished(
            req({
                params: { id: '2' },
                body: { isPublished: true },
            }),
            response,
        );

        expect(commands.setPublished).toHaveBeenCalledTimes(1);
        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            error: 'An unexpected error occurred',
        });
    });

});