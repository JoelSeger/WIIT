/**
 Integration tests for access: who may see what, and who may change something.
 Nothing in the chain is faked: a request goes through the real login, routers, controllers,
 services and repositories down to a database. The db is SQLite (in memory), built with
 the test tables (sqliteSchema.ts) and filled with demo data, and it is new for every test.
 There are three kinds of users in the tests:
   - a visitor, who is not logged in
   - One who is logged in but has no role
   - One who is logged in as an editor
 The tests check that only an editor sees a structure that is not published, that bo sees
 exactly the same as a visitor, and that none of them can change anything in the db.

 Test ids IT01, IT02, etc. are permanent, same rules as for the TC ids of the unit tests.
 */


import express from 'express';
import session from 'express-session';
import request from 'supertest';
import knexLib, { type Knex } from 'knex';
import knexStringcase from 'knex-stringcase';
import { createTables } from '../../test/sqliteSchema';
import { attachUser, requireRole } from '../middleware/auth';
import { createAuthRouter } from '../routers/authRoutes';
import { createTreeRouter } from '../routers/treeRoutes';
import { createSearchRouter } from '../routers/searchRoutes';
import { createStructureRouter } from '../routers/structureRoutes';
import { createNodeCreationRouter } from '../routers/nodeCreationRoute';
import { createArchiveCreatorRoutes } from '../routers/archiveCreatorRoutes';
import { createTabRoute } from '../routers/tabRoutes';
import { createPropertyRoutes } from '../routers/propertyRoutes';
import { createEadImportRouter } from '../ead/importRoute';

const {seed} = require('../../seeds/01_demo') as {seed: (knex: Knex) => Promise<void>};

jest.mock('../config/logger', () =>({
    __esModule: true, default: {warn: jest.fn(), error: jest.fn(), info: jest.fn()},
}));


/* setup for the tests */

const makeApp = (db: Knex) =>{
    const app = express();
    app.use(express.json());
    app.use(session({secret: 'test-only', resave: false, saveUninitialized: false}));
    app.use(attachUser);

    app.use('/api/auth', createAuthRouter(db));
    app.use('/api/tree', createTreeRouter(db));
    app.use('/api/search', createSearchRouter(db));
    app.use('/api', createEadImportRouter({ knex: db, requireRole }));
    app.use('/api/structures', createStructureRouter(db));
    app.use('/api/archive-creators', createArchiveCreatorRoutes(db));
    app.use('/api/nodes', createNodeCreationRouter(db));
    app.use('/api/tab', createTabRoute(db));
    app.use('/api/property', createPropertyRoutes(db));

    return app;

};


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('Access to the API', () =>{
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

    /* Logs in and returns an agent, which stays logged in for all its requests. */
    const loginAs = async(username: string, groups: string[], role: string[]) => {
        const agent = request.agent(app);
        const login = await agent.post('/api/auth/dev-login').send({username, groups});
        expect(login.status).toBe(200);
        expect(login.body.data.roles).toEqual(role);

        return agent;
    };

    const loginAsEditor =() =>loginAs('anna', ['MAU-Registratorer'], ['editor']);
    const loginWithoutRole =() => loginAs('bo', [], []);

    /* Reads every row of every table, so that two moments can be compared. */
    const readWholeDatabase = async () =>{

        const tables = await db('sqlite_master').where({type: 'table'}).select('name');
        const content: Record<string, unknown[]> ={};
        for (const table of tables){
            content[table.name] = await db(table.name).select();
        }
        return content;
    };


    /*
     Verifies that a structure that is not published is only shown to an editor. This is
     checked for all three types: klassificering, arkivschema and forvaring. Each structure
     gets one node that IS published, so it is the structure itself that has to hide it.
     A visitor and bo (no role) do not find the structure in the list, get 404 for its tree
     and do not find its node in the search. The editor anna finds it in all three places.
     */
    test('_IT10_access_unpublishedStructureIsOnlyShownToEditors', async () =>{
        const nodeTypeId = (await db('node_types').first()).id;
        const visitor = request.agent(app);
        const bo = await loginWithoutRole();
        const anna = await loginAsEditor();

        for(const structureType of ['klassificering', 'arkivschema','forvaring']){
            const code = `hemlig-${structureType}`;
            const title = `Gömd nod ${structureType}`;
            await db('structures').insert({code, name: 'Hemlig struktur', structureType, isPublished: false});
            const structureId = (await db('structures').where({ code }).first()).id;
            await db('nodes').insert({structureId, nodeTypeId, title, isPublished: true});

            for(const user of [visitor, bo]){
                const list = await user.get('/api/structures/summaries');
                expect(list.status).toBe(200);
                expect(list.body.data.map((s: {code: string}) => s.code).sort()).toEqual(['forvaring', 'ihp']);

                const tree =await user.get(`/api/tree/structures/${structureId}`);
                expect(tree.status).toBe(404);

                const search = await user.get('/api/search').query({q: title});
                expect(search.status).toBe(200);
                expect(search.body.data.total).toBe(0);
            }

            const list = await anna.get('/api/structures/summaries');
            expect(list.body.data.map((s: { code: string }) => s.code)).toContain(code);

            const tree = await anna.get(`/api/tree/structures/${structureId}`);
            expect(tree.status).toBe(200);
            expect(tree.body.map((n: {title: string}) => n.title)).toEqual([title]);

            const search = await anna.get('/api/search').query({q: title});
            expect(search.body.data.total).toBe(1);
        }


    });


    /*
     Verifies that logging in is not enough to see more: bo, who has no role, gets exactly
     the same answers as a visitor. Ladok is unpublished first, so that there is something
     to hide. The editor anna gets another tree and another search result, which shows
     that the hidden node really is there.
     */
    test('_IT11_access_userWithoutRoleSeesTheSameAsAVisitor', async () =>{
        await db('nodes').where({title: 'Ladok'}).update({isPublished: false});
        const structureId = (await db('structures').where({ code: 'forvaring' }).first()).id;

        const visitor = request.agent(app);
        const bo = await loginWithoutRole();
        const anna = await loginAsEditor();

        const treeUrl = `/api/tree/structures/${structureId}`;
        const visitorTree = await visitor.get(treeUrl);
        const boTree = await bo.get(treeUrl);
        const annaTree = await anna.get(treeUrl);

        expect(visitorTree.status).toBe(200);
        expect(JSON.stringify(visitorTree.body)).toContain('Canvas');
        expect(JSON.stringify(visitorTree.body)).not.toContain('Ladok');
        expect(boTree.status).toBe(200);
        expect(boTree.body).toEqual(visitorTree.body);
        expect(JSON.stringify(annaTree.body)).toContain('Ladok');

        /* one search with a hit for everyone, and one with a hit only for an editor! */
        for (const q of ['canvas', 'ladok']){
            const visitorSearch = await visitor.get('/api/search').query({ q });
            const boSearch = await bo.get('/api/search').query({ q });
            const annaSearch = await anna.get('/api/search').query({ q });

            expect(visitorSearch.status).toBe(200);
            expect(visitorSearch.body.data.total).toBe(q === 'canvas' ? 1 : 0);
            expect(boSearch.status).toBe(200);
            expect(boSearch.body).toEqual(visitorSearch.body);
            expect(annaSearch.body.data.total).toBe(1);
        }

    });


    /*
     Verifies that only an editor can change something. Every address that changes data
     (nodes, structures, arkivbildare, tabs, fields, import and its preview) is tried by a
     visitor, who gets 401 (not logged in), and by bo, who gets 403 (logged in, but not allowed). Afterward every
     table in the database is exactly as before. At the end the editor anna sends one of
     the same requests and it works, so it is the role that makes the difference.
     */
    test('_IT12_access_onlyEditorsCanChangeData', async () =>{
        const structureId = (await db('structures').where({ code: 'ihp'}).first()).id;
        const creatorId = (await db('archive_creators').first()).id;
        const nodeId = (await db('nodes').where({title: 'Canvas'}).first()).id;
        const relationId = (await db('node_relations').first()).id;
        const fieldId = (await db('property_definitions').first()).id;
        const key = 'allmant';
        const owner = {kind: 'archive_creator'};

        const requests: Array<{method: 'post' | 'put' |'patch' | 'delete'; url: string; body?: object}> = [
            {method: 'post', url: '/api/nodes', body: {structureId, title: 'Ny nod' }},
            {method: 'patch', url: `/api/nodes/${nodeId}`, body: {title: 'Nytt namn'}},
            {method: 'delete', url: `/api/nodes/${nodeId}` },

            {method: 'put', url: `/api/nodes/${nodeId}/activities`, body: {activities: []}},
            {method: 'patch', url: `/api/nodes/${nodeId}/publish`, body: {isPublished:false}},
            {method: 'post', url: `/api/nodes/${nodeId}/relations`, body: {toNodeId: nodeId}},
            {method: 'delete', url: `/api/nodes/${nodeId}/relations/${relationId}`},

            {method: 'post', url: '/api/structures/create', body: {name: 'Ny struktur'}},
            {method: 'patch', url: `/api/structures/${structureId}/edit`, body: {name: 'Nytt namn'}},
            { method: 'patch', url: `/api/structures/${structureId}/publish`, body: {isPublished: false}},

            {method: 'post', url: '/api/archive-creators/create', body: {name: 'Ny arkivbildare' }},
            {method: 'patch', url: `/api/archive-creators/${creatorId}/edit`, body: {name: 'Nytt namn'}},
            {method: 'patch', url: `/api/archive-creators/${creatorId}/publish`, body: {isPublished: false}},

            {method: 'post', url: '/api/tab', body: {label: 'Ny flik'}},
            {method: 'patch', url: '/api/tab/rename/1', body: {key, label: 'Nytt namn'}},
            {method: 'patch', url: '/api/tab/active/1', body: {key, isActive: false}},
            {method: 'post', url: '/api/tab/attach', body: {key, owner}},
            {method: 'delete', url: '/api/tab/dettach', body: {key, owner}},

            {method: 'post', url: '/api/property', body: {property: {key: 'nytt', label: 'Nytt fält', dataType: 'text'}}},
            {method: 'patch', url: `/api/property/rename/${fieldId}`, body: {label: 'Nytt namn'}},
            {method: 'patch', url: `/api/property/active/${fieldId}`, body: {isActive: false}},
            {method: 'post', url: '/api/property/attach', body: {owner, propertyDefinitionId: fieldId}},
            {method: 'delete', url: '/api/property/dettach', body: {owner, propertyDefinitionId: fieldId}},
            {method: 'delete', url: `/api/property/${fieldId}`},

            {method: 'post', url: '/api/import/ead/preview' },
            {method: 'post', url: '/api/import/ead' },

        ];

        const visitor = request.agent(app);
        const bo = await loginWithoutRole();
        const anna = await loginAsEditor();
        const before = await readWholeDatabase();

        for (const {method, url, body} of requests){
            const visitorAnswer = await visitor[method](url).send(body);
            expect({method, url, status: visitorAnswer.status, body: visitorAnswer.body})
                .toEqual({method, url, status: 401, body: { success: false, error: 'Unauthorized'}});

            const boAnswer = await bo[method](url).send(body);
            expect({ method, url, status: boAnswer.status, body: boAnswer.body })
                .toEqual({ method, url, status: 403, body: { success: false, error: 'Forbidden' } });
        }

        expect(await readWholeDatabase()).toEqual(before);

        const annaAnswer = await anna.patch(`/api/nodes/${nodeId}/publish`).send({ isPublished: false });
        expect(annaAnswer.status).toBe(200);
        expect(await readWholeDatabase()).not.toEqual(before);

    });
});
