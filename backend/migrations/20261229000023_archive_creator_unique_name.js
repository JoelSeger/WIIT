/**
 * 023 – no two arkivbildare with the same name under the same parent
 *
 * The service checks this already (assertNameFree), but two people who save at the same moment can
 * both pass that check, and so can a row that is written directly in the database. The index stops
 * them. The same name under different parents is still allowed.
 *
 * Raw SQL and not t.unique(): on SQL Server Knex leaves out rows where a column is NULL, and
 * parent_id is NULL for every arkivbildare at the top level. Without that filter SQL Server counts
 * NULL as one value, so the top level is one parent, the same as in the service.
 *
 * The migration stops if there are duplicates. Which one to keep or rename is for the user to decide.
 */
const INDEX = 'uq_archive_creators_parent_name';

/** Stops the migration, with the names that have to be changed first. */
async function stopIfDuplicates(knex) {
  const duplicates = await knex('archive_creators')
    .groupBy('parent_id', 'name')
    .havingRaw('COUNT(*) > 1')
    .select('parent_id', 'name')
    .count({ n: '*' });
  if (!duplicates.length) return;

  const list = duplicates
    .map((d) => `"${d.name}" (${d.n} stycken ${d.parent_id === null ? 'på översta nivån' : `under arkivbildare ${d.parent_id}`})`)
    .join(', ');
  throw new Error(
    `Det finns flera arkivbildare med samma namn: ${list}. ` +
    'Byt namn på eller ta bort dubbletterna och kör migrationen igen.');
}

exports.up = async function (knex) {
  await stopIfDuplicates(knex);
  await knex.raw(`CREATE UNIQUE INDEX ${INDEX} ON archive_creators (parent_id, name)`);
};

exports.down = async function (knex) {
  await knex.schema.alterTable('archive_creators', (t) => {
    t.dropIndex(['parent_id', 'name'], INDEX);
  });
};
