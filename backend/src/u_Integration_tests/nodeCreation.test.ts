/**
 Integration tests for creating a node (POST /api/nodes).
 Nothing in the chain is faked: a request goes through the real router, controller, service
 and repositories down to a database. The database is SQLite (in memory), built with the test
 tables (test/sqliteSchema.ts) and filled with the demo data (seeds/01_demo.js), and it is
 new for every test.
 The result is checked the way a user sees it, in the tree (GET /api/tree/structures/:id), and
 also directly in the tables nodes and change_log.
 The tests check that an editor can create a node and that the public does not see it while it
 is unpublished, that nobody else can create one, and that a refused node leaves nothing
 behind in the database.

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
import { createNodeCreationRouter } from '../routers/nodeCreationRoute';
import { createTreeRouter } from '../routers/treeRoutes';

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
    app.use('/api/nodes', createNodeCreationRouter(db));
    app.use('/api/tree', createTreeRouter(db));
    return app;
};

interface TreeItem { id: number; title: string; children: TreeItem[] }
interface Found { node: TreeItem; parent: TreeItem | null }

/* Looks for a title anywhere in the tree and gives back the node and the one above it */
const findInTree = (nodes: TreeItem[], title: string, parent: TreeItem | null = null): Found | undefined => {
    for (const node of nodes) {
        const found = node.title === title ? { node, parent } : findInTree(node.children, title, node);
        if (found) return found;
    }
    return undefined;
};


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('POST /api/nodes', () => {
    let db: Knex;
    let app: express.Express;
    let structureId: number;   // Informationshanteringsplan
    let parentId: number;      // processgrupp 4.2
    let newProcess: Record<string, unknown>;

    beforeEach(async () => {
        process.env.DEV_LOGIN = 'true';
        db = knexLib({
            client: 'better-sqlite3',
            connection: { filename: ':memory:' },
            useNullAsDefault: true,
            ...knexStringcase(),
        });
        await createTables(db);
        await seed(db);

        structureId = (await db('structures').where({ code: 'ihp' }).first()).id;
        parentId = (await db('nodes').where({ structure_id: structureId, reference_code: '4.2' }).first()).id;
        newProcess = { structureId, parentId, nodeTypeCode: 'process', referenceCode: '4.2.2', title: 'Avsluta forskningsprojekt' };

        app = makeApp(db);
    });

    afterEach(async () => {
        await db.destroy();
        delete process.env.DEV_LOGIN;
    });

    const loginAs = async (username: string, groups: string[]) => {
        const agent = request.agent(app);
        const login = await agent.post('/api/auth/dev-login').send({ username, groups });
        expect(login.status).toBe(200);
        return { agent, user: login.body.data as { id: number; roles: string[] } };
    };

    /* How many rows there are in the two tables that creating a node writes to */
    const countRows = async () => ({
        nodes: (await db('nodes').select('id')).length,
        logs: (await db('change_log').select('id')).length,
    });


    /*
     Verifies the whole way of a new node: an editor creates a process under the processgrupp
     4.2. It is saved as unpublished, so the editor sees it in the tree under 4.2 but the
     public does not (F5.4). The change log has one row that says who created it.
     */
    test('_IT04_createNode_editorCreatesNodeThatIsHiddenFromPublic', async () => {
        const { agent: editor, user } = await loginAs('anna', ['MAU-Registratorer']);

        const res = await editor.post('/api/nodes').send(newProcess);
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({
            success: true,
            data: { structureId, parentId, referenceCode: '4.2.2', title: 'Avsluta forskningsprojekt', createdBy: user.id },
        });
        const nodeId = res.body.data.id;

        const saved = await db('nodes').where({ id: nodeId }).first();
        expect(Boolean(saved.isPublished)).toBe(false);

        const editorTree = await editor.get(`/api/tree/structures/${structureId}`);
        expect(editorTree.status).toBe(200);
        const found = findInTree(editorTree.body, 'Avsluta forskningsprojekt');
        expect(found?.node.id).toBe(nodeId);
        expect(found?.parent?.id).toBe(parentId);

        const publicTree = await request(app).get(`/api/tree/structures/${structureId}`);
        expect(publicTree.status).toBe(200);
        expect(findInTree(publicTree.body, 'Bedriva forskning')).toBeDefined();
        expect(findInTree(publicTree.body, 'Avsluta forskningsprojekt')).toBeUndefined();

        const logs = await db('change_log').select();
        expect(logs).toHaveLength(1);
        expect(logs[0]).toMatchObject({
            entityType: 'node', entityId: nodeId, structureId, action: 'create', oldValue: null, changedBy: user.id,
        });
        expect(JSON.parse(logs[0].newValue).title).toBe('Avsluta forskningsprojekt');
    });


    /*
     Verifies that only an editor can create a node: without logging in the answer is 401, and
     a logged-in user without the editor role gets 403. Nothing is saved in either case.
     */
    test('_IT05_createNode_refusesUsersWhoAreNotEditors', async () => {
        const before = await countRows();

        const notLoggedIn = await request(app).post('/api/nodes').send(newProcess);
        expect(notLoggedIn.status).toBe(401);
        expect(notLoggedIn.body).toEqual({ success: false, error: 'Unauthorized' });

        const { agent: viewer, user } = await loginAs('bo', []);
        expect(user.roles).toEqual([]);
        const noRole = await viewer.post('/api/nodes').send(newProcess);
        expect(noRole.status).toBe(403);
        expect(noRole.body).toEqual({ success: false, error: 'Forbidden' });

        expect(await countRows()).toEqual(before);
    });


    /*
     Verifies that a node that breaks a rule is refused and leaves nothing behind. The first two
     are stopped by what is stored in the db: a handlingstyp may not lie directly under a
     processgrupp (400), and the code 4.2.1 is already used there (409). In the last one the
     node is already saved when the service finds a field that does not exist (400), so this
     also checks that the real transaction takes the node back.
     */
    test('_IT06_createNode_refusedNodeLeavesNothingBehind', async () => {
        const { agent: editor } = await loginAs('anna', ['MAU-Registratorer']);
        const before = await countRows();

        const wrongType = await editor.post('/api/nodes').send({ ...newProcess, nodeTypeCode: 'handlingstyp' });
        expect(wrongType.status).toBe(400);
        expect(wrongType.body.error).toBe("Node type 'handlingstyp' is not allowed under this parent");

        const sameCode = await editor.post('/api/nodes').send({ ...newProcess, referenceCode: '4.2.1' });
        expect(sameCode.status).toBe(409);
        expect(sameCode.body.error).toBe("A node with reference code '4.2.1' already exists under this parent");

        const unknownField = await editor.post('/api/nodes').send({
            ...newProcess, properties: [{ key: 'finns_inte', value: 'x' }],
        });
        expect(unknownField.status).toBe(400);
        expect(unknownField.body.error).toContain('finns_inte');

        expect(await countRows()).toEqual(before);
    });

});
