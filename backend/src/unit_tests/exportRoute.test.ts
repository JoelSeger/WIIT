/**
 Unit tests for the export route (ead/exportRoute.ts), which answers
 GET /api/structures/:id/export/ead3 and GET /api/structures/:id/export/ra-ead.
 The route decides what somebody may export: everyone gets the public part, and only an editor
 gets everything (?full=true).
 The parts around the route are mocked with jest.fn(): loadStructure, which reads the structure,
 buildEad3 and buildRaEad, which write the file, and the db. So these tests only check what the
 route asks for. What loadStructure leaves out for the public is tested in loadStructure.test.ts.


 Test Naming Convention: _TCnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing TC id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests
    (check the highest TC id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the TCnnn part stays.
 */


import express, { type RequestHandler } from 'express';
import type { Knex } from 'knex';
import request from 'supertest';
import { buildEad3 } from '../ead/buildEad3';
import { buildRaEad } from '../ead/buildRaEad';
import { createEadExportRouter } from '../ead/exportRoute';
import { loadStructure } from '../ead/loadStructure';


jest.mock('../config/logger', () => ({
    __esModule: true,
    default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

jest.mock('../ead/loadStructure', () => ({ loadStructure: jest.fn() }));
jest.mock('../ead/buildEad3', () => ({ buildEad3: jest.fn() }));
jest.mock('../ead/buildRaEad', () => ({ buildRaEad: jest.fn() }));


/* setup for the tests */

const EAD3 = '/api/structures/5/export/ead3';
const RA_EAD = '/api/structures/5/export/ra-ead';

/* What loadStructure gives back: a structure without nodes is enough here. */
const LOADED = { structure: {id: 5, code: 'ihp'}, archive: null, roots: [] };


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('exportRoute', () =>{
    let app: express.Express;
    let isEditor: boolean;
    let addJob: jest.Mock;
    let updateJob: jest.Mock;

    beforeEach(() =>{
        jest.clearAllMocks();
        isEditor = false;
        (loadStructure as jest.Mock).mockResolvedValue(LOADED);
        (buildEad3 as jest.Mock).mockReturnValue('<ead3/>');
        (buildRaEad as jest.Mock).mockReturnValue('<ra-ead/>');

        /* The db: structure 5 exists, and every export is written down as a job. */
        addJob = jest.fn().mockResolvedValue([{ id: 99 }]);
        updateJob = jest.fn().mockResolvedValue(1);
        const query = { first: jest.fn().mockResolvedValue({id: 5}), update: updateJob };
        const table = { where: jest.fn().mockReturnValue(query), insert: addJob };
        const knex = Object.assign(jest.fn().mockReturnValue(table), { fn: { now: jest.fn() } });

        /* Stands in for the real role check, which is tested in auth.test.ts. */
        const requireRole = (): RequestHandler => (_req, res, next) => {
            if (isEditor) next();
            else res.status(403).json({ success: false, error: 'Forbidden' });
        };

        app = express();
        app.use('/api', createEadExportRouter({ knex: knex as unknown as Knex, requireRole }));

    });


    /*
     Verifies that a normal export only asks for the public part, in both formats, and that it
     works without logging in.
     */
    test('_TC621_export_isPublicWithoutFull', async () =>{
        for (const url of [EAD3, RA_EAD]){
            const answer = await request(app).get(url);
            expect(answer.status).toBe(200);
            expect(loadStructure).toHaveBeenLastCalledWith(expect.anything(), 5, { publicOnly: true });
        }

        expect(loadStructure).toHaveBeenCalledTimes(2);
        expect(buildEad3).toHaveBeenCalledWith(LOADED, { publicOnly: true });
    });


    /*
     Verifies that only the exact text full=true asks for everything. Anything else still gives
     the public part, also to an editor.
     */
    test('_TC622_export_otherValuesOfFullStayPublic', async () =>{
        isEditor = true;

        for (const value of ['false', '1', 'TRUE', '']) {
            const answer = await request(app).get(EAD3).query({ full: value });

            expect(answer.status).toBe(200);
            expect(loadStructure).toHaveBeenLastCalledWith(expect.anything(), 5, { publicOnly: true });

        }
    });


    /*
     Verifies that somebody who is not an editor can not export everything: the answer is 403,
     and the structure is not even read.
     */
    test('_TC623_fullExport_isRefusedWithoutTheRole', async () =>{
        for (const url of [EAD3, RA_EAD]) {
            const answer = await request(app).get(url).query({full: 'true'});

            expect(answer.status).toBe(403);
        }
        expect(loadStructure).not.toHaveBeenCalled();
        expect(addJob).not.toHaveBeenCalled();
    });



    /*
     Verifies that an editor can export everything, in both formats. The name of the file says
     that it is the full export.
     */
    test('_TC624_fullExport_givesAnEditorEverything', async () =>{
        isEditor = true;

        const ead3 = await request(app).get(EAD3).query({full: 'true'});
        expect(ead3.status).toBe(200);
        expect(ead3.headers['content-disposition']).toContain('ihp-full.ead3.xml');
        expect(loadStructure).toHaveBeenLastCalledWith(expect.anything(), 5, {publicOnly: false});
        expect(buildEad3).toHaveBeenCalledWith(LOADED, { publicOnly: false });

        const raEad = await request(app).get(RA_EAD).query({full: 'true'});
        expect(raEad.status).toBe(200);
        expect(raEad.headers['content-disposition']).toContain('ihp-full.ead');
        expect(loadStructure).toHaveBeenLastCalledWith(expect.anything(), 5, {publicOnly: false});
        expect(loadStructure).toHaveBeenCalledTimes(2);
    });



    /*
     Verifies that the public gets 404 and no file for an unpublished structure (loadStructure
     gives null for it). The export is written down as failed.
     */
    test('_TC625_export_unpublishedStructureGivesNoFile', async () =>{
        (loadStructure as jest.Mock).mockResolvedValue(null);

        for (const url of [EAD3, RA_EAD]) {
            const answer = await request(app).get(url);
            expect(answer.status).toBe(404);
            expect(answer.headers['content-disposition']).toBeUndefined();
            expect(updateJob).toHaveBeenLastCalledWith(expect.objectContaining({status: 'failed'}));
        }
        expect(updateJob).toHaveBeenCalledTimes(2);
        expect(buildEad3).not.toHaveBeenCalled();
        expect(buildRaEad).not.toHaveBeenCalled();

    });

});
