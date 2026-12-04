/**
 * Fields on structures, from migration 015 (Beslut om fastställande on a klassificeringsstruktur,
 * tab Beskrivning). Seed 01 empties property_definitions and structure_type_properties, so the
 * fields are inserted again here.
 *
 * The list is written once, in the migration. Idempotent: a field or placement that exists is
 * left as it is.
 *
 * Run after 01_demo.js:  npm run seed
 */
const { _structureFields } = require('../migrations/20261204000015_structure_extras');

exports.seed = async function (knex) {
  await _structureFields.addStructureFields(knex);
};
