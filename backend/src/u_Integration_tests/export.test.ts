/**
 Integration tests for the export: GET /api/structures/:id/export/ead3 and .../export/ra-ead.
 Nothing in the chain is faked: a request goes through the real login, the export route,
 loadStructure and the functions that write the file, down to a database. The db is SQLite,
 built with the test tables (sqliteSchema.ts) and filled with demo data, and it is new for
 every test.
 The app has two connections to its db (config/db.ts): one that changes the column names to
 camelCase, and one that keeps them as they are, which the export uses. The tests need both, so
 the db is a temporary file here and not in memory, where each connection would get its own db.
 The tests check what the public may export: no unpublished structures, no internal fields, no
 unpublished nodes and no couplings to hidden nodes. An editor gets all of it with ?full=true.

 Test ids IT01, IT02, etc. are permanent, same rules as for the TC ids of the unit tests.
 */


import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import session from 'express-session';
import request from 'supertest';
import knexLib, { type Knex } from 'knex';
import knexStringcase from 'knex-stringcase';
import { createTables } from '../../test/sqliteSchema';
import { attachUser, requireRole } from '../middleware/auth';
import { createAuthRouter } from '../routers/authRoutes';
import { createEadExportRouter } from '../ead/exportRoute';

const {seed} = require('../../seeds/01_demo') as { seed: (knex: Knex) => Promise<void> };
jest.mock('../config/logger', () =>({
    __esModule: true, default: { warn: jest.fn(), error: jest.fn(),info: jest.fn() },

}));


/* setup for the tests */

const FORMATS = ['ead3', 'ra-ead'];

const makeApp = (db: Knex, dbRaw: Knex) =>{
    const app = express();
    app.use(express.json());
    app.use(session({ secret: 'test-only', resave: false, saveUninitialized: false }));
    app.use(attachUser);

    app.use('/api/auth', createAuthRouter(db));
    app.use('/api', createEadExportRouter({ knex: dbRaw, requireRole }));

    return app;
};


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('GET /api/structures/:id/export', () =>{
    let folder: string;
    let db: Knex;
    let dbRaw: Knex;
    let app: express.Express;

    beforeEach(async () =>{
        process.env.DEV_LOGIN = 'true';
        folder = fs.mkdtempSync(path.join(os.tmpdir(),'export-test-'));
        const settings ={
            client: 'better-sqlite3',
            connection: { filename: path.join(folder, 'test.db')},
            useNullAsDefault: true,
        };
        db = knexLib({...settings, ...knexStringcase()});
        dbRaw = knexLib(settings);

        await dbRaw.raw('PRAGMA synchronous = OFF');
        await createTables(dbRaw);
        await seed(dbRaw);

        app = makeApp(db, dbRaw);
    });

    afterEach(async () => {
        await db.destroy();
        await dbRaw.destroy();
        fs.rmSync(folder, { recursive: true, force: true });
        delete process.env.DEV_LOGIN;
    });



    /* Logs in and returns an 'agent', which stays logged in for all its requests. */
    const loginAs = async (username: string, groups: string[], roles: string[]) =>{
        const agent = request.agent(app);
        const login = await agent.post('/api/auth/dev-login').send({ username, groups });
        expect(login.status).toBe(200);
        expect(login.body.data.roles).toEqual(roles);

        return agent;
    };

    const loginAsEditor = () =>loginAs('anna', ['MAU-Registratorer'], ['editor']);
    const loginWithoutRole = () =>loginAs('bo', [], []);
    const idOfStructure = async (code: string) =>(await dbRaw('structures').where({code}).first()).id;

    /* Exports a structure and gives back the text of the file. */
    const exportFile = async (user: ReturnType<typeof request.agent>, url: string) =>{
        const answer = await user.get(url).buffer(true);
        expect(answer.status).toBe(200);
        expect(answer.headers['content-disposition']).toContain('attachment');

        return answer.text;

    };


    /*
     Verifies that an unpublished structure can not be exported by a visitor or by bo (no role),
     in any of the two formats. They get 404, and when they ask for everything 401 and 403.
     Its node IS published, so it is the structure itself that has to stop it. The editor anna
     gets the file, but only when she asks for everything.
     */
    test('_IT40_export_unpublishedStructureIsOnlyForEditors', async () =>{
        const nodeTypeId = (await dbRaw('node_types').where({code: 'verksamhetsomrade'}).first()).id;
        await dbRaw('structures').insert({
            code:'hemlig', name: 'Hemlig struktur', structure_type: 'klassificering', is_published: false,
        });

        const structureId = await idOfStructure('hemlig');
        await dbRaw('nodes').insert({
            structure_id: structureId, node_type_id: nodeTypeId, title: 'Gömd nod', is_published: true,

        });

        const visitor =request.agent(app);
        const bo = await loginWithoutRole();
        const anna = await loginAsEditor();

        for (const format of FORMATS) {
            const url = `/api/structures/${structureId}/export/${format}`;
            for (const user of [visitor, bo, anna]){
                const answer = await user.get(url);
                expect(answer.status).toBe(404);
                expect(answer.text).not.toContain('Hemlig struktur');
            }

            expect((await visitor.get(`${url}?full=true`)).status).toBe(401);
            expect((await bo.get(`${url}?full=true`)).status).toBe(403);
            expect(await exportFile(anna, `${url}?full=true`)).toContain('Gömd nod');
        }
    });


    /*
     Verifies that internal fields (is_public = false) are left out for the public, in both
     formats. The demo data has two of them: Sekretess in the classification structure and
     Placering in the storage structure. A public field of the same kind of node is still there.
     The editor anna gets the internal fields when she asks for everything.
     */
    test('_IT41_export_internalFieldsAreOnlyForEditors', async () =>{
        const examples = [
            { code: 'ihp', internal: 'OSL 24 kap. 8 §', open: 'RA-FS 2021:6' },
            { code: 'forvaring', internal: 'Arkivlokal, hylla 3', open: '2024–' },

        ];

        const visitor = request.agent(app);
        const bo = await loginWithoutRole();
        const anna = await loginAsEditor();

        for (const { code, internal, open } of examples){
            const structureId = await idOfStructure(code);
            for (const format of FORMATS){
                const url = `/api/structures/${structureId}/export/${format}`;

                for (const user of [visitor, bo]){
                    const file = await exportFile(user, url);
                    expect(file).toContain(open);
                    expect(file).not.toContain(internal);

                }

                const everything = await exportFile(anna, `${url}?full=true`);
                expect(everything).toContain(open);
                expect(everything).toContain(internal);
            }
        }


    });


    /*
     Verifies that an unpublished node is left out for the public together with everything below
     it, in both formats. Process 4.2.1 is unpublished, but its record type Budgetunderlag is
     still published. The editor anna gets both when she asks for everything.
     */
    test('_IT42_export_unpublishedBranchIsOnlyForEditors', async () =>{
        const structureId = await idOfStructure('ihp');
        const visitor = request.agent(app);
        const anna = await loginAsEditor();

        for (const format of FORMATS) {
            const url = `/api/structures/${structureId}/export/${format}`;
            const setPublished =(isPublished: boolean) =>dbRaw('nodes')
                .where({structure_id: structureId, reference_code: '4.2.1' })
                .update({is_published: isPublished});

            await setPublished(true);
            expect(await exportFile(visitor, url)).toContain('Budgetunderlag');

            await setPublished(false);
            const file = await exportFile(visitor, url);
            expect(file).toContain('Bedriva forskning');
            expect(file).not.toContain('4.2.1');
            expect(file).not.toContain('Budgetunderlag');

            const everything = await exportFile(anna, `${url}?full=true`);
            expect(everything).toContain('4.2.1');
            expect(everything).toContain('Budgetunderlag');

        }
    });


    /*
     Verifies that a coupling does not show the name of a hidden node to the public, in both
     formats. In the demo data a node in the storage structure is coupled to the record type
     "Ansökan om extern finansiering". The record type stays published the whole time, but when
     process 4.2.1 above it is unpublished, the record type is hidden too (F1.4.4).
     The editor anna still gets the name when she asks for everything.
     */
    test('_IT48_export_couplingToHiddenNodeIsLeftOut', async () =>{
        const recordType = 'Ansökan om extern finansiering';
        const classificationId = await idOfStructure('ihp');
        const storageId = await idOfStructure('forvaring');
        const visitor = request.agent(app);
        const anna = await loginAsEditor();

        for (const format of FORMATS) {
            const url = `/api/structures/${storageId}/export/${format}`;
            const setPublished =(isPublished: boolean) =>dbRaw('nodes')
                .where({structure_id: classificationId, reference_code: '4.2.1' })
                .update({is_published: isPublished});

            await setPublished(true);
            expect(await exportFile(visitor, url)).toContain(recordType);

            await setPublished(false);
            expect(await exportFile(anna, `${url}?full=true`)).toContain(recordType);
            expect(await exportFile(visitor, url)).not.toContain(recordType);

        }
    });


});
