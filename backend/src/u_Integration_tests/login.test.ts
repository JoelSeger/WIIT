/**
 Integration test for logging in and out.
 Nothing in the chain is faked: a request goes through the real session, routers, controllers,
 services and repositories down to a database. The database is SQLite (in memory), built with
 the test tables (test/sqliteSchema.ts) and filled with the demo data (seeds/01_demo.js), and
 it is new for every test.
 The test login is used here, since the real login needs Microsoft. Both use the same
 AuthService and the same session. The part with Microsoft is tested in
 unit_tests/authController.test.ts.

 Test ids are IT01, IT02 … and are permanent, same rules as for the TC ids of the unit tests.
 */


import express from 'express';
import session from 'express-session';
import request from 'supertest';
import knexLib, { type Knex } from 'knex';
import knexStringcase from 'knex-stringcase';
import { createTables } from '../../test/sqliteSchema';
import { attachUser } from '../middleware/auth';
import { createAuthRouter } from '../routers/authRoutes';
import { createNodeCreationRouter } from '../routers/nodeCreationRoute';
import { createSearchRouter } from '../routers/searchRoutes';

const { seed } = require('../../seeds/01_demo') as {seed: (knex: Knex) => Promise<void>};


jest.mock('../config/logger', () =>({
    __esModule: true,
    default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },

}));


/* setup for the tests */

const makeApp = (db: Knex) =>{
    const app = express();
    app.use(express.json());
    app.use(session({secret: 'test-only', resave: false, saveUninitialized: false}));
    app.use(attachUser);

    app.use('/api/auth', createAuthRouter(db));
    app.use('/api/search', createSearchRouter(db));
    app.use('/api/nodes', createNodeCreationRouter(db));

    return app;
};


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('Login and logout', () =>{
    let db: Knex;
    let app: express.Express;

    beforeEach(async () =>{

        process.env.DEV_LOGIN = 'true';
        db = knexLib({
            client: 'better-sqlite3',
            connection: {filename: ':memory:'},
            useNullAsDefault: true,
            ...knexStringcase(),

        });
        await createTables(db);
        await seed(db);
        app = makeApp(db);
    });

    afterEach(async () =>{
        await db.destroy();
        delete process.env.DEV_LOGIN;
    });


    /*
     Verifies the whole way from visitor to editor and back. The system Ladok is unpublished
     first, so only an editor finds it in the search.
     The cookie from step previous login is also tried after the logout, as if somebody had copied it. It
     must not work any more.
     */
    test('_IT13_login_userIsLoggedInUntilTheLogout', async () =>{
        await db('nodes').where({title: 'Ladok'}).update({isPublished: false});
        const ladokId = (await db('nodes').where({title: 'Ladok'}).first()).id;
        const browser = request.agent(app);

        /* before the login */
        const meBefore = await browser.get('/api/auth/me');
        expect(meBefore.status).toBe(200);
        expect(meBefore.body.data).toBeNull();

        const searchBefore = await browser.get('/api/search').query({q: 'ladok'});
        expect(searchBefore.body.data.total).toBe(0);

        /* logged in */
        const login = await browser.post('/api/auth/dev-login').send({username: 'anna', groups: ['MAU-Registratorer']});
        expect(login.status).toBe(200);
        const cookie = login.headers['set-cookie'][0].split(';')[0];

        const meLoggedIn = await browser.get('/api/auth/me');
        expect(meLoggedIn.body.data).toMatchObject({username: 'anna', roles: ['editor']});

        const searchLoggedIn = await browser.get('/api/search').query({q: 'ladok'});
        expect(searchLoggedIn.body.data.total).toBe(1);

        /* after the logout */
        const logout = await browser.post('/api/auth/logout');
        expect(logout.status).toBe(200);

        const meAfter = await browser.get('/api/auth/me');
        expect(meAfter.status).toBe(200);
        expect(meAfter.body.data).toBeNull();

        const searchAfter = await browser.get('/api/search').query({q: 'ladok'});
        expect(searchAfter.body.data.total).toBe(0);
        const change = await browser.patch(`/api/nodes/${ladokId}/publish`).send({isPublished: true});
        expect(change.status).toBe(401);

        const meWithOldCookie = await request(app).get('/api/auth/me').set('Cookie', cookie);
        expect(meWithOldCookie.body.data).toBeNull();

    });

});
