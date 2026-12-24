/**
 Integration tests for the search (GET /api/search).
 Unlike the unit tests, nothing in the chain is faked: a request goes through the real
 router, controller, service and repository down to a database. The database is SQLite (in
 memory), built with the test tables (test/sqliteSchema.ts) and filled with the demo data
 (seeds/01_demo.js), so it is new and the same for every run.
 the test checks that a public user only finds published nodes while a logged-in editor finds all
 of them, and that a search text that is too short is refused. It also checks that one search
 looks in all structures, and that text in non-public fields is hidden from public users.

 Test ids are IT01, IT02 … (separate but same idea as the TC ids from the unit tests) and are also permanent,
 in short, same rules as for the TC ids.
 */


import express from 'express';
import session from 'express-session';
import request from 'supertest';
import knexLib, { type Knex } from 'knex';
import knexStringcase from 'knex-stringcase';
import { createTables } from '../../test/sqliteSchema';
import { attachUser } from '../middleware/auth';
import { createAuthRouter } from '../routers/authRoutes';
import { createSearchRouter } from '../routers/searchRoutes';

const { seed } = require('../../seeds/01_demo') as { seed: (knex: Knex) => Promise<void> };


jest.mock('../config/logger', () => ({
    __esModule: true,
    default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));


/* setup for the tests */

const makeApp = (db: Knex) => {
    const app = express();
    app.use(express.json());
    app.use(session({ secret: 'test-only', resave: false, saveUninitialized: false }));
    app.use(attachUser);
    app.use('/api/auth', createAuthRouter(db));
    app.use('/api/search', createSearchRouter(db));
    return app;
};


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('GET /api/search', () =>{
    let db: Knex;
    let app: express.Express;

    beforeAll(async () =>{
        process.env.DEV_LOGIN = 'true';
        db = knexLib({
            client: 'better-sqlite3',
            connection: {filename: ':memory:'},
            useNullAsDefault: true,
            ...knexStringcase(),
        });
        await createTables(db);
        await seed(db);
        await db('nodes').where({title: 'Ladok'}).update({is_published: false});

        app = makeApp(db);
    });

    afterAll(async () => {
        await db.destroy();
        delete process.env.DEV_LOGIN;
    });


    /*
     Verifies the rule for what the public may see (F5.4): without logging in, a search
     finds the published system Canvas but not the unpublished Ladok. After logging in as
     an editor (through the AD group MAU-Registratorer), the same search finds Ladok too.
     */
    test('_IT01_search_publicUserOnlyFindsPublishedNodes', async () =>{
        const publicHit = await request(app).get('/api/search').query({ q: 'canvas' });
        expect(publicHit.status).toBe(200);
        expect(publicHit.body.data.results.map((r: { title: string }) => r.title)).toEqual(['Canvas']);

        const publicMiss = await request(app).get('/api/search').query({ q: 'ladok' });
        expect(publicMiss.status).toBe(200);
        expect(publicMiss.body.data.total).toBe(0);

        const editor = request.agent(app);
        const login = await editor.post('/api/auth/dev-login').send({ username: 'anna', groups: ['MAU-Registratorer'] });
        expect(login.status).toBe(200);
        expect(login.body.data.roles).toContain('editor');

        const editorHit = await editor.get('/api/search').query({ q:'ladok'});
        expect(editorHit.status).toBe(200);
        expect(editorHit.body.data.results.map((r: { title: string }) => r.title)).toEqual(['Ladok']);
    });


    /*
     Verifies that a search text shorter than 2 characters is refused with 400 and the
     standard error answer, before anything is searched.
     */
    test('_IT02_search_rejectsTooShortSearchText', async () =>{
        const res = await request(app).get('/api/search').query({q: 'l' });

        expect(res.status).toBe(400);
        expect(res.body).toEqual({success: false, error:'q must be 2–200 characters'});
    });


    /*
     Verifies the parts of the search that only the database queries do (the unit tests fake
     those): one search looks in all structures at once, so "extern finansiering" gives hits
     in both the classification and the storage structure (F4.1). And a text that only
     exists in a non-public field (the Placering of Arkivbox 1, "Arkivlokal, hylla 3") is
     not found by a public user, but is found by an editor (F5.4).
     */
    test('_IT03_search_findsHitsInAllStructuresButHidesNonPublicFields', async () =>{

        const crossTree = await request(app).get('/api/search').query({q: 'extern finansiering'});
        expect(crossTree.status).toBe(200);
        const structures = new Set(crossTree.body.data.results.map((r: { structureName: string }) =>r.structureName));
        expect(structures).toEqual(new Set(['Informationshanteringsplan', 'Förvaringsenheter']));

        const publicMiss = await request(app).get('/api/search').query({q: 'arkivlokal'});
        expect(publicMiss.status).toBe(200);
        expect(publicMiss.body.data.total).toBe(0);

        const editor = request.agent(app);
        await editor.post('/api/auth/dev-login').send({username: 'anna', groups: ['MAU-Registratorer']});

        const editorHit = await editor.get('/api/search').query({q: 'arkivlokal'});
        expect(editorHit.status).toBe(200);
        expect(editorHit.body.data.results.map((r: { title: string }) => r.title)).toEqual(['Arkivbox 1']);

        expect(editorHit.body.data.results[0].matches).toEqual([
            expect.objectContaining({field: 'property', label: 'Placering'}),
        ]);

    });

});
