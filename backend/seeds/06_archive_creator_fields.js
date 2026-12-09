/**
 * The fields of an arkivbildare from migration 016 (Organisationskod, Etikettext, Topografiskt
 * namn, Alternativa namn). Seed 01 empties property_definitions and archive_creator_properties,
 * so the fields are added again here.
 * Idempotent: a field or placement that exists is left as it is.
 *
 * Run after 01_demo.js:  npm run seed
 */
const { _archiveCreatorFields } = require('../migrations/20261207000016_storage_and_creation');

exports.seed = async function (knex) {
  await _archiveCreatorFields.addArchiveCreatorFields(knex);
};
