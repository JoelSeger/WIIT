/**
 Integration tests for deleting a node (DELETE /api/nodes/:id).
 Nothing in the chain is faked: a request goes through the real router, controller, service
 and repositories down to a database. The database is SQLite (in memory), built with the test
 tables (test/sqliteSchema.ts) and filled with the demo data (seeds/01_demo.js), and it is
 new for every test.
 The resutl is checked the way a user sees it, in the tree (GET /api/tree/structures/:id), and
 also directly in the tables nodes, node_relations, node_activities and change_log.
 The tests check that an editor can delete a node without children and that its relations and
 activities go with it, that a node that is still in use is refused and the real transaction
 takes back whaht was already removed, and that nobody else can delete a node.
 The test tables have no foreign keys, so what SQL Server removes by itself (ON DELETE CASCADE,
 like the property values of the node) is not checked here.

 Test ids are IT01, IT02 … (separate but same idea as the TC ids from the unit tests) and are also permanent,
 in short, same rules as for the TC ids.
 */


import express from 'express';
import session from 'express-session';
import request from 'supertest';
import knexLib, { type Knex } from 'knex';
import knexStringcase from 'knex-stringcase';
import {createTables} from '../../test/sqliteSchema';
import { attachUser } from '../middleware/auth';
import {createAuthRouter} from '../routers/authRoutes';
import { createNodeCreationRouter } from '../routers/nodeCreationRoute';
import {createTreeRouter } from '../routers/treeRoutes';

const {seed} = require('../../seeds/01_demo') as { seed: (knex: Knex) => Promise<void> };


jest.mock('../config/logger', () =>({
    __esModule: true,
    default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));


/* setup for the tests */

const makeApp = (db: Knex) =>{
    const app = express();
    app.use(express.json());
    app.use(session({ secret: 'test-only', resave: false,saveUninitialized: false }));
    app.use(attachUser);

    app.use('/api/auth', createAuthRouter(db));
    app.use('/api/nodes', createNodeCreationRouter(db));
    app.use('/api/tree', createTreeRouter(db));
    return app;

};

interface TreeItem { id: number; title: string; children: TreeItem[]}

const findInTree = (nodes: TreeItem[], id: number): TreeItem |undefined =>{
    for (const node of nodes) {
        const found = node.id === id ? node : findInTree(node.children, id);
        if (found) return found;
    }

    return undefined;
};


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('DELETE /api/nodes/:id', () =>{
    let db: Knex;
    let app: express.Express;
    let structureId: number;
    let ids: Record<string, number>;

    const idOf = async (title: string): Promise<number> =>(await db('nodes').where({ title }).first()).id;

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

        structureId = (await db('structures').where({code: 'ihp'}).first()).id;
        const process421 = (await db('nodes').where({ structureId, referenceCode: '4.2.1' }).first()).id;

        ids ={
            ansokan: await idOf('Ansökan om extern finansiering'),
            beslut: await idOf('Beslut om beviljade medel'),

            handlingsslag421: (await db('nodes').where({ referenceCode: 'HS', parentId: process421 }).first()).id,
            process411: await idOf('Hantera okategoriserade ärenden inom forskning'), process421,
            svit: await idOf('Ansökningar om extern finansiering'),
            box: await idOf('Arkivbox 1'),

        };

        app = makeApp(db);
    });

    afterEach(async () =>{
        await db.destroy();
        delete process.env.DEV_LOGIN;
    });

    const loginAs = async (username: string, groups: string[]) =>{
        const agent = request.agent(app);
        const login = await agent.post('/api/auth/dev-login').send({ username, groups });
        expect(login.status).toBe(200);
        return { agent, user: login.body.data as { id: number; roles: string[] } };
    };

    const addActivity = async (nodeId: number, extra: Record<string, unknown> = {}, handlingstyper: number[] = []) => {
        const [row] = await db('node_activities').insert({ nodeId, name: 'Registrera ansökan', ...extra }, ['id']);
        const activityId = typeof row ==='object' ? row.id : row;
        for (const handlingstypNodeId of handlingstyper){
            await db('node_activity_handlingstyp').insert({activityId, handlingstypNodeId});
        }
        return activityId;
    };

    const countRows = async () =>({
        nodes: (await db('nodes').select('id')).length,
        relations: (await db('node_relations').select('id')).length,
        activities: (await db('node_activities').select('id')).length,
        checklist: (await db('node_activity_handlingstyp').select('activity_id')).length,
        logs: (await db('change_log').select('id')).length,

    });


    /*
     Verifies the whole way of a delete: an editor deletes the handlingstyp HT1 under 4.2.1.
     It is gone from the tree while the one next to it is still there, the relation from the
     Förvaring to it is removed too, and the change log keeps what was removed and who did it.
     A process with an activity of its own can also be deleted, and the activity goes with it.
     */
    test('_IT07_deleteNode_editorDeletesNodeWithItsRelationsAndActivities', async () =>{
        const {agent: editor, user } = await loginAs('anna', ['MAU-Registratorer']);
        const res = await editor.delete(`/api/nodes/${ids.ansokan}`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            success: true,
            data: { id: ids.ansokan, structureId, title: 'Ansökan om extern finansiering' },
            message:'Node deleted',


        });

        expect(await db('nodes').where({ id: ids.ansokan }).first()).toBeUndefined();
        expect(await db('node_relations').where({toNodeId: ids.ansokan})).toHaveLength(0);

        const tree = await editor.get(`/api/tree/structures/${structureId}`);
        expect(tree.status).toBe(200);
        expect(findInTree(tree.body, ids.ansokan)).toBeUndefined();
        expect(findInTree(tree.body, ids.beslut)).toBeDefined();

        const logs = await db('change_log').select();
        expect(logs).toHaveLength(1);
        expect(logs[0]).toMatchObject({
            entityType: 'node', entityId: ids.ansokan, structureId, action: 'delete', newValue: null, changedBy: user.id,

        });

        const old =JSON.parse(logs[0].oldValue);
        expect(old).toMatchObject({ title: 'Ansökan om extern finansiering', referenceCode: 'HT1', parentId: ids.handlingsslag421 });
        expect(old.removedRelations).toEqual([
            expect.objectContaining({ fromNodeId: ids.svit, toNodeId: ids.ansokan }),

        ]);

        await addActivity(ids.process411);
        const withActivity = await editor.delete(`/api/nodes/${ids.process411}`);

        expect(withActivity.status).toBe(200);
        expect(await db('nodes').where({ id: ids.process411 }).first()).toBeUndefined();
        expect(await db('node_activities').where({ nodeId: ids.process411 })).toHaveLength(0);
        expect(await db('change_log').select('id')).toHaveLength(2);

    });


    /*
     Verifies that a node that is still in use is refused with 409 and nothing changes: a node
     with children, a handlingstyp that is ticked in the checklist of an activity, and a box
     that an activity uses as its strukturenhet. For the handlingstyp the service has already
     removed its relation when it finds the activity, so this also checks that the real
     transaction puts the relation back.
     */
    test('_IT08_deleteNode_refusesNodeThatIsStillInUse', async () =>{
        const { agent: editor } = await loginAs('anna', ['MAU-Registratorer']);
        await addActivity(ids.process421, { structureUnitNodeId: ids.box }, [ids.ansokan]);
        const before = await countRows();

        const hasChildren = await editor.delete(`/api/nodes/${ids.handlingsslag421}`);
        expect(hasChildren.status).toBe(409);
        expect(hasChildren.body).toEqual({
            success: false,
            error: 'The node has children and cannot be deleted. Delete or move the children first',
        });

        const ticked = await editor.delete(`/api/nodes/${ids.ansokan}`);
        expect(ticked.status).toBe(409);
        expect(ticked.body.error).toBe('The node is used by an activity (as strukturenhet or handlingstyp) and cannot be deleted');
        expect(await db('node_relations').where({ fromNodeId: ids.svit, toNodeId: ids.ansokan })).toHaveLength(1);

        const usedAsUnit = await editor.delete(`/api/nodes/${ids.box}`);
        expect(usedAsUnit.status).toBe(409);
        expect(usedAsUnit.body.error).toBe('The node is used by an activity (as strukturenhet or handlingstyp) and cannot be deleted');

        expect(await countRows()).toEqual(before);
    });


    /*
     Verifies the requests that never get to delete anything: without logging in the answer is
     401, a logged-in user without the editor role gets 403, a node that does not exist gives
     404 and an id that is not a number gives 400. Nothing is deleted or logged in any of them.
     */
    test('_IT09_deleteNode_refusesWrongRequests', async () =>{
        const before = await countRows();

        const notLoggedIn = await request(app).delete(`/api/nodes/${ids.beslut}`);
        expect(notLoggedIn.status).toBe(401);
        expect(notLoggedIn.body).toEqual({ success: false, error: 'Unauthorized' });

        const {agent: viewer, user} = await loginAs('bo', []);
        expect(user.roles).toEqual([]);

        const noRole = await viewer.delete(`/api/nodes/${ids.beslut}`);
        expect(noRole.status).toBe(403);
        expect(noRole.body).toEqual({success: false, error: 'Forbidden'});

        const { agent: editor } = await loginAs('anna', ['MAU-Registratorer']);
        const missing = await editor.delete('/api/nodes/99999');
        expect(missing.status).toBe(404);
        expect(missing.body).toEqual({ success: false, error: 'Node 99999 was not found' });

        for (const wrongId of ['abc', '0', '1.5']){
            const wrong = await editor.delete(`/api/nodes/${wrongId}`);
            expect(wrong.status).toBe(400);
            expect(wrong.body).toEqual({ success: false, error: 'A valid node id is required' });

        }

        expect(await countRows()).toEqual(before);

    });



});
