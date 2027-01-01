/**
 * 022 – the node type Handlingsslag is removed
 *
 * Since 021 a handlingsslag is two fields on the process, and now the EAD import fills them
 * instead of making a node. So the node type is not used any more.
 *
 * 1. nodes.record_group_external_id: the id of the handlingsslag in Klara (HS…). The handlingsslag
 *    has no row of its own, so its id is kept on the process. It is a column and not a field,
 *    because nobody should see or edit it in the form. The EAD3 export writes it back as @id.
 * 2. The node type Handlingsslag, with its rules, fields and tabs.
 *
 * The migration stops if there are nodes of the type. They are not moved here: the structure
 * they lie in is imported again instead, which also gives the names, descriptions and ids.
 *
 * The type is found by its EAD values, not by code (same as 021).
 */
const TYPE = { structure_type: 'klassificering', ead_level: 'otherlevel', ead_otherlevel: 'recordgroup' };

/** Tables with rows that belong to a node type, and the columns that point at it. */
const TYPE_TABLES = [
  { table: 'node_type_rules',      columns: ['parent_type_id', 'child_type_id'] },
  { table: 'node_type_properties', columns: ['node_type_id'] },
  { table: 'node_type_tabs',       columns: ['node_type_id'] },
  { table: 'relation_type_rules',  columns: ['from_node_type_id'] },
];

/** SQL Server returns an inserted row as { id }, SQLite can return the id itself (same as 016). */
const idOf = (row) => (typeof row === 'object' ? row.id : row);

/** Stops the migration, with the structures that have to be removed first. */
async function stopIfUsed(knex, typeIds) {
  const used = await knex('nodes as n')
    .join('structures as s', 's.id', 'n.structure_id')
    .whereIn('n.node_type_id', typeIds)
    .groupBy('s.id', 's.name')
    .select('s.id', 's.name')
    .count({ n: '*' });
  if (!used.length) return;

  const list = used.map((s) => `"${s.name}" (id ${s.id}): ${s.n} noder`).join(', ');
  throw new Error(
    `Nodtypen Handlingsslag kan inte tas bort, den används fortfarande i ${list}. ` +
    'Ta bort strukturen, kör migrationen igen och importera sedan om filen.');
}

exports.up = async function (knex) {
  const typeIds = await knex('node_types').where(TYPE).pluck('id');
  await stopIfUsed(knex, typeIds);   // before anything is changed

  // 1. The id from Klara
  await knex.schema.alterTable('nodes', (t) => {
    t.string('record_group_external_id', 255);
  });

  // 2. The node type. The rows that point at it first
  for (const { table, columns } of TYPE_TABLES) {
    for (const column of columns) await knex(table).whereIn(column, typeIds).del();
  }
  await knex('node_types').whereIn('id', typeIds).del();
};

exports.down = async function (knex) {
  // 2. The type and its rule Handlingsslag -> Handlingstyp, as they were after 021. The fields it
  //    had are not put back: they came from seed 02, not from a migration.
  const exists = await knex('node_types').where(TYPE).first('id');
  if (!exists) {
    const [row] = await knex('node_types')
      .insert({ ...TYPE, code: 'handlingsslag', name: 'Handlingsslag' }, ['id']);
    const childIds = await knex('node_types')
      .where({ structure_type: 'klassificering', ead_otherlevel: 'recordtype' }).pluck('id');
    for (const child_type_id of childIds) {
      await knex('node_type_rules').insert({ parent_type_id: idOf(row), child_type_id });
    }
  }

  // 1.
  await knex.schema.alterTable('nodes', (t) => {
    t.dropColumn('record_group_external_id');
  });
};
