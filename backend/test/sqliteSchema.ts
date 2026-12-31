/**
 * The WIIT tables in SQLite, for tests that run without SQL Server.
 * Same columns as the MSSQL migrations 001–018, without MSSQL-only details
 * (filtered unique indexes, CHECK constraints, foreign keys).
 * Add a column here when a migration adds one.
 * The rows that the migrations themselves insert (structure types, tabs) are added too. They
 * are read from the migrations, so they can not drift apart.
 */

import type { Knex } from 'knex';

const { _dataSteps } = require('../migrations/20261119000013_shared_fields_and_tabs') as {
  _dataSteps: { TABS: Array<{ key: string; label: string; kind: string; sort_order: number }> };
};
const { _ownerTabs } = require('../migrations/20261204000014_tabs_per_owner') as {
  _ownerTabs: {
    OWNER_TABS: Array<{ key: string; label: string; kind: string; sort_order: number }>;
    STRUCTURE_TYPE_TABS: Record<string, string[]>;
    ARCHIVE_CREATOR_TABS: string[];
  };
};

const { up: migration016 } = require('../migrations/20261207000016_storage_and_creation') as {
  up: (knex: Knex) => Promise<void>;
};
const { up: migration017 } = require('../migrations/20261211000017_structure_archive_creator') as {
  up: (knex: Knex) => Promise<void>;
};
const { up: migration018 } = require('../migrations/20261212000018_sso_app_roles') as {
  up: (knex: Knex) => Promise<void>;
};

/// same as STRUCTURE_TYPES in migration 008 (that migration does not export them)
const STRUCTURE_TYPES = [
  { code: 'klassificering', name: 'Klassificeringsstruktur' },
  { code: 'arkivforteckning', name: 'Arkivförteckning' },
  { code: 'forvaring', name: 'Förvaring' },
];

const ordered = (keys: string[]) => keys.map((tab_key, i) => ({ tab_key, sort_order: (i + 1) * 10 }));

export async function createTables(knex: Knex): Promise<void> {
  const audit = (t: Knex.CreateTableBuilder): void => {
    t.datetime('created_at'); t.integer('created_by'); t.datetime('updated_at'); t.integer('updated_by');
  };
  await knex.schema.createTable('users', (t) => {
    t.increments('id'); t.string('ad_object_id'); t.string('username'); t.string('display_name');
    t.string('email'); t.boolean('is_active').defaultTo(true); t.datetime('last_login_at');
    t.datetime('created_at');
  });
  await knex.schema.createTable('archive_creators', (t) => {
    t.increments('id'); t.integer('parent_id'); t.string('creator_type').defaultTo('corporate'); t.string('name');
    t.integer('start_year'); t.integer('end_year'); t.text('description'); t.string('external_id');
    t.boolean('is_published').defaultTo(false); audit(t);
  });
  await knex.schema.createTable('archives', (t) => {
    t.increments('id'); t.integer('archive_creator_id'); t.string('reference_code'); t.string('name');
    t.integer('start_year'); t.integer('end_year'); t.text('description'); t.string('external_id');
    t.boolean('is_published').defaultTo(false); audit(t);
  });
  await knex.schema.createTable('structures', (t) => {
    t.increments('id'); t.string('code'); t.string('name'); t.string('structure_type'); t.text('description');
    t.date('valid_from'); t.date('valid_to'); t.boolean('is_published').defaultTo(false);
    t.string('agency_code'); t.string('agency_name'); t.string('language_code').defaultTo('swe'); t.string('license');
    t.string('version'); t.integer('previous_structure_id'); t.string('external_id'); audit(t);   // external_id: 008
    t.boolean('is_under_work').notNullable().defaultTo(false); t.boolean('is_listed_in_navigator').notNullable().defaultTo(true);   // 015
  });
  await knex.schema.createTable('structure_types', (t) => {          // migration 008
    t.string('code').primary(); t.string('name'); t.text('description'); t.boolean('is_active').defaultTo(true);
  });
  await knex('structure_types').insert(STRUCTURE_TYPES);
  await knex.schema.createTable('archive_structures', (t) => {
    t.increments('id'); t.integer('archive_id'); t.integer('structure_id');
    t.date('valid_from'); t.date('valid_to'); t.datetime('created_at'); t.integer('created_by');
  });
  await knex.schema.createTable('node_types', (t) => {
    t.increments('id'); t.string('code'); t.string('name'); t.string('structure_type');
    t.string('ead_level'); t.string('ead_otherlevel'); t.string('ead_unit_description');   // 010
    t.text('description');
    t.boolean('is_active').defaultTo(true);
    t.boolean('can_be_root').notNullable().defaultTo(false); t.boolean('has_activities').notNullable().defaultTo(false);   // 012
    t.boolean('reference_code_unique_in_structure').notNullable().defaultTo(false); t.string('reference_code_prefix');   // 020
  });
  await knex.schema.createTable('node_type_rules', (t) => { t.integer('parent_type_id'); t.integer('child_type_id'); });
  await knex.schema.createTable('nodes', (t) => {
    t.increments('id'); t.integer('structure_id'); t.integer('parent_id'); t.integer('node_type_id');
    t.string('reference_code'); t.string('previous_reference_code'); t.string('title');
    t.integer('sort_order').defaultTo(0); t.boolean('is_published').defaultTo(false); t.string('external_id');
    t.date('valid_from'); t.date('valid_to'); t.text('description'); t.string('portal_url');
    t.datetime('source_updated_at'); t.string('source_updated_by'); audit(t);   // source_updated_*: 008
    t.string('record_group_external_id');   // 022
  });

  // 013: a field no longer belongs to one node type. node_type_id, sort_order, is_required, tab_key
  // and group_key moved to node_type_properties (and the *_properties tables of 014)
  await knex.schema.createTable('property_definitions', (t) => {
    t.increments('id'); t.string('key'); t.string('label'); t.string('data_type');
    t.boolean('is_public').defaultTo(true); t.string('ead_element'); t.text('help_text');
    t.boolean('is_active').defaultTo(true); t.boolean('is_repeatable').defaultTo(false);   // 008
    t.boolean('has_own_published').defaultTo(false);   // 011
  });
  await knex.schema.createTable('property_tabs', (t) => {           // migrations 013 and 014
    t.string('key').primary(); t.string('label'); t.string('kind').defaultTo('fields');
    t.integer('sort_order').defaultTo(0); t.boolean('is_active').defaultTo(true);
  });
  await knex('property_tabs').insert([..._dataSteps.TABS, ..._ownerTabs.OWNER_TABS].map((tab) => ({ ...tab, is_active: true })));

  /// where a field is shown per owner (013 for node types, 014 for structure types and arkivbildare)
  const placement = (t: Knex.CreateTableBuilder): void => {
    t.integer('property_definition_id'); t.string('tab_key').defaultTo('allmant'); t.string('group_key');
    t.integer('sort_order').defaultTo(0); t.boolean('is_required').defaultTo(false); t.string('label_override');
  };
  await knex.schema.createTable('node_type_properties', (t) => {
    t.integer('node_type_id'); placement(t); t.primary(['node_type_id', 'property_definition_id']);
  });
  await knex.schema.createTable('structure_type_properties', (t) => {
    t.string('structure_type'); placement(t); t.primary(['structure_type', 'property_definition_id']);
  });
  await knex.schema.createTable('archive_creator_properties', (t) => {
    placement(t); t.primary(['property_definition_id']);
  });

  // which tabs each owner shows (014)
  await knex.schema.createTable('node_type_tabs', (t) => {
    t.integer('node_type_id'); t.string('tab_key'); t.integer('sort_order').defaultTo(0); t.primary(['node_type_id', 'tab_key']);
  });
  await knex.schema.createTable('structure_type_tabs', (t) => {
    t.string('structure_type'); t.string('tab_key'); t.integer('sort_order').defaultTo(0); t.primary(['structure_type', 'tab_key']);
  });
  await knex.schema.createTable('archive_creator_tabs', (t) => {
    t.string('tab_key').primary(); t.integer('sort_order').defaultTo(0);
  });
  for (const [structure_type, tabs] of Object.entries(_ownerTabs.STRUCTURE_TYPE_TABS)) {
    await knex('structure_type_tabs').insert(ordered(tabs).map((r) => ({ structure_type, ...r })));
  }
  await knex('archive_creator_tabs').insert(ordered(_ownerTabs.ARCHIVE_CREATOR_TABS));

  ////values on structures and arkivbildare (014), same columns as node_property_values
  const values = (t: Knex.CreateTableBuilder): void => {
    t.integer('property_definition_id'); t.text('value_text'); t.decimal('value_number'); t.date('value_date');
    t.boolean('value_boolean'); t.integer('value_order').defaultTo(0); t.boolean('is_own'); t.text('published_text');
    t.datetime('updated_at'); t.integer('updated_by');
  };
  await knex.schema.createTable('structure_property_values', (t) => { t.increments('id'); t.integer('structure_id'); values(t); });
  await knex.schema.createTable('archive_creator_property_values', (t) => { t.increments('id'); t.integer('archive_creator_id'); values(t); });
  await knex.schema.createTable('property_options', (t) => {          // migration 009
    t.increments('id'); t.integer('property_definition_id'); t.string('value');
    t.integer('sort_order').defaultTo(0); t.boolean('is_active').defaultTo(true);
  });
  await knex.schema.createTable('node_property_values', (t) => {
    t.increments('id'); t.integer('node_id'); t.integer('property_definition_id'); t.text('value_text');
    t.decimal('value_number'); t.date('value_date'); t.boolean('value_boolean'); t.integer('updated_by');
    t.integer('value_order').defaultTo(0); t.datetime('updated_at');   // value_order: 008
    t.boolean('is_own'); t.text('published_text');   // 011
  });
  await knex.schema.createTable('node_activities', (t) => {       // migration 011
    t.increments('id'); t.integer('node_id'); t.string('name'); t.text('description');
    t.integer('structure_unit_node_id'); t.string('structure_unit_text'); t.integer('sort_order').defaultTo(0);
  });
  await knex.schema.createTable('node_activity_handlingstyp', (t) => { // migration 011
    t.integer('activity_id'); t.integer('handlingstyp_node_id'); t.primary(['activity_id', 'handlingstyp_node_id']);
  });
  await knex.schema.createTable('relation_types', (t) => {
    t.increments('id'); t.string('code'); t.string('name'); t.string('inverse_name'); t.string('ead_element'); t.boolean('is_active').defaultTo(true);
  });
  await knex.schema.createTable('node_relations', (t) => {
    t.increments('id'); t.integer('relation_type_id'); t.integer('from_node_id'); t.integer('to_node_id'); t.integer('created_by');
    t.date('valid_from'); t.date('valid_to'); t.text('note'); t.datetime('created_at');
  });
  await knex.schema.createTable('ad_group_roles', (t) => { t.increments('id'); t.string('ad_group'); t.string('role'); t.integer('structure_id'); });
  await knex.schema.createTable('change_log', (t) => {       // migration 005
    t.increments('id'); t.string('entity_type').notNullable(); t.integer('entity_id').notNullable();
    t.integer('structure_id'); t.string('action').notNullable(); t.text('old_value'); t.text('new_value');
    t.text('comment'); t.integer('changed_by'); t.datetime('changed_at').notNullable().defaultTo(knex.fn.now());
  });
  await knex.schema.createTable('structure_versions', (t) => { t.increments('id'); });
  await knex.schema.createTable('transfer_jobs', (t) => {
    t.increments('id'); t.string('direction'); t.string('format'); t.integer('structure_id'); t.string('file_name');
    t.string('status'); t.integer('node_count'); t.text('message'); t.datetime('started_at'); t.datetime('finished_at');
    t.integer('created_by');
  });

  await migration016(knex);

  /* 017 and 018: structures.archive_creator_id, the tabs Ingående arkiv and
  Historik of an arkivbildare (the check on property_tabs.kind is skipped),
  and the ad_group_roles rows Admin and Editor for the MAU login*/
  await migration017(knex);
  await migration018(knex);
}
