/**
 Unit tests for EadImportService (services/EADImportService.ts), the entry point of the
 EAD import that importRoute.ts calls.
 The service gets its parser and mapper through the constructor, so the tests hand it plain
 objects with jest.fn() instead. importEad (the database step) is replaced with jest.mock;
 findTrees and defaultStructureType from the same module are kept real, since preview only
 uses them to count. Nothing here touches any db.
 Covers EadImportValidationError, preview (valid / invalid file, the trees and node counts,
 the structure type, the names, how warnings are merged), import (the checks before the
 database step, what is passed to importEad and how warnings are merged) and the default
 parser and mapper.


 Test Naming Convention: _TCnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing TC id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests
    (check the highest TC id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the TCnnn part stays.
 */


import type { Knex } from 'knex';
import type { EadArchive, EadIssue, EadMetadata, EadNode, MappedEad, ParsedEad } from '../ead/ead.types';
import type { EadMapper } from '../ead/eadMapper';
import type { EadParser } from '../ead/eadParser';
import { importEad, type ImportResult } from '../ead/eadImport';
import { EadImportService, EadImportValidationError } from '../services/EADImportService';



jest.mock('../ead/eadImport', () => ({
    ...jest.requireActual('../ead/eadImport'),
    importEad: jest.fn(),
}));


// setup for the tests

const makeMetadata = (overrides: Partial<EadMetadata> = {}): EadMetadata => ({
    format: 'ead3',
    recordId: 'REC-1',
    titleProper: 'Klassificeringsstruktur',
    edition: null,
    agencyName: null,
    countryCode: null,
    languageCode: 'swe',
    scriptCode: null,
    publicationStatus: null,
    eadVersion: 'EAD3',
    ...overrides,
});

const makeNode = (overrides: Partial<EadNode> = {}): EadNode => ({
    nodeType: 'ead_component',
    name: 'Nod',
    unitid: null,
    unitidLabel: null,
    eadId: null,
    level: 'file',
    otherlevel: null,
    structuralUnitDescription: null,
    didNotes: [],
    audience: null,
    description: null,
    scopeContent: null,
    appraisal: null,
    accessRestrict: null,
    modifiedAt: null,
    modifiedBy: null,
    validFrom: null,
    validTo: null,
    properties: [],
    refs: [],
    children: [],
    ...overrides,
});


const makeRoot = (children: EadNode[] = [
    makeNode({ name: 'A', children: [makeNode({ name: 'A1' })] }),
    makeNode({ name: 'B' }),
]): EadNode => makeNode({ nodeType: 'ead_root', name: 'Rot', level: 'fonds', children });

const makeImportResult = (overrides: Partial<ImportResult> = {}): ImportResult => ({
    structures: [{ id: 1, code: 'kod', name: 'Struktur', structureType: 'klassificering', nodeCount: 3 }],
    relationCount: 0,
    createdNodeTypes: [],
    warnings: [],
    ...overrides,
});

const XML = '<ead/>';


// ──────────────────────────────────────
// The Tests
// ──────────────────────────────────────

describe('EadImportService', () => {
    let parsed: ParsedEad;
    let parser: { parse: jest.Mock };
    let mapper: { map: jest.Mock };
    let knex: Knex;
    let service: EadImportService;


    let mapped: MappedEad;
    let mapErrors: EadIssue[];
    let mapWarnings: EadIssue[];

    beforeEach(() => {
        jest.clearAllMocks();

        parsed = { ead: {} };
        mapped = { metadata: makeMetadata(), rootNode: makeRoot(), archive: null };
        mapErrors = [];
        mapWarnings = [];

        parser = { parse: jest.fn(() => parsed) };
        mapper = {
            map: jest.fn((_p: ParsedEad, errors: EadIssue[], warnings: EadIssue[]) => {
                errors.push(...mapErrors);
                warnings.push(...mapWarnings);
                return mapped;
            }),
        };
        knex = { isKnex: true } as unknown as Knex;

        jest.mocked(importEad).mockResolvedValue(makeImportResult());

        service = new EadImportService(knex, parser as unknown as EadParser, mapper as unknown as EadMapper);
    });



    describe('EadImportValidationError', () => {

        /*
         Verifies that the error carries the issues, has its own name (the route uses it to
         answer 400) and a fixed Swedish message.
         */
        test('_TC378_EadImportValidationError_carriesIssues', () => {
            const issues = [{ path: '/ead', message: 'Fel' }];

            const error = new EadImportValidationError(issues);

            expect(error).toBeInstanceOf(Error);
            expect(error.name).toBe('EadImportValidationError');
            expect(error.message).toBe('EAD-filen kunde inte importeras.');
            expect(error.issues).toBe(issues);
        });

    });



    describe('preview', () => {

        /*
         Verifies a valid one-tree file: the XML goes to the parser, the parsed object and two
         empty lists to the mapper, and the result has one tree named after the document
         title with all 3 nodes counted (children too). Nothing is written to the database.
         */
        test('_TC379_preview_reportsSingleTreeOfValidFile', () => {
            const result = service.preview(XML);

            expect(parser.parse).toHaveBeenCalledWith(XML);
            expect(mapper.map).toHaveBeenCalledWith(parsed, [], []);
            expect(result).toEqual({
                valid: true,
                metadata: mapped.metadata,
                archive: null,
                trees: [{ name: 'Klassificeringsstruktur', structureType: 'klassificering', nodeCount: 3 }],
                nodeCount: 3,
                errors: [],
                warnings: [],
            });
            expect(importEad).not.toHaveBeenCalled();
        });


        /*
         Verifies Klara's two-tree file: each wrapper is its own tree, named after the wrapper
         (or the document title when it has no name), with only its own nodes counted. The
         mapper's warnings come first, then the warning about the component next to the
         wrappers. The archive from the mapper is passed on as it is.
         */
        test('_TC380_preview_reportsKlaraTreesAndMergesWarnings', () => {
            const archive: EadArchive = { name: 'Arkiv', creatorName: null, creatorExternalId: null, description: null };
            mapWarnings = [{ path: '/ead/archdesc/c', message: 'Från mappern' }];
            mapped = {
                metadata: makeMetadata(),
                archive,
                rootNode: makeRoot([
                    makeNode({
                        name: 'Klass', level: 'otherlevel', otherlevel: 'classificationstructure',
                        children: [makeNode({ children: [makeNode()] }), makeNode()],
                    }),
                    makeNode({ name: '', level: 'otherlevel', otherlevel: 'recordkeepingentity' }),
                    makeNode({ name: 'Lös' }),
                ]),
            };

            const result = service.preview(XML);

            expect(result.trees).toEqual([
                { name: 'Klass', structureType: 'klassificering', nodeCount: 3 },
                { name: 'Klassificeringsstruktur', structureType: 'forvaring', nodeCount: 0 },
            ]);
            expect(result.nodeCount).toBe(3);
            expect(result.archive).toBe(archive);
            expect(result.warnings).toEqual([
                { path: '/ead/archdesc/c', message: 'Från mappern' },
                { message: '"Lös" (file) ligger bredvid Klaras träd och importerades inte.' },
            ]);
        });


        /*
         Verifies the structure type of the tree: RA-EAD defaults to arkivforteckning, EAD3 to
         klassificering, and a type from the caller wins. Without document title the tree is
         called "Importerad struktur".
         */
        test('_TC381_preview_picksStructureTypeAndNameFallback', () => {
            mapped = { metadata: makeMetadata({ format: 'ra-ead', titleProper: null }), rootNode: makeRoot(), archive: null };

            const raDefault = service.preview(XML);
            expect(raDefault.trees).toEqual([{ name: 'Importerad struktur', structureType: 'arkivforteckning', nodeCount: 4 }]);

            const chosen = service.preview(XML, 'forvaring');
            expect(chosen.trees[0]!.structureType).toBe('forvaring');
        });


        /*
         Verifies that a file with mapper errors is not valid but is still shown with its
         errors and trees, and that a file without root node has no trees and 0 nodes.
         */
        test('_TC382_preview_marksFileWithErrorsOrWithoutRootInvalid', () => {
            mapErrors = [{ path: '/ead/control', message: 'Titel saknas' }];
            const withErrors = service.preview(XML);
            expect(withErrors.valid).toBe(false);
            expect(withErrors.errors).toEqual(mapErrors);
            expect(withErrors.nodeCount).toBe(3);

            mapErrors = [];
            mapped = { metadata: makeMetadata(), rootNode: null, archive: null };
            const withoutRoot = service.preview(XML);
            expect(withoutRoot).toMatchObject({ valid: false, trees: [], nodeCount: 0, errors: [] });
        });


        /*
         Verifies that a parser error becomes an EadImportValidationError with the parser's
         message as its only issue. Something thrown that is not an Error is turned into text.
         The mapper is never called.
         */
        test('_TC383_preview_turnsParserErrorsIntoValidationError', () => {
            parser.parse.mockImplementation(() => { throw new Error('The uploaded file contains invalid XML.'); });

            let caught: unknown;
            try { service.preview(XML); } catch (err) { caught = err; }
            expect(caught).toBeInstanceOf(EadImportValidationError);
            expect((caught as EadImportValidationError).issues).toEqual([{ message: 'The uploaded file contains invalid XML.' }]);

            parser.parse.mockImplementation(() => { throw 'boom'; });
            expect(() => service.preview(XML)).toThrow(expect.objectContaining({ issues: [{ message: 'boom' }] }));
            expect(mapper.map).not.toHaveBeenCalled();
        });

    });



    describe('import', () => {

        /*
         Verifies a valid import: importEad gets the knex instance, the mapped metadata, root
         node and archive and every option from the caller. The warnings from reading the
         file come before the warnings from writing it.
         */
        test('_TC384_import_passesMappedFileAndOptionsToImportEad', async () => {
            mapWarnings = [{ path: '/ead', message: 'Från filen' }];
            jest.mocked(importEad).mockResolvedValue(makeImportResult({ warnings: ['Från importen'] }));
            const options = {
                sourceFileName: 'klara.xml', structureName: 'Namn', structureType: 'forvaring' as const,
                archiveId: 4, userId: 7,
            };

            const result = await service.import(XML, options);

            expect(importEad).toHaveBeenCalledWith(knex, {
                metadata: mapped.metadata, rootNode: mapped.rootNode, archive: null, ...options,
            });
            expect(result).toEqual(makeImportResult({ warnings: ['Från filen', 'Från importen'] }));
        });


        /*
         Verifies that the options are optional: without them importEad only gets the
         mapped file.
         */
        test('_TC385_import_worksWithoutOptions', async () => {
            await service.import(XML);

            expect(importEad).toHaveBeenCalledWith(knex, { metadata: mapped.metadata, rootNode: mapped.rootNode, archive: null });
        });


        /*
         Verifies that nothing is written when the file has mapper errors or no root node:
         an EadImportValidationError with the errors is thrown and importEad is not called.
         */
        test('_TC386_import_rejectsFileWithErrorsOrWithoutRoot', async () => {
            mapErrors = [{ path: '/ead/archdesc/c', message: 'Titel saknas' }];
            await expect(service.import(XML)).rejects.toThrow(EadImportValidationError);
            await expect(service.import(XML)).rejects.toMatchObject({ issues: mapErrors });

            mapErrors = [];
            mapped = { metadata: makeMetadata(), rootNode: null, archive: null };
            await expect(service.import(XML)).rejects.toMatchObject({ name: 'EadImportValidationError', issues: [] });

            expect(importEad).not.toHaveBeenCalled();
        });


        /*
         Verifies that an error from the database step (a conflict, a rejected row) is not
         caught by the service but reaches the route as it is.
         */
        test('_TC387_import_passesImportEadErrorsOn', async () => {
            const error = new Error('db down');
            jest.mocked(importEad).mockRejectedValue(error);

            await expect(service.import(XML)).rejects.toBe(error);
        });

    });



    describe('constructor', () => {

        /*
         Verifies that without a parser and mapper the service makes the real ones: a small
         real EAD3 file is parsed and mapped end to end and previewed.
         */
        test('_TC388_constructor_usesRealParserAndMapperByDefault', () => {
            const realService = new EadImportService(knex);
            const xml =
                '<ead><control><filedesc><titlestmt><titleproper>Plan</titleproper></titlestmt></filedesc></control>' +
                '<archdesc level="fonds"><did><unittitle>Rot</unittitle></did>' +
                '<dsc><c level="file"><did><unittitle>Ärende</unittitle></did></c></dsc></archdesc></ead>';

            const result = realService.preview(xml);

            expect(result).toMatchObject({
                valid: true,
                trees: [{ name: 'Plan', structureType: 'klassificering', nodeCount: 1 }],
                errors: [],
                warnings: [],
            });
        });

    });

});
