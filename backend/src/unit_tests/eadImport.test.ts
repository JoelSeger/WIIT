/**
 Unit tests for the import step of the EAD import (ead/eadImport.ts): norm, findTrees,
 defaultStructureType and importEad.
 importEad talks to knex directly (trx('table').where(...).insert(...)), so the tests use a
 small fake knex instead of a database: knex.transaction runs the callback right away with a
 fake trx, and every trx('table') call works on plain arrays of rows in memory (where,
 whereIn, select, first, insert, update, batchInsert). The tests seed the tables, run the
 import and then look at the rows that were written. Nothing here touches any db.
 Covers the trees found in a file, the structure rows (name, code, external id, conflict),
 the nodes (reference codes, @id, dates, long titles), the node types and their rules, the
 property fields and how values are typed, the relations, the RA-EAD archive and
 arkivbildare, and the transfer_jobs log.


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
import type { EadArchive, EadMetadata, EadNode } from '../ead/ead.types';
import {
    EadImportConflictError,
    defaultStructureType,
    findTrees,
    importEad,
    norm,
    type ImportInput,
} from '../ead/eadImport';


/* setup for the tests */

type Row = Record<string, any>;

interface FakeDb {
    knex: Knex;
    trx: unknown;
    tables: Record<string, Row[]>;
    batchCalls: Array<{ table: string; rows: Row[]; chunkSize: number; trx: unknown }>;
}

/*
 A fake knex that keeps every table as an array of rows. New rows get the next free id of
 their table. insert(..., ['id']) gives back [{ id }] like SQL Server does; with
 idsAsNumbers it gives back [id] like SQLite, so both ways of reading the id are tested.
 */
function makeFakeDb(seed: Record<string, Row[]> = {}, options: { idsAsNumbers?: boolean } = {}): FakeDb {
    const tables: Record<string, Row[]> = {};
    for (const [name, rows] of Object.entries(seed)) tables[name] = rows.map((r) => ({ ...r }));

    const rowsOf = (name: string): Row[] => (tables[name] ??= []);
    const insertRow = (name: string, data: Row): number => {
        const id = Math.max(0, ...rowsOf(name).map((r) => Number(r.id ?? 0))) + 1;
        rowsOf(name).push({ id, ...data });
        return id;
    };

    const query = (name: string) => {
        const filters: Array<(r: Row) => boolean> = [];
        const matching = (): Row[] => rowsOf(name).filter((r) => filters.every((f) => f(r)));
        const builder = {
            where(condition: Row) {
                filters.push((r) => Object.entries(condition).every(([k, v]) => r[k] === v));
                return builder;
            },
            whereIn(column: string, values: unknown[]) {
                filters.push((r) => values.includes(r[column]));
                return builder;
            },
            select: async () => matching().map((r) => ({ ...r })),
            first: async () => {
                const row = matching()[0];
                return row ? { ...row } : undefined;
            },
            insert: async (data: Row) => {
                const id = insertRow(name, data);
                return [options.idsAsNumbers ? id : { id }];
            },
            update: async (data: Row) => {
                const rows = matching();
                rows.forEach((r) => Object.assign(r, data));
                return rows.length;
            },
        };
        return builder;
    };

    const batchCalls: FakeDb['batchCalls'] = [];
    const trx = Object.assign(query, {
        batchInsert: (table: string, rows: Row[], chunkSize: number) => ({
            transacting: async (t: unknown) => {
                batchCalls.push({ table, rows, chunkSize, trx: t });
                rows.forEach((r) => insertRow(table, r));
            },
        }),
        fn: { now: () => 'NOW()' },
    });

    const knex = {
        transaction: jest.fn(async (cb: (t: unknown) => Promise<unknown>) => cb(trx)),
    } as unknown as Knex;

    return { knex, trx, tables, batchCalls };
}

const makeMetadata = (overrides: Partial<EadMetadata> = {}): EadMetadata => ({
    format: 'ead3',
    recordId: 'REC-1',
    titleProper: 'Klassificeringsstruktur',
    edition: '1.0',
    agencyName: 'Malmö universitet',
    countryCode: null,
    languageCode: 'swe',
    scriptCode: null,
    publicationStatus: null,
    eadVersion: 'EAD3',
    ...overrides,
});

/* A plain <c> of level "file", the level of node type 1 in the default seed */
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


const makeRoot = (children: EadNode[], overrides: Partial<EadNode> = {}): EadNode =>
    makeNode({ nodeType: 'ead_root', name: 'Rot', level: 'fonds', children, ...overrides });

const makeInput = (rootNode: EadNode, overrides: Partial<ImportInput> = {}): ImportInput => ({
    metadata: makeMetadata(),
    rootNode,
    ...overrides,
});

const FILE_TYPE: Row = {
    id: 1, code: 'process', structure_type: 'klassificering',
    ead_level: 'file', ead_otherlevel: null, ead_unit_description: null,
};

/*
 Fields that already exist and are linked to one node type. Since migration 013 a field has no
 node type of its own: node_type_properties says which node types use it.
 */
const linkedFields = (nodeTypeId: number, defs: Row[]) => ({
    property_definitions: defs,
    node_type_properties: defs.map((d, i) => ({
        node_type_id: nodeTypeId, property_definition_id: d.id, tab_key: 'allmant', sort_order: i + 1,
    })),
});
const nodeByTitle = (db: FakeDb, title: string): Row => db.tables.nodes!.find((n) => n.title === title)!;
const valuesOf = (db: FakeDb, nodeId: number): Row[] =>
    (db.tables.node_property_values ?? []).filter((v) => v.node_id === nodeId);
const definitionByKey = (db: FakeDb, key: string): Row => db.tables.property_definitions!.find((d) => d.key === key)!;


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('eadImport', () => {

    describe('norm / defaultStructureType', () => {

        /*
         Verifies that norm makes values comparable: accents removed, lower case, trimmed,
         and null / undefined / numbers turned into text.
         */
        test('_TC337_norm_removesAccentsCaseAndSpaces', () => {
            expect(norm('  Verksamhetsområde ')).toBe('verksamhetsomrade');
            expect(norm('ÅÄÖ éü')).toBe('aao eu');
            expect(norm(null)).toBe('');
            expect(norm(undefined)).toBe('');
            expect(norm(42)).toBe('42');
        });


        /*
         Verifies that an RA-EAD file is an arkivschema by default (called arkivforteckning
         before migration 016) and an EAD3 file a klassificeringsstruktur.
         */
        test('_TC338_defaultStructureType_dependsOnFormat', () => {
            expect(defaultStructureType(makeMetadata({ format: 'ra-ead' }))).toBe('arkivschema');
            expect(defaultStructureType(makeMetadata({ format: 'ead3' }))).toBe('klassificering');
        });

    });



    describe('findTrees', () => {

        /*
         Verifies that an RA-EAD file always keeps <archdesc> as the one top node, even when
         it is a fonds that would otherwise be a container.
         */
        test('_TC339_findTrees_raEadKeepsArchdescAsTopNode', () => {
            const root = makeRoot([makeNode({ name: 'Serie' })]);

            const trees = findTrees(root, 'arkivschema', [], 'ra-ead');

            expect(trees).toEqual([{ structureType: 'arkivschema', wrapper: null, topNodes: [root] }]);
        });


        /*
         Verifies Klara's two-tree files: each wrapper (classificationstructure /
         recordkeepingentity, any case) becomes its own tree with its children as top nodes.
         A component next to them is not imported and gets a warning naming its otherlevel,
         or its level when it has no otherlevel.
         */
        test('_TC340_findTrees_splitsKlaraWrappersAndWarnsAboutOthers', () => {
            const klass = makeNode({ name: 'Klass', level: 'otherlevel', otherlevel: 'ClassificationStructure', children: [makeNode()] });
            const forv = makeNode({ name: 'Förv', level: 'otherlevel', otherlevel: 'recordkeepingentity' });
            const loose = makeNode({ name: 'Lös', level: 'otherlevel', otherlevel: 'annat' });
            const looseFile = makeNode({ name: 'Lös fil', level: 'file' });
            const warnings: string[] = [];

            const trees = findTrees(makeRoot([klass, loose, forv, looseFile]), 'klassificering', warnings);

            expect(trees).toEqual([
                { structureType: 'klassificering', wrapper: klass, topNodes: klass.children },
                { structureType: 'forvaring', wrapper: forv, topNodes: [] },
            ]);
            expect(warnings).toEqual([
                '"Lös" (annat) ligger bredvid Klaras träd och importerades inte.',
                '"Lös fil" (file) ligger bredvid Klaras träd och importerades inte.',
            ]);
        });


        /*
         Verifies the one-tree files: a fonds or collection <archdesc>, or one without a
         level, is a container and its children are the top nodes. Any other level makes the
         archdesc itself the top node. The format defaults to EAD3.
         */
        test('_TC341_findTrees_singleTreeContainerOrTopNode', () => {
            const children = [makeNode()];

            for (const level of ['fonds', 'Collection', null]) {
                const [tree] = findTrees(makeRoot(children, { level }), 'forvaring', []);
                expect(tree).toEqual({ structureType: 'forvaring', wrapper: null, topNodes: children });
            }

            const series = makeRoot(children, { level: 'series' });
            expect(findTrees(series, 'klassificering', [])[0]!.topNodes).toEqual([series]);
        });

    });



    describe('importEad - structures', () => {

        /*
         Verifies a normal one-tree EAD3 import from start to end: one transaction, one
         structure with the given name and the file's metadata, the nodes with their parent,
         sort order and reference code, one transfer_jobs row, and the result. The node type
         already exists, so none is created and there are no warnings.
         */
        test('_TC342_importEad_importsSingleTreeEad3File', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });
            const root = makeRoot([
                makeNode({ name: 'Styra', unitid: '1', eadId: 'n1', children: [makeNode({ name: 'Planera', unitid: '1.1' })] }),
                makeNode({ name: 'Stödja', unitid: '2' }),
            ]);

            const result = await importEad(db.knex, makeInput(root, {
                structureName: 'Min struktur', sourceFileName: 'klara.xml', userId: 7,
            }));

            expect(db.knex.transaction).toHaveBeenCalledTimes(1);
            expect(db.tables.structures).toEqual([{
                id: 1, code: 'min_struktur', name: 'Min struktur', structure_type: 'klassificering',
                description: null, valid_from: null, valid_to: null, is_published: false,
                version: '1.0', agency_name: 'Malmö universitet', language_code: 'swe',
                external_id: 'REC-1', created_by: 7, updated_by: 7, archive_creator_id: null,
            }]);

            const styra = nodeByTitle(db, 'Styra');
            expect(styra).toMatchObject({
                structure_id: 1, parent_id: null, node_type_id: 1, reference_code: '1',
                sort_order: 0, is_published: false, external_id: 'n1', created_by: 7,
            });
            expect(nodeByTitle(db, 'Planera')).toMatchObject({ parent_id: styra.id, sort_order: 0, reference_code: '1.1' });
            expect(nodeByTitle(db, 'Stödja')).toMatchObject({ parent_id: null, sort_order: 1 });

            expect(db.tables.transfer_jobs).toEqual([{
                id: 1, direction: 'import', format: 'ead3', structure_id: 1, file_name: 'klara.xml',
                status: 'done', node_count: 3, message: null, finished_at: 'NOW()', created_by: 7,
            }]);
            expect(db.tables.archive_structures).toBeUndefined();

            expect(result).toEqual({
                structures: [{ id: 1, code: 'min_struktur', name: 'Min struktur', structureType: 'klassificering', nodeCount: 3 }],
                relationCount: 0,
                createdNodeTypes: [],
                warnings: [],
            });
        });


        /*
         Verifies the fallbacks when the caller and the file give little: the name falls back
         to the document title and then to "Importerad struktur", the language to 'swe', the
         rest (version, agency, external id, user, file name) to null.
         */
        test('_TC343_importEad_usesFallbacksForMissingMetadata', async () => {
            const withTitle = makeFakeDb({ node_types: [FILE_TYPE] });
            await importEad(withTitle.knex, makeInput(makeRoot([makeNode()]), {
                metadata: makeMetadata({ recordId: null, edition: null, agencyName: null, languageCode: null }),
            }));
            expect(withTitle.tables.structures![0]).toMatchObject({
                name: 'Klassificeringsstruktur', code: 'klassificeringsstruktur', version: null,
                agency_name: null, language_code: 'swe', external_id: null, created_by: null,
            });
            expect(withTitle.tables.transfer_jobs![0]).toMatchObject({ file_name: null, created_by: null });

            const withoutTitle = makeFakeDb({ node_types: [FILE_TYPE] });
            await importEad(withoutTitle.knex, makeInput(makeRoot([]), {
                metadata: makeMetadata({ titleProper: null }),
            }));
            expect(withoutTitle.tables.structures![0]).toMatchObject({ name: 'Importerad struktur', code: 'importerad_struktur' });
        });


        /*
         Verifies that a file whose external id is already used by a structure is stopped
         with an EadImportConflictError naming the old structure, before any node is written.
         */
        test('_TC344_importEad_rejectsAlreadyImportedFile', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                structures: [{ id: 5, code: 'gammal', name: 'Gammal', external_id: 'REC-1' }],
            });

            const run = importEad(db.knex, makeInput(makeRoot([makeNode()]), { structureName: 'Ny' }));

            await expect(run).rejects.toThrow(EadImportConflictError);
            await expect(run).rejects.toThrow(
                '"Ny" är redan importerad som strukturen "Gammal" (id 5). Ta bort den först om den ska importeras om.');
            expect(db.tables.nodes).toBeUndefined();
        });


        /*
         Verifies that a structure code that is already taken (compared with norm) gets the
         next free _2, _3 … suffix.
         */
        test('_TC345_importEad_makesStructureCodeUnique', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                structures: [
                    { id: 1, code: 'Min_Struktur', name: 'A', external_id: null },
                    { id: 2, code: 'min_struktur_2', name: 'B', external_id: null },
                ],
            });

            const result = await importEad(db.knex, makeInput(makeRoot([]), { structureName: 'Min struktur' }));

            expect(result.structures[0]!.code).toBe('min_struktur_3');
        });


        /*
         Verifies Klara's two-tree file: each wrapper becomes a structure with its own type,
         name, code (name + unitid), description, dates, published flag, version and external
         id. The caller's structureName is ignored when there are two trees. The warning about
         a component next to the wrappers reaches the result and both transfer_jobs rows.
         */
        test('_TC346_importEad_importsKlaraWrappersAsSeparateStructures', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE, { ...FILE_TYPE, id: 2, code: 'hylla', structure_type: 'forvaring' }],
            });
            const klass = makeNode({
                name: 'Klassificeringsstruktur', level: 'otherlevel', otherlevel: 'classificationstructure',
                eadId: 'ks-1', unitid: 'KS', unitidLabel: '2.0', scopeContent: 'Beskrivning',
                validFrom: '2026-01-01', validTo: '2026-12-31', audience: 'external',
                children: [makeNode({ name: 'A' })],
            });
            const forv = makeNode({
                name: 'Förvaring', level: 'otherlevel', otherlevel: 'recordkeepingentity', validFrom: '2026',
                children: [makeNode({ name: 'Hylla' })],
            });

            const result = await importEad(db.knex, makeInput(
                makeRoot([klass, forv, makeNode({ name: 'Lös nod' })]),
                { structureName: 'Ignoreras' },
            ));

            expect(db.tables.structures).toEqual([
                expect.objectContaining({
                    code: 'klassificeringsstruktur_ks', name: 'Klassificeringsstruktur', structure_type: 'klassificering',
                    description: 'Beskrivning', valid_from: '2026-01-01', valid_to: '2026-12-31',
                    is_published: true, version: '2.0', external_id: 'ks-1',
                }),
                expect.objectContaining({
                    code: 'forvaring', name: 'Förvaring', structure_type: 'forvaring',
                    description: null, valid_from: null, is_published: false, version: '1.0', external_id: 'REC-1',
                }),
            ]);
            expect(nodeByTitle(db, 'Hylla')).toMatchObject({ structure_id: 2, node_type_id: 2 });

            const warning = '"Lös nod" (file) ligger bredvid Klaras träd och importerades inte.';
            expect(result.warnings).toEqual([warning]);
            expect(db.tables.transfer_jobs!.map((j) => j.message)).toEqual([warning, warning]);
            expect(result.structures.map((s) => s.nodeCount)).toEqual([1, 1]);
        });


        /*
         Verifies that it works the same when the database gives back plain numbers as
         inserted ids (SQLite) instead of { id } objects (SQL Server).
         */
        test('_TC347_importEad_readsInsertedIdsGivenAsNumbers', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] }, { idsAsNumbers: true });

            const result = await importEad(db.knex, makeInput(makeRoot([
                makeNode({ name: 'Förälder', children: [makeNode({ name: 'Barn' })] }),
            ])));

            expect(result.structures[0]!.id).toBe(1);
            expect(nodeByTitle(db, 'Barn').parent_id).toBe(nodeByTitle(db, 'Förälder').id);
        });

    });



    describe('importEad - node types', () => {

        /*
         Verifies that a structural unit is matched on its unit description (compared with
         norm), so an existing type is reused and nothing is created.
         */
        test('_TC348_importEad_matchesStructuralUnitByDescription', async () => {
            const db = makeFakeDb({
                node_types: [{
                    id: 3, code: 'verksamhetsomrade', structure_type: 'klassificering',
                    ead_level: 'otherlevel', ead_otherlevel: 'StructuralUnit', ead_unit_description: 'Verksamhetsområde',
                }],
            });

            const result = await importEad(db.knex, makeInput(makeRoot([makeNode({
                level: 'otherlevel', otherlevel: 'structuralunit', structuralUnitDescription: 'verksamhetsomrade',
            })])));

            expect(db.tables.nodes![0]!.node_type_id).toBe(3);
            expect(result.createdNodeTypes).toEqual([]);
            expect(db.tables.node_types).toHaveLength(1);
        });


        /*
         Verifies that an unknown type is created instead of stopping the import, with a
         name from (in this order) the unit description, the Swedish type names, or the level
         in the file. A non-standard @level (volym) is stored as otherlevel, a missing @level
         counts as otherlevel, a type is only created once, and the warning lists all new types.
         */
        test('_TC349_importEad_createsUnknownNodeTypes', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });

            const result = await importEad(db.knex, makeInput(makeRoot([
                makeNode({ name: 'A', level: 'otherlevel', otherlevel: 'structuralunit', structuralUnitDescription: 'Processgrupp' }),
                makeNode({ name: 'B', level: 'series' }),
                makeNode({ name: 'C', level: 'volym' }),
                makeNode({ name: 'D', level: null, otherlevel: 'Mapp' }),
                makeNode({ name: 'E', level: 'series' }),
            ])));

            expect(db.tables.node_types!.slice(1)).toEqual([
                { id: 2, code: 'processgrupp', name: 'Processgrupp', structure_type: 'klassificering', ead_level: 'otherlevel', ead_otherlevel: 'structuralunit', ead_unit_description: 'Processgrupp', can_be_root: true },
                { id: 3, code: 'serie', name: 'Serie', structure_type: 'klassificering', ead_level: 'series', ead_otherlevel: null, ead_unit_description: null, can_be_root: true },
                { id: 4, code: 'volym', name: 'Volym', structure_type: 'klassificering', ead_level: 'otherlevel', ead_otherlevel: 'volym', ead_unit_description: null, can_be_root: true },
                { id: 5, code: 'mapp', name: 'Mapp', structure_type: 'klassificering', ead_level: 'otherlevel', ead_otherlevel: 'Mapp', ead_unit_description: null, can_be_root: true },
            ]);
            expect(nodeByTitle(db, 'E').node_type_id).toBe(3);
            expect(result.createdNodeTypes).toEqual([
                'Processgrupp (klassificering)', 'Serie (klassificering)', 'Volym (klassificering)', 'Mapp (klassificering)',
            ]);
            expect(result.warnings).toEqual([
                'Nya nodtyper skapades: Processgrupp (klassificering), Serie (klassificering), Volym (klassificering), Mapp (klassificering). Kontrollera namn och regler i administrationen.',
            ]);
        });


        /*
         Verifies that the code of a new type does not clash with an existing one (in any
         structure type): "serie" is taken, so the new one becomes "serie_2". A name without
         letters or digits gets the code "typ".
         */
        test('_TC350_importEad_makesNodeTypeCodeUnique', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE, { ...FILE_TYPE, id: 2, code: 'Serie', structure_type: 'arkivschema', ead_level: 'series' }],
            });

            await importEad(db.knex, makeInput(makeRoot([
                makeNode({ name: 'S', level: 'series' }),
                makeNode({ name: 'X', level: 'otherlevel', otherlevel: '???' }),
            ])));

            expect(db.tables.node_types!.slice(2).map((t) => t.code)).toEqual(['serie_2', 'typ']);
        });


        /*
         Verifies that level="otherlevel" without @otherlevel stops the import with an error
         naming the node.
         */
        test('_TC351_importEad_rejectsOtherlevelWithoutOtherlevel', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });

            await expect(importEad(db.knex, makeInput(makeRoot([
                makeNode({ name: 'Trasig', level: 'otherlevel', otherlevel: null }),
            ])))).rejects.toThrow('"Trasig" har level="otherlevel" men saknar @otherlevel.');
        });


        /*
         Verifies the rules for new types: every parent/child pair in the file where one of
         the two types is new becomes a node_type_rules row (only once, and not when it is
         already there). Pairs of two old types are left alone. Only new types used as a top
         node get can_be_root.
         */
        test('_TC352_importEad_addsRulesAndCanBeRootForNewTypes', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE, { ...FILE_TYPE, id: 2, code: 'annan' }],
                node_type_rules: [{ parent_type_id: 3, child_type_id: 1 }],
            });

            await importEad(db.knex, makeInput(makeRoot([
                makeNode({
                    name: 'Serie', level: 'series',
                    children: [
                        makeNode({ name: 'Fil 1', children: [makeNode({ name: 'Fil 1a' })] }),
                        makeNode({ name: 'Fil 2' }),
                        makeNode({ name: 'Volym', level: 'volym' }),
                    ],
                }),
            ])));

            expect(db.tables.node_type_rules!.map((r) => [r.parent_type_id, r.child_type_id])).toEqual([[3, 1], [3, 4]]);
            expect(db.tables.node_types!.find((t) => t.id === 3)!.can_be_root).toBe(true);
            expect(db.tables.node_types!.find((t) => t.id === 4)!.can_be_root).toBeUndefined();
            expect(db.tables.node_types!.find((t) => t.id === 1)!.can_be_root).toBeUndefined();
        });


        /*
         Verifies that when no type is created, no rules are written and no type is changed.
         */
        test('_TC353_importEad_leavesRulesAloneWithoutNewTypes', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });

            await importEad(db.knex, makeInput(makeRoot([makeNode({ children: [makeNode()] })])));

            expect(db.tables.node_type_rules).toBeUndefined();
            expect(db.tables.node_types![0]!.can_be_root).toBeUndefined();
        });

    });



    describe('importEad - nodes', () => {

        /*
         Verifies that a reference code that is repeated among siblings (compared after trim
         and norm), or that is longer than 100 characters, is not stored as reference code
         but as the field Annan beteckning, with a warning. The same code under another
         parent is fine.
         */
        test('_TC354_importEad_keepsRepeatedOrLongCodeAsField', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });
            const long = 'X'.repeat(101);

            const result = await importEad(db.knex, makeInput(makeRoot([
                makeNode({ name: 'A', unitid: 'K1', children: [makeNode({ name: 'A1', unitid: 'K1' })] }),
                makeNode({ name: 'B', unitid: ' k1 ' }),
                makeNode({ name: 'C', unitid: long }),
            ])));

            expect(nodeByTitle(db, 'A').reference_code).toBe('K1');
            expect(nodeByTitle(db, 'A1').reference_code).toBe('K1');
            expect(nodeByTitle(db, 'B').reference_code).toBeNull();
            expect(nodeByTitle(db, 'C').reference_code).toBeNull();

            const def = definitionByKey(db, 'annan_beteckning');
            expect(def).toMatchObject({ label: 'Annan beteckning', ead_element: 'did/unitid', data_type: 'text', is_repeatable: true });
            expect(valuesOf(db, nodeByTitle(db, 'B').id)).toEqual([expect.objectContaining({ property_definition_id: def.id, value_text: 'k1' })]);
            expect(valuesOf(db, nodeByTitle(db, 'C').id)[0]!.value_text).toBe(long);
            expect(result.warnings).toEqual([
                '"B": beteckningen "k1" finns redan på samma nivå (eller är för lång) – sparad som Annan beteckning.',
                `"C": beteckningen "${long}" finns redan på samma nivå (eller är för lång) – sparad som Annan beteckning.`,
            ]);
        });


        /*
         Verifies that an @id used twice in one structure is only stored on the first node;
         the second gets external_id null and a warning.
         */
        test('_TC355_importEad_dropsRepeatedEadId', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });

            const result = await importEad(db.knex, makeInput(makeRoot([
                makeNode({ name: 'A', eadId: 'x' }),
                makeNode({ name: 'B', eadId: 'x' }),
            ])));

            expect(nodeByTitle(db, 'A').external_id).toBe('x');
            expect(nodeByTitle(db, 'B').external_id).toBeNull();
            expect(result.warnings).toEqual(['"B": @id "x" förekommer flera gånger – bara den första sparades.']);
        });


        /*
         Verifies the dates: an end date before the start date is dropped with a warning,
         and a date that is not YYYY-MM-DD is stored as null.
         */
        test('_TC356_importEad_checksNodeDates', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });

            const result = await importEad(db.knex, makeInput(makeRoot([
                makeNode({ name: 'Bakvänd', validFrom: '2026-05-01', validTo: '2026-01-01' }),
                makeNode({ name: 'Ofullständig', validFrom: '2026', validTo: '2026-12-31' }),
            ])));

            expect(nodeByTitle(db, 'Bakvänd')).toMatchObject({ valid_from: '2026-05-01', valid_to: null });
            expect(nodeByTitle(db, 'Ofullständig')).toMatchObject({ valid_from: null, valid_to: '2026-12-31' });
            expect(result.warnings).toEqual(['"Bakvänd": slutdatum 2026-01-01 före startdatum 2026-05-01 – slutdatum sparades inte.']);
        });


        /*
         Verifies that a title longer than 500 characters is cut to 500 with a warning that
         shows its first 60 characters.
         */
        test('_TC357_importEad_shortensLongTitles', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });
            const title = 'T'.repeat(501);

            const result = await importEad(db.knex, makeInput(makeRoot([makeNode({ name: title })])));

            expect(db.tables.nodes![0]!.title).toHaveLength(500);
            expect(result.warnings).toEqual([`"${'T'.repeat(60)}…": titeln är längre än 500 tecken och kortades.`]);
        });


        /*
         Verifies the rest of the node row: audience "External" (any case) publishes it, the
         scopecontent is the description, and the source timestamp and user are kept (the
         user cut to 255 characters).
         */
        test('_TC358_importEad_storesPublishedFlagDescriptionAndSource', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });
            const modifiedAt = new Date('2026-03-01T10:00:00Z');

            await importEad(db.knex, makeInput(makeRoot([makeNode({
                audience: 'External', scopeContent: 'Beskrivning', modifiedAt, modifiedBy: 'u'.repeat(300),
            })])));

            const node = db.tables.nodes![0]!;
            expect(node).toMatchObject({ is_published: true, description: 'Beskrivning', source_updated_at: modifiedAt });
            expect(node.source_updated_by).toHaveLength(255);
        });

    });



    describe('importEad - fields and values', () => {

        /*
         Verifies how a field is found: first by ead_element (appraisal → the archivist's
         "gallring"), then by key compared with norm (accessrestrict → "Sekretess"). Values
         go into those fields and no new field is created for them.
         */
        test('_TC359_importEad_reusesFieldsByEadElementThenKey', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                ...linkedFields(1, [
                    { id: 10, key: 'gallring', label: 'Gallring', data_type: 'longtext', ead_element: 'appraisal', is_repeatable: false },
                    { id: 11, key: 'Sekretess', label: 'Sekretess', data_type: 'longtext', ead_element: null, is_repeatable: false },
                ]),
            });

            await importEad(db.knex, makeInput(makeRoot([makeNode({ appraisal: 'Bevaras', accessRestrict: 'OSL 21:7' })]), { userId: 7 }));

            expect(db.tables.property_definitions).toHaveLength(2);
            expect(db.tables.node_property_values).toEqual([
                expect.objectContaining({ node_id: 1, property_definition_id: 10, value_text: 'Bevaras', value_order: 0, updated_by: 7 }),
                expect.objectContaining({ node_id: 1, property_definition_id: 11, value_text: 'OSL 21:7', value_order: 0, updated_by: 7 }),
            ]);
        });


        /*
         Verifies that a missing field is created with the spec's key, label, element, type and
         public flag, and linked to the node type in node_type_properties, sorted after the
         archivist's fields (100 + number of fields already linked to that type, here 1, so
         101 and 102). The unitid label gets its own field. Fields linked to another node type
         do not count.
         */
        test('_TC360_importEad_createsMissingFields', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                property_definitions: [
                    { id: 1, key: 'egen', label: 'Eget', data_type: 'text', ead_element: null, is_repeatable: false },
                    { id: 2, key: 'annan_typ', label: 'Annan', data_type: 'text', ead_element: null, is_repeatable: false },
                ],
                node_type_properties: [
                    { node_type_id: 1, property_definition_id: 1, tab_key: 'allmant', sort_order: 1 },
                    { node_type_id: 99, property_definition_id: 2, tab_key: 'allmant', sort_order: 1 },
                ],
            });

            await importEad(db.knex, makeInput(makeRoot([makeNode({ description: 'Kort', unitidLabel: 'Kod' })])));

            expect(definitionByKey(db, 'abstract')).toEqual({
                id: 3, key: 'abstract', label: 'Sammanfattning', data_type: 'longtext',
                ead_element: 'did/abstract', is_public: true, is_repeatable: false,
            });
            const label = definitionByKey(db, 'beteckning_etikett');
            expect(label).toMatchObject({ label: 'Etikett för beteckning', ead_element: null });
            expect(db.tables.node_type_properties!.slice(2)).toEqual([
                expect.objectContaining({ node_type_id: 1, property_definition_id: 3, tab_key: 'allmant', sort_order: 101 }),
                expect.objectContaining({ node_type_id: 1, property_definition_id: label.id, tab_key: 'allmant', sort_order: 102 }),
            ]);
            expect(valuesOf(db, 1).map((v) => v.value_text)).toEqual(['Kort', 'Kod']);
        });


        /*
         Verifies several values of one field on one node: an existing field that is not
         repeatable is changed to repeatable, a new field is created as repeatable even when
         the spec is not, and value_order counts 0, 1 … in file order.
         */
        test('_TC361_importEad_handlesRepeatedValuesOfOneField', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                ...linkedFields(1, [
                    { id: 12, key: 'placering', label: 'Placering', data_type: 'text', ead_element: 'did/physloc', is_repeatable: false },
                ]),
            });

            await importEad(db.knex, makeInput(makeRoot([makeNode({
                properties: [
                    { element: 'physloc', localtype: null, label: null, value: 'Hylla 1' },
                    { element: 'physloc', localtype: null, label: null, value: 'Hylla 2' },
                    { element: 'unitdate', localtype: null, label: null, value: '1998' },
                    { element: 'unitdate', localtype: null, label: null, value: '1999' },
                ],
            })])));

            expect(definitionByKey(db, 'placering').is_repeatable).toBe(true);
            expect(definitionByKey(db, 'tid').is_repeatable).toBe(true);
            expect(valuesOf(db, 1).map((v) => [v.property_definition_id, v.value_text, v.value_order])).toEqual([
                [12, 'Hylla 1', 0], [12, 'Hylla 2', 1],
                [13, '1998', 0], [13, '1999', 1],
            ]);
        });


        /*
         Verifies which field each mapper property lands in: an <odd> with localtype uses it as
         key (slugged), with its label or else the localtype as label; an <odd> without
         localtype is "ovrigt" / "Övrigt"; an unknown element gets a text field named after
         it; and a property without value is skipped.
         */
        test('_TC362_importEad_picksFieldForEachProperty', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });

            await importEad(db.knex, makeInput(makeRoot([makeNode({
                properties: [
                    { element: 'odd', localtype: 'Min Nyckel', label: null, value: 'a' },
                    { element: 'odd', localtype: 'diarienr', label: 'Diarienummer', value: 'b' },
                    { element: 'odd', localtype: null, label: null, value: 'c' },
                    { element: 'Konstig Sak', localtype: null, label: null, value: 'd' },
                    { element: 'relation', localtype: null, label: null, value: null },
                ],
            })])));

            expect(db.tables.property_definitions!.map((d) => [d.key, d.label, d.data_type, d.ead_element])).toEqual([
                ['min_nyckel', 'Min Nyckel', 'longtext', null],
                ['diarienr', 'Diarienummer', 'longtext', null],
                ['ovrigt', 'Övrigt', 'longtext', null],
                ['konstig_sak', 'Konstig Sak', 'text', null],
            ]);
            expect(valuesOf(db, 1).map((v) => v.value_text)).toEqual(['a', 'b', 'c', 'd']);
        });


        /*
         Verifies ja/nej fields: the yes and no words become value_boolean; anything else is
         kept as text with a warning naming the node and the field.
         */
        test('_TC363_importEad_convertsBooleanValues', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                ...linkedFields(1, [
                    { id: 1, key: 'arkiverad', label: 'Arkiverad', data_type: 'boolean', ead_element: null, is_repeatable: true },
                ]),
            });
            const values = ['Ja', 'yes', 'TRUE', '1', 'x', 'nej', 'No', 'false', '0', 'kanske'];

            const result = await importEad(db.knex, makeInput(makeRoot([makeNode({
                properties: values.map((value) => ({ element: 'odd', localtype: 'arkiverad', label: null, value })),
            })])));

            expect(valuesOf(db, 1).map((v) => v.value_boolean ?? v.value_text)).toEqual([
                true, true, true, true, true, false, false, false, false, 'kanske',
            ]);
            expect(result.warnings).toEqual(['nod 1, fält "Arkiverad": "kanske" är inte ja/nej – sparad som text, syns inte i fältet.']);
        });


        /*
         Verifies date and number fields: a date keeps only its YYYY-MM-DD part, a number may
         use a comma and spaces; values that do not fit are kept as text with a warning.
         */
        test('_TC364_importEad_convertsDateAndNumberValues', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                ...linkedFields(1, [
                    { id: 1, key: 'beslutad', label: 'Beslutad', data_type: 'date', ead_element: null, is_repeatable: true },
                    { id: 2, key: 'antal', label: 'Antal', data_type: 'number', ead_element: null, is_repeatable: true },
                ]),
            });
            const odd = (localtype: string, value: string) => ({ element: 'odd', localtype, label: null, value });

            const result = await importEad(db.knex, makeInput(makeRoot([makeNode({
                properties: [
                    odd('beslutad', ' 2026-03-04T10:00:00'), odd('beslutad', 'mars'),
                    odd('antal', '1 234,5'), odd('antal', 'många'),
                ],
            })])));


            const stored = valuesOf(db, 1).sort((a, b) =>
                a.property_definition_id - b.property_definition_id || a.value_order - b.value_order);
            expect(stored.map((v) => v.value_date ?? v.value_number ?? v.value_text)).toEqual([
                '2026-03-04', 'mars', 1234.5, 'många',
            ]);
            expect(result.warnings).toEqual([
                'nod 1, fält "Beslutad": "mars" är inget datum (ÅÅÅÅ-MM-DD) – sparad som text, syns inte i fältet.',
                'nod 1, fält "Antal": "många" är inget tal – sparad som text, syns inte i fältet.',
            ]);
        });


        /*
         Verifies listruta fields: a value that matches an active option (case and accents
         ignored) is stored with the list's spelling; one that does not match is stored
         anyway with a warning listing the active options (an inactive option does not
         count). A list field without options takes any value without warning.
         */
        test('_TC365_importEad_checksEnumValuesAgainstOptions', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                ...linkedFields(1, [
                    { id: 1, key: 'frekvens', label: 'Frekvens', data_type: 'enum', ead_element: null, is_repeatable: true },
                    { id: 2, key: 'tom_lista', label: 'Tom lista', data_type: 'enum', ead_element: null, is_repeatable: true },
                ]),
                property_options: [
                    { property_definition_id: 1, value: 'Ja, alltid', is_active: true },
                    { property_definition_id: 1, value: 'Aldrig', is_active: true },
                    { property_definition_id: 1, value: 'Ibland', is_active: false },
                ],
            });
            const odd = (localtype: string, value: string) => ({ element: 'odd', localtype, label: null, value });

            const result = await importEad(db.knex, makeInput(makeRoot([makeNode({
                properties: [odd('frekvens', 'JA, ALLTID'), odd('frekvens', 'Ibland'), odd('tom_lista', 'Vad som helst')],
            })])));

            expect(valuesOf(db, 1).map((v) => v.value_text)).toEqual(['Ja, alltid', 'Ibland', 'Vad som helst']);
            expect(result.warnings).toEqual(['nod 1, fält "Frekvens": "Ibland" finns inte i listrutan (Ja, alltid / Aldrig) – sparad ändå.']);
        });


        /*
         Verifies the batch insert of the values: rows are grouped by which value column they
         use (a batch needs the same columns in every row), each group is one batchInsert of
         100 rows at a time, run in the import's transaction.
         */
        test('_TC366_importEad_batchInsertsValuesGroupedByColumns', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                ...linkedFields(1, [
                    { id: 1, key: 'arkiverad', label: 'Arkiverad', data_type: 'boolean', ead_element: null, is_repeatable: true },
                ]),
            });

            await importEad(db.knex, makeInput(makeRoot([
                makeNode({ appraisal: 'Text 1', properties: [{ element: 'odd', localtype: 'arkiverad', label: null, value: 'ja' }] }),
                makeNode({ appraisal: 'Text 2' }),
            ])));

            const valueBatches = db.batchCalls.filter((c) => c.table === 'node_property_values');
            expect(valueBatches.map((c) => c.rows.length)).toEqual([2, 1]);
            expect(valueBatches.every((c) => c.chunkSize === 100)).toBe(true);
            expect(valueBatches[0]!.rows.every((r) => 'value_text' in r)).toBe(true);
            expect(valueBatches[1]!.rows[0]).toHaveProperty('value_boolean', true);
            expect(valueBatches.every((c) => c.trx === db.trx)).toBe(true);
        });


        /*
         Verifies that fields are shared between node types (migration 013): when the node's
         type has no matching field, an existing field with the same key is reused if its type
         fits (text and longtext count as the same), and it is linked to the node type instead
         of a new field being created.
         */
        test('_TC409_importEad_reusesSharedFieldOfAnotherNodeType', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                property_definitions: [
                    { id: 20, key: 'anteckning', label: 'Anteckning', data_type: 'text', ead_element: null, is_repeatable: false },
                ],
                node_type_properties: [
                    { node_type_id: 99, property_definition_id: 20, tab_key: 'allmant', sort_order: 1 },
                ],
            });

            await importEad(db.knex, makeInput(makeRoot([makeNode({
                properties: [{ element: 'odd', localtype: 'anteckning', label: null, value: 'En rad' }],
            })])));

            expect(db.tables.property_definitions).toHaveLength(1);
            expect(db.tables.node_type_properties).toContainEqual(
                expect.objectContaining({ node_type_id: 1, property_definition_id: 20, tab_key: 'allmant', sort_order: 100 }),
            );
            expect(valuesOf(db, 1)).toEqual([expect.objectContaining({ property_definition_id: 20, value_text: 'En rad' })]);
        });


        /*
         Verifies what happens when the key is already used by a field of another kind (here a
         number field "antal"): a new field is created, and its key gets the node type's code
         added ("antal_process"). That key is taken too, so it gets a number ("antal_process_2").
         */
        test('_TC410_importEad_makesKeyUniqueWhenTakenByOtherKindOfField', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                property_definitions: [
                    { id: 30, key: 'antal', label: 'Antal', data_type: 'number', ead_element: null, is_repeatable: false },
                    { id: 31, key: 'antal_process', label: 'Antal', data_type: 'number', ead_element: null, is_repeatable: false },
                ],
                node_type_properties: [
                    { node_type_id: 99, property_definition_id: 30, tab_key: 'allmant', sort_order: 1 },
                    { node_type_id: 99, property_definition_id: 31, tab_key: 'allmant', sort_order: 2 },
                ],
            });

            await importEad(db.knex, makeInput(makeRoot([makeNode({
                properties: [{ element: 'odd', localtype: 'antal', label: null, value: 'tre stycken' }],
            })])));

            const created = definitionByKey(db, 'antal_process_2');
            expect(created).toMatchObject({ label: 'antal', data_type: 'longtext' });
            expect(valuesOf(db, 1)).toEqual([expect.objectContaining({ property_definition_id: created.id, value_text: 'tre stycken' })]);
        });


        /*
         Verifies whole-number fields (data type 'integer', new in migration 013): spaces are
         allowed ("1 200" becomes 1200), but a value that is not a whole number is kept as
         text with a warning.
         */
        test('_TC411_importEad_convertsIntegerValues', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                ...linkedFields(1, [
                    { id: 1, key: 'antal', label: 'Antal', data_type: 'integer', ead_element: null, is_repeatable: true },
                ]),
            });
            const odd = (value: string) => ({ element: 'odd', localtype: 'antal', label: null, value });

            const result = await importEad(db.knex, makeInput(makeRoot([makeNode({
                properties: [odd('1 200'), odd('3,5')],
            })])));

            const stored = valuesOf(db, 1).sort((a, b) => a.value_order - b.value_order);
            expect(stored.map((v) => v.value_number ?? v.value_text)).toEqual([1200, '3,5']);
            expect(result.warnings).toEqual(['nod 1, fält "Antal": "3,5" är inget heltal – sparad som text, syns inte i fältet.']);
        });

    });



    describe('importEad - relations', () => {

        /*
         Verifies references inside the file: the relation type "relaterad_till" is created
         when it is missing, one node_relations row is written per from/to pair, a repeated
         pair and a reference to the node itself are skipped, and a ref without target is ignored.
         */
        test('_TC367_importEad_createsRelationsWithinFile', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });

            const result = await importEad(db.knex, makeInput(makeRoot([
                makeNode({
                    name: 'A', eadId: 'a',
                    refs: [
                        { targetEadId: 'b', label: 'B', linkRole: null },
                        { targetEadId: 'b', label: null, linkRole: null },
                        { targetEadId: 'a', label: null, linkRole: null },
                        { targetEadId: null, label: 'Ingen', linkRole: null },
                    ],
                }),
                makeNode({ name: 'B', eadId: 'b' }),
            ]), { userId: 7 }));

            expect(db.tables.relation_types).toEqual([{
                id: 1, code: 'relaterad_till', name: 'relaterad till', inverse_name: 'relaterad från', ead_element: 'relatedmaterial',
            }]);
            expect(db.tables.node_relations).toEqual([{
                id: 1, relation_type_id: 1, from_node_id: nodeByTitle(db, 'A').id, to_node_id: nodeByTitle(db, 'B').id, created_by: 7,
            }]);
            expect(result.relationCount).toBe(1);
            expect(result.warnings).toEqual([]);
        });


        /*
         Verifies references outside the file: an existing relation type is reused, a target
         that matches exactly one node from an earlier import is linked, while a target that
         matches two nodes or none is kept as the field "Olöst EAD-referens" (with its label
         when it has one, value_order counting up) and a warning.
         */
        test('_TC368_importEad_resolvesEarlierNodesOrKeepsUnresolvedRefs', async () => {
            const db = makeFakeDb({
                node_types: [FILE_TYPE],
                relation_types: [{ id: 9, code: 'relaterad_till' }],
                nodes: [
                    { id: 500, external_id: 'gammal', node_type_id: 1 },
                    { id: 501, external_id: 'dubbel', node_type_id: 1 },
                    { id: 502, external_id: 'dubbel', node_type_id: 1 },
                ],
            });

            const result = await importEad(db.knex, makeInput(makeRoot([makeNode({
                name: 'A',
                refs: [
                    { targetEadId: 'gammal', label: null, linkRole: null },
                    { targetEadId: 'dubbel', label: null, linkRole: null },
                    { targetEadId: 'saknas', label: 'Saknad', linkRole: null },
                ],
            })])));

            const a = nodeByTitle(db, 'A');
            expect(db.tables.relation_types).toHaveLength(1);
            expect(db.tables.node_relations).toEqual([expect.objectContaining({ relation_type_id: 9, from_node_id: a.id, to_node_id: 500 })]);
            expect(result.relationCount).toBe(1);

            const def = definitionByKey(db, 'ead_referens');
            expect(def).toMatchObject({ label: 'Olöst EAD-referens', is_public: false, is_repeatable: true });
            expect(valuesOf(db, a.id).map((v) => [v.property_definition_id, v.value_text, v.value_order])).toEqual([
                [def.id, 'dubbel', 0], [def.id, 'saknas (Saknad)', 1],
            ]);
            expect(result.warnings).toEqual(['2 referens(er) pekar på noder som inte finns – sparade som "Olöst EAD-referens".']);
        });


        /*
         Verifies that without any references the relation tables are not touched.
         */
        test('_TC369_importEad_skipsRelationsWithoutRefs', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });

            const result = await importEad(db.knex, makeInput(makeRoot([makeNode()])));

            expect(db.tables.relation_types).toBeUndefined();
            expect(db.tables.node_relations).toBeUndefined();
            expect(result.relationCount).toBe(0);
        });

    });



    describe('importEad - RA-EAD archive', () => {

        const RA_TYPES: Row[] = [
            { id: 20, code: 'arkiv', structure_type: 'arkivschema', ead_level: 'fonds', ead_otherlevel: null, ead_unit_description: null },
            { id: 21, code: 'serie', structure_type: 'arkivschema', ead_level: 'series', ead_otherlevel: null, ead_unit_description: null },
        ];

        const makeArchive = (overrides: Partial<EadArchive> = {}): EadArchive => ({
            name: 'Gemensam förvaltning',
            creatorName: 'Malmö högskola 1998–2015',
            creatorExternalId: '/5',
            description: 'Historik',
            ...overrides,
        });

        const raInput = (overrides: Partial<ImportInput> = {}): ImportInput => ({
            metadata: makeMetadata({ format: 'ra-ead', recordId: '5', titleProper: 'Arkivförteckning' }),
            rootNode: makeRoot([makeNode({ name: 'Serie F1', level: 'series' })], { name: 'Gemensam förvaltning' }),
            archive: makeArchive(),
            userId: 7,
            ...overrides,
        });


        /*
         Verifies a first RA-EAD import: the archdesc is the top node of an arkivschema
         (named after the document title), a new arkivbildare and a new archive are created
         and linked to the structure, the external id is built from eadid and structure name,
         and transfer_jobs says ra-ead.
         */
        test('_TC370_importEad_raEadCreatesCreatorAndArchive', async () => {
            const db = makeFakeDb({ node_types: RA_TYPES });

            const result = await importEad(db.knex, raInput());

            expect(db.tables.structures![0]).toMatchObject({
                structure_type: 'arkivschema', name: 'Arkivförteckning', external_id: 'ra-ead:5:arkivforteckning',
            });
            expect(nodeByTitle(db, 'Gemensam förvaltning')).toMatchObject({ parent_id: null, node_type_id: 20 });
            expect(nodeByTitle(db, 'Serie F1')).toMatchObject({ node_type_id: 21 });

            expect(db.tables.archive_creators).toEqual([{
                id: 1, name: 'Malmö högskola 1998–2015', creator_type: 'corporate', external_id: '/5', created_by: 7, updated_by: 7,
            }]);
            expect(db.tables.archives).toEqual([{
                id: 1, archive_creator_id: 1, name: 'Gemensam förvaltning', description: 'Historik',
                external_id: '5', created_by: 7, updated_by: 7,
            }]);
            expect(db.tables.archive_structures).toEqual([{ id: 1, archive_id: 1, structure_id: 1, created_by: 7 }]);
            expect(db.tables.transfer_jobs![0]!.format).toBe('ra-ead');
            expect(result.archive).toEqual({
                id: 1, name: 'Gemensam förvaltning', created: true,
                creatorId: 1, creatorName: 'Malmö högskola 1998–2015', creatorCreated: true,
            });
        });


        /*
         Verifies a second file of the same arkivbildare: the creator is found by its
         @authfilenumber even with another name, and the archive is found by name under that
         creator (case and accents ignored), so nothing new is created.
         */
        test('_TC371_importEad_raEadReusesCreatorByExternalIdAndArchiveByName', async () => {
            const db = makeFakeDb({
                node_types: RA_TYPES,
                archive_creators: [{ id: 40, name: 'Annat namn', external_id: '/5' }],
                archives: [
                    { id: 49, archive_creator_id: 41, name: 'Gemensam förvaltning' },
                    { id: 50, archive_creator_id: 40, name: 'GEMENSAM FORVALTNING' },
                ],
            });

            const result = await importEad(db.knex, raInput());

            expect(db.tables.archive_creators).toHaveLength(1);
            expect(db.tables.archives).toHaveLength(2);
            expect(db.tables.archive_structures![0]!.archive_id).toBe(50);
            expect(result.archive).toEqual({
                id: 50, name: 'GEMENSAM FORVALTNING', created: false,
                creatorId: 40, creatorName: 'Annat namn', creatorCreated: false,
            });
        });


        /*
         Verifies that a creator found by name (an en dash and a hyphen count as the same)
         that has no external id yet gets the one from the file, so the next file matches on it.
         */
        test('_TC372_importEad_raEadStoresExternalIdOnCreatorFoundByName', async () => {
            const db = makeFakeDb({
                node_types: RA_TYPES,
                archive_creators: [{ id: 40, name: 'malmö högskola 1998-2015', external_id: null }],
            });

            const result = await importEad(db.knex, raInput());

            expect(db.tables.archive_creators).toEqual([{ id: 40, name: 'malmö högskola 1998-2015', external_id: '/5' }]);
            expect(result.archive).toMatchObject({ creatorId: 40, creatorCreated: false, created: true });
        });


        /*
         Verifies the fallbacks: without arkivbildare in the file the archive name is used as
         creator name, a missing @authfilenumber and eadid give null external ids (and do not
         overwrite a creator found by name), and the structure's external id is "ra-ead::name".
         */
        test('_TC373_importEad_raEadFallbacksWithoutCreatorOrRecordId', async () => {
            const db = makeFakeDb({
                node_types: RA_TYPES,
                archive_creators: [{ id: 40, name: 'Gemensam förvaltning', external_id: 'behålls' }],
            });

            await importEad(db.knex, raInput({
                metadata: makeMetadata({ format: 'ra-ead', recordId: null, titleProper: 'Arkivförteckning' }),
                archive: makeArchive({ creatorName: null, creatorExternalId: null, description: null }),
            }));

            expect(db.tables.archive_creators).toEqual([{ id: 40, name: 'Gemensam förvaltning', external_id: 'behålls' }]);
            expect(db.tables.archives![0]).toMatchObject({ archive_creator_id: 40, external_id: null, description: null });
            expect(db.tables.structures![0]!.external_id).toBe('ra-ead::arkivforteckning');

            const noCreator = makeFakeDb({ node_types: RA_TYPES });
            await importEad(noCreator.knex, raInput({ archive: makeArchive({ creatorName: null, creatorExternalId: null }) }));
            expect(noCreator.tables.archive_creators![0]).toMatchObject({ name: 'Gemensam förvaltning', external_id: null });
        });


        /*
         Verifies which arkivbildare an arkivschema gets (migration 017). The one named in the
         file wins over the one chosen by the caller, and the structure is linked to the file's
         arkiv. An RA-EAD file without arkiv gets the chosen arkivbildare and no arkiv link.
         */
        test('_TC374_importEad_raEadUsesFilesCreatorOrTheChosenOne', async () => {
            const db = makeFakeDb({ node_types: RA_TYPES });

            const result = await importEad(db.knex, raInput({ archiveCreatorId: 77 }));

            expect(db.tables.structures![0]).toMatchObject({ archive_creator_id: 1 });
            expect(db.tables.archive_structures).toEqual([{ id: 1, archive_id: 1, structure_id: 1, created_by: 7 }]);
            expect(result.archive).toMatchObject({ id: 1, creatorId: 1 });

            const withoutArchive = makeFakeDb({ node_types: RA_TYPES });
            const noArchive = await importEad(withoutArchive.knex, raInput({ archive: null, archiveCreatorId: 77 }));
            expect(withoutArchive.tables.structures![0]).toMatchObject({ archive_creator_id: 77 });
            expect(withoutArchive.tables.archive_structures).toBeUndefined();
            expect(noArchive).not.toHaveProperty('archive');
        });

    });



    describe('importEad - transfer log', () => {

        /*
         Verifies that the warnings saved in transfer_jobs.message are cut to 4 000
         characters, the column length.
         */
        test('_TC375_importEad_cutsTransferJobMessage', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });
            const name = 'N'.repeat(4500);

            const result = await importEad(db.knex, makeInput(makeRoot([
                makeNode({ name, unitid: '1' }),
                makeNode({ name, unitid: '1' }),
            ])));

            expect(result.warnings.join('\n').length).toBeGreaterThan(4000);
            expect(db.tables.transfer_jobs![0]!.message).toHaveLength(4000);
        });

    });



    describe('importEad - edge cases', () => {

        /*
         Verifies that a Klara wrapper without a name falls back to the document title, and
         not to the caller's structureName (that one is only for files with one tree).
         */
        test('_TC376_importEad_untitledWrapperUsesDocumentTitle', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });

            await importEad(db.knex, makeInput(makeRoot([
                makeNode({ name: '', level: 'otherlevel', otherlevel: 'classificationstructure', eadId: 'w1' }),
                makeNode({ name: 'Förvaring', level: 'otherlevel', otherlevel: 'recordkeepingentity', eadId: 'w2' }),
            ]), { structureName: 'Ignoreras' }));

            expect(db.tables.structures!.map((s) => s.name)).toEqual(['Klassificeringsstruktur', 'Förvaring']);
        });


        /*
         Verifies that when every reference is a self-reference or unresolved, no relation
         batch is written at all (only the unresolved field values).
         */
        test('_TC377_importEad_writesNoRelationsWhenNoneResolve', async () => {
            const db = makeFakeDb({ node_types: [FILE_TYPE] });

            const result = await importEad(db.knex, makeInput(makeRoot([makeNode({
                name: 'A', eadId: 'a',
                refs: [
                    { targetEadId: 'a', label: null, linkRole: null },
                    { targetEadId: 'saknas', label: null, linkRole: null },
                ],
            })])));

            expect(db.batchCalls.map((c) => c.table)).toEqual(['node_property_values']);
            expect(db.tables.node_relations).toBeUndefined();
            expect(result.relationCount).toBe(0);
        });

    });

});
