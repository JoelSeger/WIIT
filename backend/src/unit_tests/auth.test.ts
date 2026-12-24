/**
 Unit tests for the login and role checks in middleware/auth.ts.
 These functions only look at the request and answer through the response, so the tests
 use small fake req and res objects and a jest.fn() as next. No express server and no db needed.
 Logger is mocked, otherwise importing the file would start pino and write
 to logs/server.log.
 Covers attachUser (session user copied to the request), authenticate (401 when not
 logged in), hasRole (the user's roles, admin may do everything and requireRole (next, 401 or 403).


 Test Naming Convention: _TCnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing TC id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests
    (check the highest TC id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the TCnnn part stays.
 */


import type { NextFunction, Request, Response } from 'express';
import type { SessionUser } from '../types/session';
import logger from '../config/logger';
import { attachUser, authenticate, hasRole, requireRole } from '../middleware/auth';


jest.mock('../config/logger', () =>({
    __esModule: true,
    default: {warn: jest.fn(), error: jest.fn(), info: jest.fn()},

}));


/* setup for the tests */

const makeUser = (overrides: Partial<SessionUser> = {}): SessionUser =>({
    id: 7,
    adObjectId: 'oid-123',
    username: 'anna',
    displayName: 'Anna Andersson',
    email: 'anna@example.com',

    isActive: true,
    lastLoginAt: null,
    createdAt: new Date('2026-01-01'),
    roles: ['editor'],
    ...overrides,
});

const makeReq = (user?: SessionUser): Request=>
    ({user, method: 'POST', originalUrl: '/api/nodes', session: {}}) as unknown as Request;

const makeRes =() =>{
    const res = {status: jest.fn(), json: jest.fn()};
    res.status.mockReturnValue(res);
    return res;

};


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('auth', () =>{
    let next: jest.Mock;
    const savedEnv = {NODE_ENV: process.env.NODE_ENV, AUTH_DISABLED: process.env.AUTH_DISABLED };

    beforeEach(() =>{
        jest.clearAllMocks() ;
        next = jest.fn();
        process.env.NODE_ENV = 'test';
        delete process.env.AUTH_DISABLED;

    });

    afterAll(() =>{
        process.env.NODE_ENV = savedEnv.NODE_ENV;
        if (savedEnv.AUTH_DISABLED === undefined) delete process.env.AUTH_DISABLED;
        else process.env.AUTH_DISABLED = savedEnv.AUTH_DISABLED;

    });



    describe('attachUser', () =>{

        /*
         Verifies that the user stored in the session at login is copied to req.user, and
         that a request without a logged-in user gets req.user undefined. Both go on to next.
         */
        test('_TC389_attachUser_copiesSessionUserToRequest', () =>{
            const user = makeUser();
            const loggedIn = {session: { user }} as unknown as Request;
            const anonymous = {session: {}} as unknown as Request;

            attachUser(loggedIn, makeRes() as unknown as Response, next as NextFunction);
            attachUser(anonymous, makeRes() as unknown as Response, next as NextFunction);

            expect(loggedIn.user).toBe(user);
            expect(anonymous.user).toBeUndefined();
            expect(next).toHaveBeenCalledTimes(2);

        });



    });



    describe('authenticate', () =>{

        /*
         Verifies that a logged-in user is let through: next is called and nothing is answered.
         */
        test('_TC390_authenticate_callsNextWhenLoggedIn', () =>{
            const res = makeRes();
            authenticate(makeReq(makeUser()), res as unknown as Response, next as NextFunction);

            expect(next).toHaveBeenCalledTimes(1);
            expect(res.status).not.toHaveBeenCalled();

        });


        /*
         Verifies that a request without a logged-in user gets 401 with the standard error
         body, next is not called, and a warning with the method and url is logged.
         */
        test('_TC391_authenticate_answers401WhenNotLoggedIn', () =>{
            const res = makeRes();
            authenticate(makeReq(), res as unknown as Response, next as NextFunction);

            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith({success: false,error: 'Unauthorized'});
            expect(next).not.toHaveBeenCalled();
            expect(logger.warn).toHaveBeenCalledWith({method: 'POST', url: '/api/nodes'}, 'Unauthorized');
        });

    });



    describe('hasRole', () =>{

        /*
         Verifies that it is enough to have one of the asked roles, and that a user can have
         several roles.
         */
        test('_TC392_hasRole_trueWhenUserHasOneOfTheRoles', () =>{

            const req = makeReq(makeUser({roles: ['viewer', 'editor']}));
            expect(hasRole(req, 'editor')).toBe(true);
            expect(hasRole(req, 'admin','editor')).toBe(true);
        });


        /*
         Verifies that admin may do everything an editor may: an admin passes a check for
         'editor' (or any other role) without having that role itself.
         */
        test('_TC393_hasRole_adminMayDoEverything', () =>{
            const req = makeReq(makeUser({ roles: ['admin']}));
            expect(hasRole(req, 'editor')).toBe(true);
            expect(hasRole(req, 'viewer')).toBe(true);

        });


        /*
         Verifies the "no" cases: a user without the asked role, a user without any roles
         and a request without a user all give false.
         */
        test('_TC394_hasRole_falseWithoutTheRoleOrWithoutUser', () =>{
            expect(hasRole(makeReq(makeUser({roles: ['viewer'] })), 'editor')).toBe(false);
            expect(hasRole(makeReq(makeUser({roles: [] })), 'editor')).toBe(false);
            expect(hasRole(makeReq(makeUser({roles: undefined as unknown as string[] })), 'editor')).toBe(false);
            expect(hasRole(makeReq(), 'editor')).toBe(false);
        });


        /*
         Verifies the development switch: with AUTH_DISABLED=true every logged-in user passes,
         also without the role(but only when no NODE_ENV). Someone who is not
         logged in never passes. In production the switch is ignored, and any other value than
         'true' does not turn it on.
         */
        test('_TC395_hasRole_authDisabledOnlyOutsideProduction', () =>{
            const withoutRole = makeReq(makeUser({ roles: [] }));
            const notLoggedIn = makeReq();

            process.env.AUTH_DISABLED = 'true';
            expect(hasRole(withoutRole, 'editor')).toBe(true);
            expect(hasRole(notLoggedIn, 'editor')).toBe(false);

            process.env.NODE_ENV = 'production';
            expect(hasRole(withoutRole, 'editor')).toBe(false);

            process.env.NODE_ENV = 'development';
            process.env.AUTH_DISABLED = 'yes';
            expect(hasRole(withoutRole, 'editor')).toBe(false);
        });


    });



    describe('requireRole', () =>{
        /*
         Verifies that a user with the role is let through: next is called and nothing is
         answered or logged.
         */
        test('_TC396_requireRole_callsNextWhenUserHasRole', () =>{

            const res = makeRes();
            requireRole('editor')(makeReq(makeUser()), res as unknown as Response, next as NextFunction);

            expect(next).toHaveBeenCalledTimes(1);
            expect(res.status).not.toHaveBeenCalled();
            expect(logger.warn).not.toHaveBeenCalled();
        });



        /*
         Verifies that a request without a logged-in user gets 401 (so the frontend can send
         the user to the login), not 403, and that it is logged as Unauthorized.
         */

        test('_TC397_requireRole_answers401WhenNotLoggedIn', () =>{

            const res = makeRes();
            requireRole('editor')(makeReq(), res as unknown as Response, next as NextFunction);

            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith({success: false, error: 'Unauthorized'});
            expect(next).not.toHaveBeenCalled();
            expect(logger.warn).toHaveBeenCalledWith({ method: 'POST', url: '/api/nodes' }, 'Unauthorized');
        });


        /*
         Verifies that a logged-in user without the role gets 403, and that the warning tells
         who it was and which roles they had.
         */
        test('_TC398_requireRole_answers403WithoutRole', () =>{
            const res = makeRes();
            const viewer = makeUser({id: 9, roles: ['viewer']});

            requireRole('editor')(makeReq(viewer), res as unknown as Response, next as NextFunction);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({success: false, error: 'Forbidden'});
            expect(next).not.toHaveBeenCalled();

            expect(logger.warn).toHaveBeenCalledWith(
                {method: 'POST', url: '/api/nodes', userId: 9, roles: ['viewer']},
                'Forbidden',
            );
        });



        /*
         Verifies that requireRole with several roles lets in a user with any one of them,
         and that admin passes too.
         */
        test('_TC399_requireRole_acceptsAnyOfSeveralRolesAndAdmin', () =>{
            const guard = requireRole('editor', 'viewer');

            guard(makeReq(makeUser({roles: ['viewer']})), makeRes()as unknown as Response, next as NextFunction);
            guard(makeReq(makeUser({roles: ['admin']})), makeRes() as unknown as Response, next as NextFunction);

            expect(next).toHaveBeenCalledTimes(2);
        });

    });


});
