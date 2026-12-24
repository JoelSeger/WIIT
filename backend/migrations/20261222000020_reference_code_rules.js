/**
 * 020 – rules for the reference code (beteckning) of a node type
 *
 * node_types
 *   reference_code_unique_in_structure
 *       true  = the code may exist only once in the whole structure (2.3.1)
 *       false = the code only has to be unique under the same parent (HT1 under every process)
 *   reference_code_prefix
 *       What the codes of this type start with, e.g. HT for HT1, HT2. NULL = the code is built
 *       from the code of the parent (2.3 gives 2.3.1). Only used to suggest the next code.
 *
 * Both are data on the node type, so no type codes have to be written in the services.
 *
 * The levels above handlingstyp are found by ead_otherlevel, not by code: the EAD import can
 * have given a type another code ("process_2" if "process" was taken).
 *
 * The index uq_nodes_parent_reference_code (migration 008) is kept. It is the lowest demand,
 * the same for every type. The stricter rule is checked in the service.
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('node_types', (t) => {
    t.boolean('reference_code_unique_in_structure').notNullable().defaultTo(false);
    t.string('reference_code_prefix', 20);
  });

  // Verksamhetsområde, processgrupp and process
  await knex('node_types')
    .where({ structure_type: 'klassificering', ead_otherlevel: 'structuralunit' })
    .update({ reference_code_unique_in_structure: true });

  // Handlingstyp
  await knex('node_types')
    .where({ structure_type: 'klassificering', ead_otherlevel: 'recordtype' })
    .update({ reference_code_prefix: 'HT' });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('node_types', (t) => {
    t.dropColumn('reference_code_prefix');
    t.dropColumn('reference_code_unique_in_structure');
  });
};
