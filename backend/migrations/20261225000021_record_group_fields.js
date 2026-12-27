/**
 * 021 – handlingsslag is a tab on the process
 *
 * Kunden (2026-12-22): the process describes what is done, the handlingsslag is the collection
 * of all handlingar in it. It is a tab with a name and a description, not a level in the tree.
 *
 * 1. Two fields on the Handlingsslag tab. The tab itself exists since 013, but a form only shows
 *    tabs that have fields, so it was never visible on a process.
 *    Processgrupp gets them too: in Klara a processgrupp can also have a handlingsslag.
 * 2. A handlingsslag can no longer be created as a node under a process or a processgrupp.
 *
 * The node type Handlingsslag is kept, because the EAD import still uses it. It can be removed
 * when the import fills the fields instead.
 *
 * The node types are found by their EAD values, not by code: the import can have given a type
 * another code ("process_2" if "process" was taken).
 */
const TAB = 'handlingsslag';
const UNITS = ['Process', 'Processgrupp'];

// The labels name the handlingsslag, because the detail view shows fields without their tab
const FIELDS = [
  { key: 'handlingsslag_namn',        label: 'Handlingsslagets namn',        data_type: 'text' },
  { key: 'handlingsslag_beskrivning', label: 'Handlingsslagets beskrivning', data_type: 'longtext' },
];

/** SQL Server returns an inserted row as { id }, SQLite can return the id itself (same as 016). */
const idOf = (row) => (typeof row === 'object' ? row.id : row);

const unitTypeIds = (knex, units) => knex('node_types')
  .where({ structure_type: 'klassificering', ead_otherlevel: 'structuralunit' })
  .whereIn('ead_unit_description', units)
  .pluck('id');

const recordGroupTypeIds = (knex) => knex('node_types')
  .where({ structure_type: 'klassificering', ead_otherlevel: 'recordgroup' })
  .pluck('id');

/** The fields and where they are shown (1). Adds only what is missing. Exported for seed 01. */
async function addRecordGroupFields(knex) {
  const typeIds = await unitTypeIds(knex, UNITS);

  for (const [i, field] of FIELDS.entries()) {
    let def = await knex('property_definitions').where({ key: field.key }).first('id');
    if (!def) {
      const [row] = await knex('property_definitions').insert(field, ['id']);
      def = { id: idOf(row) };
    }

    for (const node_type_id of typeIds) {
      const link = { node_type_id, property_definition_id: def.id };
      const placed = await knex('node_type_properties').where(link).first('node_type_id');
      if (!placed) await knex('node_type_properties').insert({ ...link, tab_key: TAB, sort_order: i + 1 });
    }
  }
}

exports.up = async function (knex) {
  // 1. The fields
  await addRecordGroupFields(knex);

  // 2. No new handlingsslag nodes. Nodes that exist are not touched
  await knex('node_type_rules')
    .whereIn('parent_type_id', await unitTypeIds(knex, UNITS))
    .whereIn('child_type_id', await recordGroupTypeIds(knex))
    .del();
};

exports.down = async function (knex) {
  // 2. Back under process, where the rule came from (seed 01 and the import)
  const children = await recordGroupTypeIds(knex);
  for (const parent_type_id of await unitTypeIds(knex, ['Process'])) {
    for (const child_type_id of children) {
      // The import can have added the rule again
      const rule = { parent_type_id, child_type_id };
      const exists = await knex('node_type_rules').where(rule).first('parent_type_id');
      if (!exists) await knex('node_type_rules').insert(rule);
    }
  }

  // 1. The values first: they point at the fields
  const ids = await knex('property_definitions').whereIn('key', FIELDS.map((f) => f.key)).pluck('id');
  await knex('node_property_values').whereIn('property_definition_id', ids).del();
  await knex('node_type_properties').whereIn('property_definition_id', ids).del();
  await knex('property_definitions').whereIn('id', ids).del();
};

// For seed 01: the fields are written in one place
exports._recordGroupFields = { addRecordGroupFields };
