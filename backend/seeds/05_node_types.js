/**
 * The node types and their rules from migration 016: the FE-typer of a Förvaring and the levels
 * of a klassificeringsstruktur. Seed 01 empties node_types and inserts its own demo types
 * (without Arkivpaket and some rules), so the full lists are added again here.
 * Idempotent: a type or rule that exists is left as it is.
 *
 * Run after 01_demo.js:  npm run seed
 */
const { _nodeTypes } = require('../migrations/20261207000016_storage_and_creation');

exports.seed = async function (knex) {
  await _nodeTypes.addAllNodeTypes(knex);
};
