/**
 * The rules from migration 016 part 6: which node type may have which relation (a handlingstyp
 * förvaras i a node in a Förvaring). Seed 01 empties relation_type_rules and inserts its own
 * relation types with new ids, so the rules are added again here.
 * Idempotent: a rule that exists is left as it is.
 *
 * Run after 01_demo.js and 05_node_types.js:  npm run seed
 */
const { _relationTypeRules } = require('../migrations/20261207000016_storage_and_creation');

exports.seed = async function (knex) {
  await _relationTypeRules.addRelationTypeRules(knex);
};
