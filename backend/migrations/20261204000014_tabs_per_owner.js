/**
 * 014 – tabs and fields per owner: node type, structure type, arkivbildare (F3.7.1, F3.7.2)
 *
 * Why: kunden said on 2026-11-24 that a Process shall show Allmänt, Handlingsslag, Handlingstyper
 * and maybe Aktiviteter, but not Referenser or Diagram, and that structures and archive
 * creators (arkivbildare) shall also have tabs.
 *
 * Builds on 013. The same three building blocks for every owner:
 *   field      property_definitions                          (013)
 *   tab        property_tabs                                  (013, 3 more rows here)
 *   placement  node_type_properties (013), structure_type_properties, archive_creator_properties
 *
 * 1. Three tabs that only structures and arkivbildare have: Strukturenheter, Ingående
 *    arkivbildare, Klassificeringsstrukturer. Their kinds are already allowed by 013.
 *
 * 2. Which tabs an owner shows, and in which order:
 *      node_type_tabs, structure_type_tabs, archive_creator_tabs
 *    A node type WITHOUT rows in node_type_tabs shows the tabs that have fields, so node types
 *    the EAD import creates work without an extra step. Fields on a tab the owner does not show
 *    are hidden, not deleted (Process has Referens fields from seed 02).
 *
 * 3. Which fields a structure type / the arkivbildare have, and where:
 *      structure_type_properties   per structure type: a new IHP version gets the same fields
 *      archive_creator_properties  the same for every arkivbildare
 *    The columns are the same as node_type_properties (013).
 *
 * 4. The values, deleted with their owner (ON DELETE CASCADE):
 *      structure_property_values, archive_creator_property_values
 *    The columns are the same as node_property_values, so the same code reads and writes them.
 *    One table per owner, not one shared "owner_type + owner_id" table: every row then has a
 *    real foreign key, and deleting a structure deletes its values in the database (kunden want
 *    deleted things really gone, 2026-11-25).
 *
 * 5. Data: the tab lists kunden asked for. Seed 03 sets the same after `npm run seed`.
 *
 * Only plain schema and query builder: runs on SQL Server and on SQLite.
 */

const DEFAULT_TAB = 'allmant';

// Tabs for structures and arkivbildare (1)
const OWNER_TABS = [
  { key: 'strukturenheter',           label: 'Strukturenheter',           kind: 'children',   sort_order: 8 },
  { key: 'ingaende_arkivbildare',     label: 'Ingående arkivbildare',     kind: 'children',   sort_order: 9 },
  { key: 'klassificeringsstrukturer', label: 'Klassificeringsstrukturer', kind: 'structures', sort_order: 10 },
];

// Tabs per owner (5), as in Klara (screenshots 2026-12-01), without the tabs kunden did not ask
// for. Klara also has Historik, Leveranser, Integrationer and Beteckningsserier on an
// arkivbildare: not added until kunden say they need them. Neither is Ingående arkiv: the
// archives table only groups structures under an arkivbildare and is not shown to users.
const PROCESS_TABS = ['allmant', 'handlingsslag', 'handlingstyper', 'aktiviteter'];
const STRUCTURE_TYPE_TABS = {
  klassificering:   ['allmant', 'beskrivning', 'strukturenheter', 'referenser'],
  arkivforteckning: ['allmant', 'beskrivning', 'strukturenheter'],
  forvaring:        ['allmant', 'beskrivning', 'strukturenheter'],
};
const ARCHIVE_CREATOR_TABS = ['allmant', 'beskrivning', 'ingaende_arkivbildare',
  'klassificeringsstrukturer', 'referenser'];
const ordered = (keys) => keys.map((tab_key, i) => ({ tab_key, sort_order: (i + 1) * 10 }));


/** The placement columns (3), the same as node_type_properties (013). */
function placementColumns(t) {
  t.integer('property_definition_id').notNullable()
      .references('id').inTable('property_definitions').onDelete('NO ACTION');
  t.string('tab_key', 30).notNullable().defaultTo(DEFAULT_TAB)
      .references('key').inTable('property_tabs').onDelete('NO ACTION');
  t.string('group_key', 50);                                 // same group_key = columns of one table
  t.integer('sort_order').notNullable().defaultTo(0);
  t.boolean('is_required').notNullable().defaultTo(false);
  t.string('label_override', 255);                           // NULL = the field's own label
}

/** The value columns (4), the same as node_property_values after 008 and 011. */
function valueColumns(t, knex) {
  t.integer('property_definition_id').notNullable()
      .references('id').inTable('property_definitions').onDelete('NO ACTION');
  t.text('value_text');                                      // text, longtext, url, enum
  t.decimal('value_number', 18, 4);                          // number, integer
  t.date('value_date');
  t.boolean('value_boolean');
  t.integer('value_order').notNullable().defaultTo(0);       // row in a repeatable field / table
  t.boolean('is_own');                                       // Eget (011)
  t.text('published_text');                                  // Publicerad (011)
  t.datetime('updated_at').notNullable().defaultTo(knex.fn.now());
  t.integer('updated_by').references('id').inTable('users').onDelete('NO ACTION');
}


exports.up = async function (knex) {
  // 1. The three new tabs
  await knex('property_tabs').insert(OWNER_TABS.map((tab) => ({ ...tab, is_active: true })));

  // 2. Which tabs an owner shows
  await knex.schema.createTable('node_type_tabs', (t) => {
    t.integer('node_type_id').notNullable()
        .references('id').inTable('node_types').onDelete('NO ACTION');
    t.string('tab_key', 30).notNullable()
        .references('key').inTable('property_tabs').onDelete('NO ACTION');
    t.integer('sort_order').notNullable().defaultTo(0);
    t.primary(['node_type_id', 'tab_key'], 'pk_node_type_tabs');
    t.index(['tab_key'], 'ix_node_type_tabs_tab');
  });

  await knex.schema.createTable('structure_type_tabs', (t) => {
    t.string('structure_type', 20).notNullable()
        .references('code').inTable('structure_types').onDelete('NO ACTION');
    t.string('tab_key', 30).notNullable()
        .references('key').inTable('property_tabs').onDelete('NO ACTION');
    t.integer('sort_order').notNullable().defaultTo(0);
    t.primary(['structure_type', 'tab_key'], 'pk_structure_type_tabs');
  });

  await knex.schema.createTable('archive_creator_tabs', (t) => {
    t.string('tab_key', 30).notNullable()
        .references('key').inTable('property_tabs').onDelete('NO ACTION');
    t.integer('sort_order').notNullable().defaultTo(0);
    t.primary(['tab_key'], 'pk_archive_creator_tabs');
  });

  // 3. Which fields a structure type / the arkivbildare have
  await knex.schema.createTable('structure_type_properties', (t) => {
    t.string('structure_type', 20).notNullable()
        .references('code').inTable('structure_types').onDelete('NO ACTION');
    placementColumns(t);
    t.primary(['structure_type', 'property_definition_id'], 'pk_structure_type_properties');
    t.index(['property_definition_id'], 'ix_structure_type_properties_definition');
  });

  await knex.schema.createTable('archive_creator_properties', (t) => {
    placementColumns(t);
    t.primary(['property_definition_id'], 'pk_archive_creator_properties');
  });

  // 4. The values
  await knex.schema.createTable('structure_property_values', (t) => {
    t.increments('id').primary();
    t.integer('structure_id').notNullable()
        .references('id').inTable('structures').onDelete('CASCADE');
    valueColumns(t, knex);
    t.unique(['structure_id', 'property_definition_id', 'value_order'],
        { indexName: 'uq_structure_property_values', useConstraint: true });
    t.index(['property_definition_id'], 'ix_structure_property_values_definition');
  });

  await knex.schema.createTable('archive_creator_property_values', (t) => {
    t.increments('id').primary();
    t.integer('archive_creator_id').notNullable()
        .references('id').inTable('archive_creators').onDelete('CASCADE');
    valueColumns(t, knex);
    t.unique(['archive_creator_id', 'property_definition_id', 'value_order'],
        { indexName: 'uq_archive_creator_property_values', useConstraint: true });
    t.index(['property_definition_id'], 'ix_archive_creator_property_values_definition');
  });

  // 5. Data: the tab lists kunden asked for
  const processTypes = await knex('node_types').where({ code: 'process' }).select('id');
  for (const { id } of processTypes) {
    await knex('node_type_tabs').insert(ordered(PROCESS_TABS).map((r) => ({ node_type_id: id, ...r })));
  }

  const types = new Set((await knex('structure_types').select('code')).map((r) => r.code));
  for (const [code, tabs] of Object.entries(STRUCTURE_TYPE_TABS)) {
    if (!types.has(code)) continue;
    await knex('structure_type_tabs').insert(ordered(tabs).map((r) => ({ structure_type: code, ...r })));
  }

  await knex('archive_creator_tabs').insert(ordered(ARCHIVE_CREATOR_TABS));
};


exports.down = async function (knex) {
  // 4–2, in reverse order: the values point at the other tables
  await knex.schema.dropTableIfExists('archive_creator_property_values');
  await knex.schema.dropTableIfExists('structure_property_values');
  await knex.schema.dropTableIfExists('archive_creator_properties');
  await knex.schema.dropTableIfExists('structure_type_properties');
  await knex.schema.dropTableIfExists('archive_creator_tabs');
  await knex.schema.dropTableIfExists('structure_type_tabs');
  await knex.schema.dropTableIfExists('node_type_tabs');

  // 1. A node field an admin placed on one of the three tabs goes back to Allmänt
  const keys = OWNER_TABS.map((tab) => tab.key);
  await knex('node_type_properties').whereIn('tab_key', keys).update({ tab_key: DEFAULT_TAB });
  await knex('property_tabs').whereIn('key', keys).del();
};

// For seed 03: the tab lists are written in one place
exports._ownerTabs = { OWNER_TABS, PROCESS_TABS, STRUCTURE_TYPE_TABS, ARCHIVE_CREATOR_TABS };
