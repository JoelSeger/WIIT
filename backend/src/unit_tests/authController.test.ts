/**
 Unit tests for AuthController (controllers/authController.ts): the login with an MAU account
 through Microsoft (Single Sign-On).
 The login has two steps. ssoLogin sends the browser to Microsoft's login page, and ssoCallback
 takes care of the user when Microsoft sends the browser back.
 Microsoft is fake here (getMsalClient in config/sso.ts is mocked), so no test contacts
 Microsoft. AuthService is mocked with jest.fn(), and req/res are small fake objects, so no
 express server and no db is needed. The logger is mocked too, otherwise it would write to
 logs/server.log.
 Covers the way to Microsoft, a normal login, a user without a role, and the logins that must be
 refused: wrong or missing state, cancelled, an answer that can not be used and an inactive user.
 The test login and the logout are tested in u_Integration_tests/login.test.ts.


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
import { getMsalClient } from '../config/sso';
import { AuthController } from '../controllers/authController';
import { InactiveUserError, type AuthService } from '../services/authService';


jest.mock('../config/logger', () => ({
    __esModule: true,
    default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

jest.mock('../config/sso', () => ({ getMsalClient: jest.fn() }));


/* setup for the tests */

const FRONTEND = 'http://wiit.test';
const CALLBACK = 'http://wiit.test/api/auth/callback';

/* The user that AuthService gives back after a login. */
const ANNA = {id: 7, username: 'anna@mau.se', roles: ['admin']};

/* What Microsoft tells about the user (the ID token). */
const CLAIMS = {
    oid: 'oid-123',
    preferred_username: 'anna@mau.se',
    name: 'Anna Andersson',
    email: 'anna.andersson@mau.se',
    roles: ['Admin'],
};

/* What ssoLogin saved in the session before the browser went to Microsoft. */
const SAVED = { state: 'my-state', verifier: 'my-verifier' };

/* fake session. regenerate gives an empty session, just like the real one. */
const makeSession = (sso?: typeof SAVED) =>{
    const session: Record<string, unknown> & {regenerate: jest.Mock; save: jest.Mock} = {
        sso, regenerate: jest.fn((done: () => void) =>{
            delete session.user;
            done();
        }),
        save: jest.fn((done: () => void) => done()),
    };

    return session;
};


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('AuthController', () =>{
    let microsoft: {getAuthCodeUrl: jest.Mock; acquireTokenByCode: jest.Mock};
    let authService: {login: jest.Mock};
    let controller: AuthController;
    let res: {redirect: jest.Mock};
    let next: jest.Mock;

    beforeEach(() =>{
        process.env.FRONTEND_URL = FRONTEND;
        process.env.ENTRA_REDIRECT_URI = CALLBACK;

        microsoft ={
            getAuthCodeUrl: jest.fn().mockResolvedValue('https://microsoft.test/login'),
            acquireTokenByCode: jest.fn().mockResolvedValue({ idTokenClaims: CLAIMS }),
        };
        (getMsalClient as jest.Mock).mockReturnValue(microsoft);

        authService = {login: jest.fn().mockResolvedValue(ANNA)};
        controller = new AuthController(authService as unknown as AuthService);
        res = {redirect: jest.fn()};
        next = jest.fn();
    });

    afterEach(() =>{
        delete process.env.FRONTEND_URL;
        delete process.env.ENTRA_REDIRECT_URI;
    });

    /* Microsoft sends the browser back to us with these values in the address. */
    const comeBack = async (session: ReturnType<typeof makeSession>,
                            query: Record<string, string>) =>{
        const req = {session, query} as unknown as Request;
        await controller.ssoCallback(req, res as unknown as Response, next);
    };

    /* The browser is sent to this address, and nobody is logged in. */
    const expectNotLoggedIn = (session: ReturnType<typeof makeSession>, address: string) =>{
        expect(res.redirect).toHaveBeenCalledTimes(1);
        expect(res.redirect).toHaveBeenCalledWith(address);
        expect(session.user).toBeUndefined();
        expect(session.regenerate).not.toHaveBeenCalled();

    };



    describe('ssoLogin', () =>{

        /*
         Verifies the way to Microsoft: the browser is sent to the address that Microsoft's
         library gives. The secret state that is sent along is also saved in the session, so it
         can be compared when the user comes back. The session has to be saved before the
         browser leaves.
         */
        test('_TC519_ssoLogin_sendsTheUserToMicrosoft', async () =>{
            const session = makeSession();
            await controller.ssoLogin({session} as unknown as Request, res as unknown as Response, next);

            const saved = session.sso as typeof SAVED;
            expect(saved.state).toBeTruthy();
            expect(saved.verifier).toBeTruthy();
            expect(microsoft.getAuthCodeUrl).toHaveBeenCalledWith(expect.objectContaining({
                state: saved.state,
                redirectUri: CALLBACK,
                codeChallengeMethod: 'S256',

            }));

            expect(res.redirect).toHaveBeenCalledTimes(1);
            expect(res.redirect).toHaveBeenCalledWith('https://microsoft.test/login');

            const savedAt = session.save.mock.invocationCallOrder[0];
            const redirectedAt = res.redirect.mock.invocationCallOrder[0];
            expect(savedAt).toBeLessThan(redirectedAt);

        });

    });



    describe('ssoCallback', () =>{

        /*
         Verifies a normal login: the user comes back with the right state. What Microsoft tells
         about the user is given to AuthService, and the user it answers with is put in a new
         session. Then the browser is sent to the start page. The saved state is removed, since
         it may only be used once.
         */
        test('_TC520_ssoCallback_logsTheUserIn', async () =>{
            const session = makeSession(SAVED);
            await comeBack(session, { code: 'my-code', state: 'my-state'});

            expect(microsoft.acquireTokenByCode).toHaveBeenCalledWith(expect.objectContaining({
                code: 'my-code', codeVerifier: 'my-verifier', redirectUri: CALLBACK,

            }));
            expect(authService.login).toHaveBeenCalledWith({
                adObjectId: 'oid-123',
                username:'anna@mau.se',
                displayName: 'Anna Andersson',
                email: 'anna.andersson@mau.se',
                groups: ['Admin'],

            });

            expect(session.regenerate).toHaveBeenCalledTimes(1);
            expect(session.user).toEqual(ANNA);
            expect(session.sso).toBeUndefined();
            expect(res.redirect).toHaveBeenCalledTimes(1);
            expect(res.redirect).toHaveBeenCalledWith(FRONTEND);

        });


        /*
         Verifies that nobody is logged in when the way back from Microsoft is not right: the
         state is wrong, the state is missing, the code is missing, the login was never started
         here, or the user cancelled on Microsoft's page. Microsoft is not asked who the user
         is, and the browser goes back to the login page with the message "failed".
         */
        test('_TC521_ssoCallback_refusesWrongStateAndCancelledLogin', async () =>{
            const attempts = [
                {saved: SAVED, query: { code: 'my-code', state: 'wrong-state'}},
                {saved: SAVED, query: { code: 'my-code'}},
                {saved: SAVED, query: { state: 'my-state'}},
                {saved: undefined, query: { code: 'my-code', state: 'my-state'}},
                {saved: SAVED, query: { error: 'access_denied', code: 'my-code', state: 'my-state'}},
            ];

            for (const { saved, query } of attempts){
                res.redirect.mockClear();
                const session = makeSession(saved);
                await comeBack(session, query as Record<string, string>);

                expectNotLoggedIn(session, `${FRONTEND}/login?login=failed`);
                expect(session.sso).toBeUndefined();
            }

            expect(microsoft.acquireTokenByCode).not.toHaveBeenCalled();
            expect(authService.login).not.toHaveBeenCalled();
        });


        /*
         Verifies that nobody is logged in when Microsoft's answer can not be used: the id of
         the user is missing, the username is missing, or Microsoft does not accept the code.
         */
        test('_TC522_ssoCallback_refusesAnAnswerThatCanNotBeUsed', async () =>{
            const query = { code: 'my-code', state: 'my-state' };

            microsoft.acquireTokenByCode.mockResolvedValueOnce({idTokenClaims: { ...CLAIMS, oid: undefined }});
            const withoutId = makeSession(SAVED);
            await comeBack(withoutId, query);
            expectNotLoggedIn(withoutId, `${FRONTEND}/login?login=failed`);

            res.redirect.mockClear();
            microsoft.acquireTokenByCode.mockResolvedValueOnce({idTokenClaims: { ...CLAIMS, preferred_username: undefined}});
            const withoutUsername = makeSession(SAVED);
            await comeBack(withoutUsername, query);
            expectNotLoggedIn(withoutUsername, `${FRONTEND}/login?login=failed`);

            res.redirect.mockClear();
            microsoft.acquireTokenByCode.mockRejectedValueOnce(new Error('invalid_grant'));
            const refused = makeSession(SAVED);
            await comeBack(refused, query);
            expectNotLoggedIn(refused, `${FRONTEND}/login?login=failed`);

            expect(authService.login).not.toHaveBeenCalled();

        });


        /*
         Verifies that an inactive user is not logged in, even if Microsoft accepts them. The
         login page gets the message "inactive" instead of "failed", so it can tell why.
         */
        test('_TC523_ssoCallback_refusesAnInactiveUser', async () =>{
            authService.login.mockRejectedValue(new InactiveUserError());

            const session = makeSession(SAVED);
            await comeBack(session, {code: 'my-code', state: 'my-state'});
            expectNotLoggedIn(session, `${FRONTEND}/login?login=inactive`);

        });


        /*
         Verifies that a user who has no role at Microsoft is given to AuthService with an empty
         list, so the login works but gives no rights. Microsoft may also leave out the name
         and the email: then the name is null and the username is used as the email.
         */
        test('_TC524_ssoCallback_userWithoutRoleGetsNoRole', async () =>{
            microsoft.acquireTokenByCode.mockResolvedValue({
                idTokenClaims: {oid: 'oid-456', preferred_username: 'bo@mau.se'},
            });
            await comeBack(makeSession(SAVED), {code: 'my-code', state: 'my-state'});

            expect(authService.login).toHaveBeenCalledWith({
                adObjectId: 'oid-456',
                username: 'bo@mau.se',
                displayName: null,
                email: 'bo@mau.se',
                groups: [],
            });
            expect(res.redirect).toHaveBeenCalledWith(FRONTEND);
        });



    });

});
