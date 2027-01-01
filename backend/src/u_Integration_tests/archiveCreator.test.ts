
/**
 * Integration tests for the arkivbildare endpoints (/api/archive-creators).
 *
 * A request goes through express-session, attachUser, the real router, controller, services and
 * repositories down to SQLite in memory, new for every test. The schema and the arkivbildare rows
 * below are a hand-written copy of migrations 001-020, with foreign keys ON: when a migration changes
 * one of these tables, change it here too. Logging in is replaced by the test-only route /test/login.
 *
 * NOT covered: running the migrations themselves, SQL Server behaviour (decimal rounding, collation,
 * int and date types, concurrent writes) and the wiring in server.ts.
 *
 * POST /create reads only name, parentId, startYear, endYear and organisationskod. Every other
 * field value is written with PATCH /:id/edit.
 * Test ids are permanent; the next free one is IT41.
 */


import express from 'express';
import session from 'express-session';
import request from 'supertest';
import knexLib, { type Knex } from 'knex';
import { attachUser } from '../middleware/auth';
import { createArchiveCreatorRoutes } from '../routers/archiveCreatorRoutes';

jest.mock('../config/logger', () => ({
    __esModule: true,
    default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

/** nvarchar(n): SQLite ignores the length of a column type, so it is a CHECK here. */
const nv = (column: string, max: number) => `${column} nvarchar(${max}) CHECK (length(${column}) <= ${max})`;
const bool = (column: string) => `${column} boolean CHECK (${column} IN (0, 1))`;
const user = (column: string) => `${column} integer REFERENCES users(id)`;
const stamp = (column: string) => `${column} datetime NOT NULL DEFAULT CURRENT_TIMESTAMP`;
const range = (name: string, from: string, to: string) =>
    `CONSTRAINT ${name} CHECK (${from} IS NULL OR ${to} IS NULL OR ${from} <= ${to})`;
const ID = 'id integer PRIMARY KEY AUTOINCREMENT';
const VALUE_TYPES = "'text','longtext','number','date','boolean','url','enum','integer'";
const TAB_KINDS = "'fields','activities','children','diagram','structures','archives'";

/**
 * The final state, after migration 020, of every table these endpoints read or write, and of the
 * tables their foreign keys point at. The numbers are the migrations that define each part.
 * COLLATE NOCASE stands in for the case-insensitive collation of SQL Server.
 */
const SCHEMA = [
    // 001
    `CREATE TABLE users (${ID}, ${nv('ad_object_id', 64)} NOT NULL COLLATE NOCASE UNIQUE,
        ${nv('username', 255)} NOT NULL, ${nv('display_name', 255)}, ${nv('email', 255)},
        ${bool('is_active')} NOT NULL DEFAULT 1, last_login_at datetime, ${stamp('created_at')})`,
    // 008, renamed rows in 016
    `CREATE TABLE structure_types (${nv('code', 20)} NOT NULL PRIMARY KEY COLLATE NOCASE,
        ${nv('name', 255)} NOT NULL, description text, ${bool('is_active')} NOT NULL DEFAULT 1)`,
    // 007, 016
    `CREATE TABLE archive_creators (${ID},
        parent_id integer CONSTRAINT fk_archive_creators_parent REFERENCES archive_creators(id),
        ${nv('creator_type', 20)} NOT NULL DEFAULT 'corporate'
            CONSTRAINT ck_archive_creators_type CHECK (creator_type IN ('corporate','person','family')),
        ${nv('name', 500)} NOT NULL, start_year integer, end_year integer, description text,
        ${nv('external_id', 255)} COLLATE NOCASE, ${bool('is_published')} NOT NULL DEFAULT 0,
        ${stamp('created_at')}, ${user('created_by')}, ${stamp('updated_at')}, ${user('updated_by')},
        ${bool('is_under_work')} NOT NULL DEFAULT 0,
        ${range('ck_archive_creators_years', 'start_year', 'end_year')})`,
    `CREATE UNIQUE INDEX uq_archive_creators_external_id ON archive_creators (external_id) WHERE external_id IS NOT NULL`,
    // 002, 006, 007, 008, 015, 017
    `CREATE TABLE structures (${ID}, ${nv('code', 50)} NOT NULL COLLATE NOCASE UNIQUE,
        ${nv('name', 255)} NOT NULL,
        ${nv('structure_type', 20)} NOT NULL REFERENCES structure_types(code),
        description text, valid_from date, valid_to date, ${bool('is_published')} NOT NULL DEFAULT 0,
        ${stamp('created_at')}, ${user('created_by')}, ${stamp('updated_at')}, ${user('updated_by')},
        ${nv('agency_code', 50)}, ${nv('agency_name', 255)}, ${nv('language_code', 3)} NOT NULL DEFAULT 'swe',
        ${nv('license', 100)}, ${nv('version', 50)},
        previous_structure_id integer REFERENCES structures(id), ${nv('external_id', 255)} COLLATE NOCASE,
        ${bool('is_under_work')} NOT NULL DEFAULT 0, ${bool('is_listed_in_navigator')} NOT NULL DEFAULT 1,
        archive_creator_id integer CONSTRAINT fk_structures_archive_creator REFERENCES archive_creators(id),
        ${range('ck_structures_valid_range', 'valid_from', 'valid_to')})`,
    `CREATE UNIQUE INDEX uq_structures_external_id ON structures (external_id) WHERE external_id IS NOT NULL`,
    `CREATE INDEX ix_structures_archive_creator ON structures (archive_creator_id)`,
    // 007
    `CREATE TABLE archives (${ID}, archive_creator_id integer NOT NULL REFERENCES archive_creators(id),
        ${nv('reference_code', 100)} COLLATE NOCASE, ${nv('name', 500)} NOT NULL, start_year integer,
        end_year integer, description text, ${nv('external_id', 255)}, ${bool('is_published')} NOT NULL DEFAULT 0,
        ${stamp('created_at')}, ${user('created_by')}, ${stamp('updated_at')}, ${user('updated_by')},
        ${range('ck_archives_years', 'start_year', 'end_year')})`,
    `CREATE INDEX ix_archives_creator ON archives (archive_creator_id)`,
    `CREATE UNIQUE INDEX uq_archives_reference_code ON archives (reference_code) WHERE reference_code IS NOT NULL`,
    // 003, 008, 009, 011, 013
    `CREATE TABLE property_definitions (${ID}, ${nv('"key"', 100)} NOT NULL COLLATE NOCASE UNIQUE,
        ${nv('label', 255)} NOT NULL,
        ${nv('data_type', 20)} NOT NULL DEFAULT 'text' CHECK (data_type IN (${VALUE_TYPES})),
        ${bool('is_public')} NOT NULL DEFAULT 1, ${nv('ead_element', 100)}, help_text text,
        ${bool('is_active')} NOT NULL DEFAULT 1, ${bool('is_repeatable')} NOT NULL DEFAULT 0,
        ${bool('has_own_published')} NOT NULL DEFAULT 0)`,
    // 009
    `CREATE TABLE property_options (${ID},
        property_definition_id integer NOT NULL REFERENCES property_definitions(id) ON DELETE CASCADE,
        ${nv('value', 255)} NOT NULL COLLATE NOCASE, sort_order integer NOT NULL DEFAULT 0,
        ${bool('is_active')} NOT NULL DEFAULT 1, UNIQUE (property_definition_id, value))`,
    // 013, kinds extended in 017
    `CREATE TABLE property_tabs (${nv('"key"', 30)} NOT NULL PRIMARY KEY COLLATE NOCASE,
        ${nv('label', 100)} NOT NULL,
        ${nv('kind', 20)} NOT NULL DEFAULT 'fields' CHECK (kind IN (${TAB_KINDS})),
        sort_order integer NOT NULL DEFAULT 0, ${bool('is_active')} NOT NULL DEFAULT 1)`,
    // 014
    `CREATE TABLE archive_creator_tabs (${nv('tab_key', 30)} NOT NULL PRIMARY KEY REFERENCES property_tabs("key"),
        sort_order integer NOT NULL DEFAULT 0)`,
    `CREATE TABLE archive_creator_properties (
        property_definition_id integer NOT NULL REFERENCES property_definitions(id),
        ${nv('tab_key', 30)} NOT NULL DEFAULT 'allmant' REFERENCES property_tabs("key"),
        ${nv('group_key', 50)}, sort_order integer NOT NULL DEFAULT 0,
        ${bool('is_required')} NOT NULL DEFAULT 0, ${nv('label_override', 255)},
        PRIMARY KEY (property_definition_id))`,
    // 014. value_number is decimal(18,4): the CHECK gives the overflow, SQLite cannot round.
    `CREATE TABLE archive_creator_property_values (${ID},
        archive_creator_id integer NOT NULL REFERENCES archive_creators(id) ON DELETE CASCADE,
        property_definition_id integer NOT NULL REFERENCES property_definitions(id),
        value_text text, value_number decimal(18,4) CHECK (abs(value_number) < 100000000000000),
        value_date date, ${bool('value_boolean')}, value_order integer NOT NULL DEFAULT 0,
        ${bool('is_own')}, published_text text, ${stamp('updated_at')}, ${user('updated_by')},
        UNIQUE (archive_creator_id, property_definition_id, value_order))`,
    `CREATE INDEX ix_archive_creator_property_values_definition ON archive_creator_property_values (property_definition_id)`,
    // 005
    `CREATE TABLE change_log (${ID}, ${nv('entity_type', 50)} NOT NULL, entity_id integer NOT NULL,
        structure_id integer,
        ${nv('action', 20)} NOT NULL CONSTRAINT ck_change_log_action
            CHECK (action IN ('create','update','delete','move','publish','unpublish','import')),
        old_value text CHECK (old_value IS NULL OR json_valid(old_value)),
        new_value text CHECK (new_value IS NULL OR json_valid(new_value)),
        comment text, ${user('changed_by')}, ${stamp('changed_at')})`,
    `CREATE INDEX ix_change_log_entity ON change_log (entity_type, entity_id)`,
    `CREATE INDEX ix_change_log_structure ON change_log (structure_id, changed_at)`,
];

/** key, label, kind, sort_order of the tabs that migrations 013, 014 and 017 insert. */
const TABS = [
    ['allmant', 'Allmänt', 'fields', 1], ['handlingsslag', 'Handlingsslag', 'fields', 2],
    ['handlingstyper', 'Handlingstyper', 'children', 3], ['aktiviteter', 'Aktiviteter', 'activities', 4],
    ['diagram', 'Diagram', 'diagram', 5], ['beskrivning', 'Beskrivning', 'fields', 6],
    ['referenser', 'Referenser', 'fields', 7], ['strukturenheter', 'Strukturenheter', 'children', 8],
    ['ingaende_arkivbildare', 'Ingående arkivbildare', 'children', 9],
    ['klassificeringsstrukturer', 'Klassificeringsstrukturer', 'structures', 10],
    ['ingaende_arkiv', 'Ingående arkiv', 'archives', 11], ['historik', 'Historik', 'fields', 12],
] as const;

/** The tabs of an arkivbildare after migration 017, in order. */
const CREATOR_TABS = ['allmant', 'beskrivning', 'ingaende_arkivbildare', 'ingaende_arkiv',
    'klassificeringsstrukturer', 'historik'];

/** The fields of an arkivbildare from migrations 016 (Allmänt) and 017 (Historik). */
const FIELDS = [
    ['organisationskod', 'Organisationskod', 'text', 'allmant', null, false, 10],
    ['etikettext', 'Etikettext', 'longtext', 'allmant', null, false, 20],
    ['topografiskt_namn', 'Topografiskt namn', 'text', 'allmant', null, false, 30],
    ['alternativt_namn', 'Alternativt namn', 'text', 'allmant', 'alternativa_namn', true, 40],
    ['alternativt_namn_fran', 'Användes från', 'integer', 'allmant', 'alternativa_namn', true, 50],
    ['alternativt_namn_till', 'Användes till', 'integer', 'allmant', 'alternativa_namn', true, 60],
    ['arkivbildarens_historik', 'Historik', 'longtext', 'historik', null, false, 10],
] as const;
const SEEDED_ALLMANT = FIELDS.filter((f) => f[3] === 'allmant').map((f) => f[0]);

async function createSchema(db: Knex) {
    for (const statement of SCHEMA) await db.raw(statement);
}

async function seed(db: Knex) {
    for (const [id, name] of [[7, 'editor'], [8, 'admin'], [9, 'viewer']] as const) {
        await db('users').insert({ id, adObjectId: `ad-${name}`, username: name });
    }
    for (const [code, name] of [['klassificering', 'Klassificeringsstruktur'],
        ['arkivschema', 'Arkivschema'], ['forvaring', 'Förvaring']]) {
        await db('structure_types').insert({ code, name });
    }
    for (const [key, label, kind, sortOrder] of TABS) {
        await db('property_tabs').insert({ key, label, kind, sortOrder });
    }
    for (const [i, tabKey] of CREATOR_TABS.entries()) {
        await db('archive_creator_tabs').insert({ tabKey, sortOrder: (i + 1) * 10 });
    }
    for (const [i, [key, label, dataType, tabKey, groupKey, isRepeatable, sortOrder]] of FIELDS.entries()) {
        await db('property_definitions').insert({ id: i + 1, key, label, dataType, isRepeatable });
        await db('archive_creator_properties').insert({ propertyDefinitionId: i + 1, tabKey, groupKey, sortOrder });
    }
}

/** Adds one field to the arkivbildare page. */
async function addField(
    db: Knex, id: number, key: string,
    definition: object = {}, link: object = {},
) {
    await db('property_definitions').insert({
        id, key, label: key, dataType: 'text', isPublic: true, isActive: true,
        isRepeatable: false, hasOwnPublished: false, ...definition,
    });
    await db('archive_creator_properties').insert({
        propertyDefinitionId: id, tabKey: 'allmant', sortOrder: 100 + id, isRequired: false, ...link,
    });
}

describe('/api/archive-creators', () => {
    const base = '/api/archive-creators';
    const userIds = { editor: 7, admin: 8, viewer: 9 };
    type Role = keyof typeof userIds;

    let db: Knex;
    let app: express.Express;
    let agents: Record<Role, ReturnType<typeof request.agent>>;
    let authDisabled: string | undefined;

    beforeAll(() => { authDisabled = process.env.AUTH_DISABLED; delete process.env.AUTH_DISABLED; });
    afterAll(() => { if (authDisabled !== undefined) process.env.AUTH_DISABLED = authDisabled; });

    beforeEach(async () => {
        const { default: knexStringcase } = await import('knex-stringcase');

        db = knexLib({
            client: 'better-sqlite3', connection: { filename: ':memory:' },
            useNullAsDefault: true,
            ...knexStringcase(),
            pool: {
                min: 1,
                max: 1,
                afterCreate: (connection: any, done: (error: Error | null, connection: any) => void) => {
                    connection.pragma('foreign_keys = ON');
                    done(null, connection);
                },
            },
        });

        await createSchema(db);
        await seed(db);

        app = express();
        app.use(express.json());
        app.use(session({ secret: 'test', resave: false, saveUninitialized: false }));
        app.use(attachUser);
        app.post('/test/login', (req, res) => { req.session.user = req.body; res.sendStatus(204); });
        app.use(base, createArchiveCreatorRoutes(db));

        agents = {} as typeof agents;
        for (const role of Object.keys(userIds) as Role[]) {
            agents[role] = request.agent(app);
            await agents[role].post('/test/login').send({ id: userIds[role], roles: [role] }).expect(204);
        }
    });
    afterEach(async () => { await db.destroy(); });

    const as = (role: Role = 'editor') => ({
        get: (path: string) => agents[role].get(base + path),
        post: (body: object) => agents[role].post(`${base}/create`).send(body),
        patch: (id: number, body: object) => agents[role].patch(`${base}/${id}/edit`).send(body),
    });
    const createOne = async (body: object): Promise<number> => {
        const res = await as().post(body);
        expect(res.status).toBe(201);
        return res.body.data.id;
    };
    const count = async (table: string) => (await db(table).select()).length;
    const row = (id: number) => db('archive_creators').where({ id }).first();
    const lastLog = async () => (await db('change_log').orderBy('id', 'desc').first())!;
    const formFields = async (id: number): Promise<any[]> =>
        (await as().get(`/${id}/form`)).body.data.tabs.find((t: any) => t.tabKey === 'allmant').fields;
    const valuesOf = async (id: number, key: string) =>
        (await formFields(id)).find((f) => f.key === key).values;
    const expectError = (res: request.Response, status: number, text: string) => {
        expect(res.status).toBe(status);
        expect(res.body.success).toBe(false);
        expect(res.body.error).toContain(text);
    };
    const expectNothingStored = async () => {
        for (const table of ['archive_creators', 'archive_creator_property_values', 'change_log']) {
            expect(await count(table)).toBe(0);
        }
    };

    // Create stores the columns, the organisationskod field and one log row, and the form shows them.
    test('_IT10_createAndReadBack', async () => {
        const id = await createOne({ name: ' Malmö universitet ', startYear: 1998, organisationskod: '202100-4920' });
        const res = await as().get(`/${id}/form`);
        expect(res.status).toBe(200);
        expect(res.body.data.general).toMatchObject(
            { name: 'Malmö universitet', startYear: 1998, isPublished: false, creatorType: 'corporate' });
        expect(res.body.data.tabs.map((t: any) => t.tabKey)).toEqual(CREATOR_TABS);
        expect(res.body.data.tabs[0].fields.map((f: any) => f.key)).toEqual(SEEDED_ALLMANT);
        expect(res.body.data.tabs[0].fields[0].values[0].value).toBe('202100-4920');
        expect(res.body.data.metadata.createdBy).toBe(7);
        expect(await row(id)).toMatchObject({ createdBy: 7, updatedBy: 7 });
        expect(await count('change_log')).toBe(1);
        const log = await lastLog();
        expect(log).toMatchObject(
            { entityType: 'archive_creator', entityId: id, action: 'create', oldValue: null, changedBy: 7 });
        expect(JSON.parse(log.newValue)).toEqual({ name: 'Malmö universitet', parentId: null });
    });

    // Children, arkiv and structures appear on their tabs; the menu list is sorted by name.
    test('_IT11_formShowsRelatedRowsAndList', async () => {
        const parent = await createOne({ name: 'B parent' });
        const child = await createOne({ name: 'A child', parentId: parent });
        await db('archives').insert({ archiveCreatorId: parent, name: 'Arkiv 1', referenceCode: 'A1' });
        await db('structures').insert(
            { archiveCreatorId: parent, code: 'plan', name: 'Plan', version: '1', structureType: 'klassificering' });
        const tabs = (await as().get(`/${parent}/form`)).body.data.tabs;
        const tab = (key: string) => tabs.find((t: any) => t.tabKey === key);
        expect(tab('ingaende_arkivbildare').children).toMatchObject([{ id: child, name: 'A child' }]);
        expect(tab('ingaende_arkiv').archives).toMatchObject([{ name: 'Arkiv 1', referenceCode: 'A1' }]);
        expect(tab('klassificeringsstrukturer').structures)
            .toMatchObject([{ name: 'Plan', structureType: 'klassificering' }]);
        const list = await as().get('/list');
        expect(list.body.data.map((c: any) => c.name)).toEqual(['A child', 'B parent']);
    });

    // Edit changes columns and fields, logs old and new values, and an identical edit does nothing.
    test('_IT12_editColumnsAndFields', async () => {
        const id = await createOne({ name: 'Old', organisationskod: '1' });
        const body = { name: 'New', description: 'Text',
            fields: [{ key: 'organisationskod', value: '2' }] };
        const res = await as('admin').patch(id, body);
        expect(res.status).toBe(200);
        console.log('IT12 response:', res.status, res.body);
        expect(res.body.data.general).toMatchObject({ name: 'New', isPublished: false, description: 'Text' });
        expect(res.body.data.tabs[0].fields[0].values[0].value).toBe('2');
        expect(await row(id)).toMatchObject({ createdBy: 7, updatedBy: 8 });
        const log = await lastLog();
        expect(log).toMatchObject({ action: 'update', changedBy: 8 });
        expect(JSON.parse(log.oldValue)).toMatchObject(
            { name: 'Old', fields: { organisationskod: [{ value: '1' }] } });
        expect(JSON.parse(log.newValue)).toMatchObject(
            { name: 'New', fields: { organisationskod: [{ value: '2' }] } });
        expect((await as().patch(id, body)).status).toBe(200);
        expect(await count('change_log')).toBe(2);
        expect((await row(id)).updatedBy).toBe(8);
        expect(await count('archive_creator_property_values')).toBe(1);
    });

    // Same name under the same parent is refused on create; under another parent it is fine.
    test('_IT13_nameUniquePerParent', async () => {
        const parent = await createOne({ name: 'Root' });
        expectError(await as().post({ name: ' root ' }), 409, 'at the top level');
        await createOne({ name: 'Root', parentId: parent });
        expect(await count('archive_creators')).toBe(2);
    });

    // Direct loops, self as parent and a missing parent are refused and nothing changes.
    test('_IT14_parentRules', async () => {
        const a = await createOne({ name: 'A' });
        const b = await createOne({ name: 'B', parentId: a });
        expectError(await as().patch(a, { parentId: b }), 400, 'already below');
        expectError(await as().patch(a, { parentId: a }), 400, 'own parent');
        expectError(await as().post({ name: 'C', parentId: 999 }), 404, 'Parent archive creator 999');
        expect((await row(a)).parentId).toBeNull();
        expect(await count('archive_creators')).toBe(2);
        expect(await count('change_log')).toBe(2);
    });

    // Wrong requests get the right status and message, and nothing is stored.
    test('_IT15_invalidRequests', async () => {
        expectError(await as().post({}), 400, 'name is required');
        expectError(await as().post({ name: 'N', startYear: 2001, endYear: 2000 }), 400, 'start year');
        expectError(await as().get('/abc/form'), 400, 'valid archive creator id');
        expectError(await as().get('/999/form'), 404, '999 was not found');
        expectError(await as().patch(999, { name: 'x' }), 404, '999 was not found');
        await expectNothingStored();
    });

    // Every route: 401 without login, 403 for a viewer; editor and admin may write.
    test('_IT16_rolesOnEveryRoute', async () => {
        const calls = [['get', '/list'], ['post', '/create'], ['get', '/1/form'], ['patch', '/1/edit']] as const;
        for (const [method, path] of calls) {
            expect((await request(app)[method](base + path).send({ name: 'x' })).status).toBe(401);
            expect((await agents.viewer[method](base + path).send({ name: 'x' })).status).toBe(403);
        }
        await expectNothingStored();
        expect((await as('admin').post({ name: 'By admin' })).status).toBe(201);
        expect((await as('editor').get('/list')).status).toBe(200);
    });

    // A failure when writing the log rolls the whole create back, without leaking the cause.
    test('_IT17_createRollsBackWhenLoggingFails', async () => {
        await db.schema.dropTable('change_log');
        const res = await as().post({ name: 'N', organisationskod: '1' });
        expectError(res, 500, 'An unexpected error occurred');
        expect(res.body.error).not.toContain('change_log');
        expect(await count('archive_creators')).toBe(0);
        expect(await count('archive_creator_property_values')).toBe(0);
    });

    // A missing required field stops the create.
    test('_IT18_createRejectsMissingRequiredField', async () => {
        await db('archive_creator_properties').where({ propertyDefinitionId: 1 }).update({ isRequired: true });
        expectError(await as().post({ name: 'N' }), 400, 'is required');
        await expectNothingStored();
    });

    // Unknown field keys and inactive or unknown enum choices are refused on edit.
    test('_IT19_rejectsUnknownFieldsAndInvalidEnumValues', async () => {
        await addField(db, 102, 'category', { dataType: 'enum' });
        await db('property_options').insert([
            { propertyDefinitionId: 102, value: 'approved', sortOrder: 0, isActive: true },
            { propertyDefinitionId: 102, value: 'retired', sortOrder: 1, isActive: false },
        ]);
        const id = await createOne({ name: 'N' });
        expectError(await as().patch(id, { name: 'X', fields: [{ key: 'unknown_key', value: 'v' }] }),
            400, 'does not exist');
        for (const value of ['not-approved', 'retired']) {
            expectError(await as().patch(id, { fields: [{ key: 'category', value }] }), 400, 'one of: approved');
        }
        expect((await row(id)).name).toBe('N');
        expect(await count('archive_creator_property_values')).toBe(0);
        expect(await count('change_log')).toBe(1);
    });

    // A non-repeatable field cannot take two values.
    test('_IT20_rejectsDuplicateValuesForNonRepeatableField', async () => {
        const id = await createOne({ name: 'N' });
        const res = await as().patch(id, { fields: [
                { key: 'organisationskod', value: '111' }, { key: 'organisationskod', value: '222' }] });
        expectError(res, 400, 'only have one value');
        expect(await count('archive_creator_property_values')).toBe(0);
        expect(await count('change_log')).toBe(1);
    });

    // Repeatable rows come back in rowIndex order, and a new save replaces them all.
    test('_IT21_repeatableFieldsAreStoredAndReturnedInRowOrder', async () => {
        await addField(db, 102, 'references', { isRepeatable: true });
        const id = await createOne({ name: 'N' });
        const res = await as().patch(id, { fields: [
                { key: 'references', value: 'Second', rowIndex: 2 },
                { key: 'references', value: 'First', rowIndex: 0 }] });
        expect(res.status).toBe(200);
        expect((await valuesOf(id, 'references')).map((v: any) => [v.rowIndex, v.value]))
            .toEqual([[0, 'First'], [2, 'Second']]);
        await as().patch(id, { fields: [{ key: 'references', value: 'Only' }] }).expect(200);
        expect((await valuesOf(id, 'references')).map((v: any) => v.value)).toEqual(['Only']);
        expect(await count('archive_creator_property_values')).toBe(1);
    });

    // Renaming to a sibling's name is refused, also with other case and spaces.
    test('_IT22_editRejectsDuplicateSiblingName', async () => {
        const parent = await createOne({ name: 'Parent' });
        await createOne({ name: 'First', parentId: parent });
        const second = await createOne({ name: 'Second', parentId: parent });
        expectError(await as().patch(second, { name: ' FIRST ' }), 409, 'under the same parent');
        expect((await row(second)).name).toBe('Second');
        expect(await count('change_log')).toBe(3);
    });

    // Moving under a parent that already has that name is refused.
    test('_IT23_moveRejectsDuplicateNameUnderTargetParent', async () => {
        const parentA = await createOne({ name: 'Parent A' });
        const parentB = await createOne({ name: 'Parent B' });
        const child = await createOne({ name: 'Shared name', parentId: parentA });
        await createOne({ name: 'Shared name', parentId: parentB });
        expectError(await as().patch(child, { parentId: parentB }), 409, 'under the same parent');
        expect((await row(child)).parentId).toBe(parentA);
        expect(await count('change_log')).toBe(4);
    });

    // One edited year is checked against the stored other year.
    test('_IT24_partialYearUpdatesRespectStoredYearRange', async () => {
        const id = await createOne({ name: 'N', startYear: 2000, endYear: 2010 });
        expectError(await as().patch(id, { startYear: 2011 }), 400, 'start year');
        expectError(await as().patch(id, { endYear: 1999 }), 400, 'start year');
        expect(await row(id)).toMatchObject({ startYear: 2000, endYear: 2010 });
        expect(await count('change_log')).toBe(1);
    });

    // A loop through several levels is found.
    test('_IT25_rejectsDeepParentCycle', async () => {
        const a = await createOne({ name: 'A' });
        const b = await createOne({ name: 'B', parentId: a });
        const c = await createOne({ name: 'C', parentId: b });
        expectError(await as().patch(a, { parentId: c }), 400, 'already below');
        expect((await row(a)).parentId).toBeNull();
        expect((await row(b)).parentId).toBe(a);
        expect((await row(c)).parentId).toBe(b);
        expect(await count('change_log')).toBe(3);
    });

    // Without configured tabs, only the tabs that have fields are shown.
    test('_IT26_layoutFallsBackToTabsContainingFields', async () => {
        await db('archive_creator_tabs').delete();
        const id = await createOne({ name: 'N', organisationskod: '123' });
        const res = await as().get(`/${id}/form`);
        expect(res.body.data.tabs.map((t: any) => t.tabKey)).toEqual(['allmant', 'historik']);
        expect(res.body.data.tabs[0].fields.map((f: any) => f.key)).toEqual(SEEDED_ALLMANT);
        expect(res.body.data.tabs[0].fields[0].values[0].value).toBe('123');
    });

    // A field on a retired tab is shown, and can be saved, under Allmänt.
    test('_IT27_retiredFieldTabFallsBackToAllmant', async () => {
        await db('property_tabs').insert({ key: 'retired_tab', label: 'Retired', isActive: false });
        await addField(db, 102, 'retired_tab_field', {}, { tabKey: 'retired_tab' });
        const id = await createOne({ name: 'N' });
        await as().patch(id, { fields: [{ key: 'retired_tab_field', value: 'Visible' }] }).expect(200);
        expect((await valuesOf(id, 'retired_tab_field'))[0].value).toBe('Visible');
    });

    // Create ignores every key the page may not set.
    test('_IT28_createIgnoresKeysItDoesNotRead', async () => {
        const id = await createOne({
            name: 'N', isPublished: true, isUnderWork: true, creatorType: 'person', externalId: 'x',
            createdBy: 999, description: 'no', fields: [{ key: 'organisationskod', value: 'no' }],
        });
        expect(await row(id)).toMatchObject({ creatorType: 'corporate', externalId: null, description: null, createdBy: 7 });
        const general = (await as().get(`/${id}/form`)).body.data.general;
        expect(general).toMatchObject({ isPublished: false, isUnderWork: false });
        expect(await count('archive_creator_property_values')).toBe(0);
    });

    // Every data type survives the database, resending it changes nothing, and wrong values are refused.
    test('_IT29_dataTypesRoundTrip', async () => {
        const cases = [
            ['number', '1,5', 1.5, 'abc'], ['integer', 3, 3, '1.5'], ['date', '2026-02-28', '2026-02-28', '2026-02-30'],
            ['boolean', false, false, 'ja'], ['url', 'https://mau.se', 'https://mau.se', 'mau.se'],
        ] as const;
        for (const [i, [dataType]] of cases.entries()) await addField(db, 101 + i, dataType, { dataType });
        const id = await createOne({ name: 'N' });
        const fields = cases.map(([key, value]) => ({ key, value }));
        await as().patch(id, { fields }).expect(200);
        for (const [key, , stored] of cases) expect((await valuesOf(id, key))[0].value).toEqual(stored);
        await as().patch(id, { fields }).expect(200);
        expect(await count('change_log')).toBe(2);
        for (const [key, , , wrong] of cases) {
            expectError(await as().patch(id, { fields: [{ key, value: wrong }] }), 400, `Field '${key}' must be`);
        }
        expect(await count('change_log')).toBe(2);
    });

    // Saving one field leaves the others; clearing removes the row, except for a required field.
    test('_IT30_partialSaveAndClearing', async () => {
        await addField(db, 102, 'note');
        await addField(db, 103, 'must', {}, { isRequired: false });
        const id = await createOne({ name: 'N', organisationskod: '1' });
        await as().patch(id, { fields: [{ key: 'note', value: 'a' }, { key: 'must', value: 'm' }] }).expect(200);
        await as().patch(id, { fields: [{ key: 'note', value: null }] }).expect(200);
        expect(await valuesOf(id, 'note')).toEqual([]);
        expect((await valuesOf(id, 'organisationskod'))[0].value).toBe('1');
        await db('archive_creator_properties').where({ propertyDefinitionId: 103 }).update({ isRequired: true });
        expectError(await as().patch(id, { fields: [{ key: 'must', value: '' }] }), 400, 'is required');
        expect((await valuesOf(id, 'must'))[0].value).toBe('m');
    });

    // Eget and Publicerad are stored on fields that have them and refused on the others.
    test('_IT31_ownAndPublishedColumns', async () => {
        await addField(db, 102, 'own', { hasOwnPublished: true });
        const id = await createOne({ name: 'N' });
        await as().patch(id, { fields: [{ key: 'own', value: 'v', isOwn: true, publishedText: 'p' }] }).expect(200);
        expect((await valuesOf(id, 'own'))[0]).toMatchObject({ value: 'v', isOwn: true, publishedText: 'p' });
        expectError(await as().patch(id, { fields: [{ key: 'organisationskod', value: 'v', isOwn: true }] }),
            400, 'no Eget/Publicerad');
    });

    // A failed edit leaves the columns and the stored values as they were.
    test('_IT32_editRollsBackWhenLoggingFails', async () => {
        const id = await createOne({ name: 'Old', organisationskod: '1' });
        await db.raw("CREATE TRIGGER fail_log BEFORE INSERT ON change_log BEGIN SELECT RAISE(ABORT, 'boom'); END");
        const res = await as().patch(id, { name: 'New', fields: [{ key: 'organisationskod', value: '2' }] });
        expectError(res, 500, 'An unexpected error occurred');
        expect((await row(id)).name).toBe('Old');
        expect((await valuesOf(id, 'organisationskod'))[0].value).toBe('1');
    });

    // Parent, years and description can be cleared; publishing can be undone; type and external id stay.
    test('_IT33_clearColumns', async () => {
        const parent = await createOne({ name: 'P' });
        const id = await createOne({ name: 'N', parentId: parent, startYear: 2000, endYear: 2001 });
        const res = await as().patch(id, {
            isUnderWork: true,
            description: 'd'
        });
        expect(res.status).toBe(200);

        await as().patch(id, { isUnderWork: true, description: 'd' }).expect(200);
        await as().patch(id, {
            parentId: null, startYear: null, endYear: null, description: null,
            isUnderWork: false, creatorType: 'person', externalId: 'x',
        }).expect(200);
        const general = (await as().get(`/${id}/form`)).body.data.general;
        expect(general).toMatchObject({
            parent: null, startYear: null, endYear: null, description: null,
            isPublished: false, isUnderWork: false, creatorType: 'corporate', externalId: null,
        });
    });

    // The tabs show only this creator's own rows and direct children; a retired field is hidden.
    test('_IT34_relatedRowsAndFieldsAreFiltered', async () => {
        const root = await createOne({ name: 'Root', organisationskod: '1' });
        const child = await createOne({ name: 'Child', parentId: root });
        await createOne({ name: 'Grandchild', parentId: child });
        await db('archives').insert({ archiveCreatorId: child, name: 'Other arkiv' });
        await db('structures').insert(
            { archiveCreatorId: child, code: 'other', name: 'Other plan', structureType: 'klassificering' });
        await db('property_definitions').where({ id: 1 }).update({ isActive: false });
        const tabs = (await as().get(`/${root}/form`)).body.data.tabs;
        const tab = (key: string) => tabs.find((t: any) => t.tabKey === key);
        expect(tab('allmant').fields.map((f: any) => f.key)).not.toContain('organisationskod');
        expect(tab('ingaende_arkivbildare').children.map((c: any) => c.name)).toEqual(['Child']);
        expect(tab('ingaende_arkiv').archives).toEqual([]);
        expect(tab('klassificeringsstrukturer').structures).toEqual([]);
        expectError(await as().patch(root, { fields: [{ key: 'organisationskod', value: '2' }] }),
            400, 'does not exist');
    });

    // With two field tabs and two enum fields, each keeps its own fields, choices and values.
    test('_IT35_tabsFieldsAndChoicesStayApart', async () => {
        await addField(db, 102, 'first', { dataType: 'enum' });
        await addField(db, 103, 'second', { dataType: 'enum' }, { tabKey: 'beskrivning' });
        await db('property_options').insert([
            { propertyDefinitionId: 102, value: 'a', sortOrder: 0, isActive: true },
            { propertyDefinitionId: 103, value: 'b', sortOrder: 0, isActive: true },
        ]);
        const id = await createOne({ name: 'N' });
        expectError(await as().patch(id, { fields: [{ key: 'first', value: 'b' }] }), 400, 'one of: a');
        await as().patch(id, { fields: [{ key: 'first', value: 'a' }, { key: 'second', value: 'b' }] }).expect(200);
        const tabs = (await as().get(`/${id}/form`)).body.data.tabs.filter((t: any) => t.fields.length > 0);
        expect(tabs.map((t: any) => t.tabKey)).toEqual(['allmant', 'beskrivning', 'historik']);
        expect(tabs[0].fields.map((f: any) => f.key)).toEqual([...SEEDED_ALLMANT, 'first']);
        expect(tabs[0].fields.at(-1).options).toEqual(['a']);
        expect(tabs[1].fields.map((f: any) => [f.key, f.options])).toEqual([['second', ['b']]]);
    });

    // The test database refuses the rows that the production constraints refuse.
    test('_IT36_schemaRefusesInvalidRows', async () => {
        const id = await createOne({ name: 'N' });
        const value = { archiveCreatorId: id, propertyDefinitionId: 1, valueOrder: 0, valueText: 'a' };
        await db('archive_creator_property_values').insert(value);
        const refused: Array<[string, () => PromiseLike<unknown>]> = [
            ['FOREIGN KEY', () => db('archive_creators').insert({ name: 'x', parentId: 999 })],
            ['FOREIGN KEY', () => db('archive_creators').insert({ name: 'x', createdBy: 999 })],
            ['FOREIGN KEY', () => db('archive_creator_properties').insert({ propertyDefinitionId: 999 })],
            ['CHECK', () => db('archive_creators').insert({ name: 'x', creatorType: 'other' })],
            ['CHECK', () => db('archive_creators').insert({ name: 'x', startYear: 2, endYear: 1 })],
            ['CHECK', () => db('archive_creators').insert({ name: 'x'.repeat(501) })],
            ['CHECK', () => db('change_log').insert(
                { entityType: 't', entityId: 1, action: 'create', newValue: 'not json' })],
            ['NOT NULL', () => db('archive_creators').insert({ name: null })],
            ['UNIQUE', () => db('archive_creator_property_values').insert(value)],
            ['UNIQUE', () => db('property_definitions').insert({ key: 'ORGANISATIONSKOD', label: 'x' })],
        ];
        for (const [constraint, insert] of refused) {
            await expect((async () => insert())()).rejects.toThrow(`${constraint} constraint failed`);
        }
    });

    // Values go with their creator; a creator that others point at cannot be deleted.
    test('_IT37_schemaDeleteRules', async () => {
        const parent = await createOne({ name: 'P', organisationskod: '1' });
        const child = await createOne({ name: 'C', parentId: parent });
        await expect((async () => db('archive_creators').where({ id: parent }).del())())
            .rejects.toThrow('FOREIGN KEY');
        await db('archive_creators').where({ id: child }).del();
        await db('archive_creators').where({ id: parent }).del();
        expect(await count('archive_creator_property_values')).toBe(0);
    });

    // A session user with no row in users breaks the foreign key: 500 and nothing is stored.
    test('_IT38_unknownSessionUserStoresNothing', async () => {
        const ghost = request.agent(app);
        await ghost.post('/test/login').send({ id: 999, roles: ['editor'] }).expect(204);
        const res = await ghost.post(`${base}/create`).send({ name: 'N' });
        expectError(res, 500, 'An unexpected error occurred');
        await expectNothingStored();
    });

    // The longest allowed name fits the column; one character more is refused by the API.
    test('_IT39_nameLengthMatchesColumn', async () => {
        const id = await createOne({ name: 'å'.repeat(500) });
        expect((await row(id)).name).toHaveLength(500);
        expectError(await as().post({ name: 'b'.repeat(501) }), 400, 'at most 500');
    });

    // Publicerad cannot be changed through /edit, and a refused request changes nothing.
    test('_IT40_editRefusesIsPublished', async () => {
        const id = await createOne({ name: 'N' });
        for (const isPublished of [true, false]) {
            const res = await as().patch(id, { name: 'Other', isPublished });
            expectError(res, 400, '/publish to change Publicerad');
        }
        expect(await row(id)).toMatchObject({ name: 'N' });
        expect(Boolean((await row(id)).isPublished)).toBe(false);
        expect(await count('change_log')).toBe(1);
    });
});