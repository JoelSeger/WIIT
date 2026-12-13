/**
 * 015 – Under arbete, Listas i navigatorn and the Beskrivning fields of a klassificeringsstruktur
 *       (asked for by Lilas, 2026-12-03, for Edit structure)
 *
 * Builds on 014 (structure_type_properties, structure_property_values).
 *
 * 1. Two check boxes on a structure, on its Allmänt tab as in Klara:
 *      structures.is_under_work           "Under arbete"         default false
 *      structures.is_listed_in_navigator  "Listas i navigatorn"  default true
 *    Columns, not fields: every structure has them, and the code (the tree, the public list)
 *    needs to filter on them.
 *
 * 2. The Beskrivning tab of a klassificeringsstruktur, as in Klara: three fields with Eget and
 *    Publicerad (has_own_published), placed on klassificering in structure_type_properties.
 *    Ordinary fields, so an admin can change or add more under Inställningar. The values go in
 *    structure_property_values (014), which already has value_date, is_own and published_text.
 *    Seed 04 inserts the same fields again after `npm run seed` (seed 01 empties the tables).
 *
 * Only plain schema and query builder: runs on SQL Server and on SQLite.
 */

// Fields on structures (2), per structure type. Klara: Klassificeringsstruktur, tab Beskrivning.
const STRUCTURE_FIELDS = {
  klassificering: [
    { key: 'beslut_om_faststallande',       label: 'Beslut om fastställande',        data_type: 'text' },
    { key: 'beslut_om_faststallande_datum', label: 'Beslut om fastställande, datum', data_type: 'date' },
    { key: 'beslut_om_faststallande_lank',  label: 'Beslut om fastställande, länk',  data_type: 'url' },
  ],
};
const STRUCTURE_FIELDS_TAB = 'beskrivning';
const FIELD_KEYS = Object.values(STRUCTURE_FIELDS).flat().map((f) => f.key);

/** MSSQL returns the inserted row as { id }, SQLite as the id itself. */
const idOf = (row) => (typeof row === 'object' ? row.id : row);

/**
 * 2. The fields of a structure type and their placement.
 * Idempotent, because seed 04 calls it too: a field that exists is placed, not created again,
 * and a placement that exists is left as it is (an admin may have moved it).
 * A structure type that does not exist is skipped.
 */
async function addStructureFields(knex) {
  const types = new Set((await knex('structure_types').select('code')).map((r) => r.code));
  for (const [structureType, fields] of Object.entries(STRUCTURE_FIELDS)) {
    if (!types.has(structureType)) continue;
    for (const [i, f] of fields.entries()) {
      let def = await knex('property_definitions').where({ key: f.key }).first('id');
      if (!def) {
        const [row] = await knex('property_definitions').insert({
          key: f.key, label: f.label, data_type: f.data_type, has_own_published: true,
        }, ['id']);
        def = { id: idOf(row) };
      }
      const placed = await knex('structure_type_properties')
          .where({ structure_type: structureType, property_definition_id: def.id }).first('structure_type');
      if (!placed) {
        await knex('structure_type_properties').insert({
          structure_type: structureType, property_definition_id: def.id,
          tab_key: STRUCTURE_FIELDS_TAB, sort_order: (i + 1) * 10,
        });
      }
    }
  }
}


exports.up = async function (knex) {
  // 1. Under arbete, Listas i navigatorn
  await knex.schema.alterTable('structures', (t) => {
    t.boolean('is_under_work').notNullable().defaultTo(false);
    t.boolean('is_listed_in_navigator').notNullable().defaultTo(true);
  });

  // 2. Beslut om fastställande on klassificering
  await addStructureFields(knex);
};


exports.down = async function (knex) {
  // 2. The values and placements on structures, then the fields. A field an admin has also put
  //    on a node type (or on an arkivbildare) is still in use there and is kept.
  const ids = await knex('property_definitions').whereIn('key', FIELD_KEYS).pluck('id');
  if (ids.length) {
    await knex('structure_property_values').whereIn('property_definition_id', ids).del();
    await knex('structure_type_properties').whereIn('property_definition_id', ids).del();
    for (const id of ids) {
      const used = await knex('node_type_properties').where({ property_definition_id: id }).first('node_type_id')
          || await knex('node_property_values').where({ property_definition_id: id }).first('id')
          || await knex('archive_creator_properties').where({ property_definition_id: id }).first('property_definition_id')
          || await knex('archive_creator_property_values').where({ property_definition_id: id }).first('id');
      if (used) continue;
      await knex('property_options').where({ property_definition_id: id }).del();
      await knex('property_definitions').where({ id }).del();
    }
  }

  // 1
  await knex.schema.alterTable('structures', (t) => {
    t.dropColumn('is_listed_in_navigator');   // Knex drops the DEFAULT constraints first
    t.dropColumn('is_under_work');
  });
};

// For seed 04: the field list is written in one place
exports._structureFields = { STRUCTURE_FIELDS, addStructureFields };
