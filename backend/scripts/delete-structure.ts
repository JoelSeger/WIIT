/**
 * Delete ONE structure with all its nodes from the local dev database, and keep everything else.
 * Made for getting rid of a test import without running the seed (the seed empties the database).
 *
 * Run from the backend folder:
 *   npx tsx scripts/delete-structure.ts             list the structures and their ids
 *   npx tsx scripts/delete-structure.ts 3           show what would be deleted, delete nothing
 *   npx tsx scripts/delete-structure.ts 3 --yes     delete structure 3
 *
 * Everything runs in one transaction: if a step fails, nothing is deleted.
 */
import 'dotenv/config';
import knexLib, { type Knex } from 'knex';
import knexConfig from '../knexfile';

interface StructureRow {
  id: number;
  name: string;
  type: string;
  version: string | null;
  external_id: string | null;
  nodes: number;
}

/** All structures with their number of nodes. external_id is only set on imported structures. */
export async function listStructures(knex: Knex): Promise<StructureRow[]> {
  const rows = await knex('structures')
    .select('id', 'name', 'structure_type as type', 'version', 'external_id')
    .orderBy('id');
  const counts: { structure_id?: number; n?: string | number }[] =
    await knex('nodes').select('structure_id').count({ n: '*' }).groupBy('structure_id');
  const nodesOf = new Map(counts.map((c) => [Number(c.structure_id), Number(c.n)]));
  return rows.map((r) => ({ ...r, nodes: nodesOf.get(r.id) ?? 0 }));
}

/** Delete one structure and everything that belongs to it. Returns the number of deleted nodes. */
export async function deleteStructure(knex: Knex, id: number): Promise<number> {
  return knex.transaction(async (trx) => {
    // A subquery, not a list of ids: SQL Server allows at most 2100 parameters in one query
    const nodeIds = () => trx('nodes').where({ structure_id: id }).select('id');

    // 1. Links to and from the nodes, also from nodes in other structures (förvaras i …)
    await trx('node_relations')
      .whereIn('from_node_id', nodeIds()).orWhereIn('to_node_id', nodeIds()).del();

    // 2. Activities. Those in other structures are kept, but lose their link to these nodes
    await trx('node_activity_handlingstyp').whereIn('handlingstyp_node_id', nodeIds()).del();
    await trx('node_activities').whereIn('node_id', nodeIds()).del();
    await trx('node_activities').whereIn('structure_unit_node_id', nodeIds())
      .update({ structure_unit_node_id: null });

    // 3. The nodes, all in one statement. The database checks "a parent with children cannot be
    //    deleted" when the statement is done, and then the children are gone too.
    //    The field values of the nodes go with them (ON DELETE CASCADE)
    const deleted = await trx('nodes').where({ structure_id: id }).del();

    // 4. What points at the structure itself
    await trx('archive_structures').where({ structure_id: id }).del();
    await trx('structure_versions').where({ structure_id: id }).del();
    await trx('transfer_jobs').where({ structure_id: id }).del();
    await trx('structures').where({ previous_structure_id: id }).update({ previous_structure_id: null });

    // 5. The structure. Its own field values go with it (ON DELETE CASCADE)
    await trx('structures').where({ id }).del();
    return deleted;
  });
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') throw new Error('Only for the local dev database');

  const [idText, flag] = process.argv.slice(2);
  const knex = knexLib(knexConfig.development!);
  try {
    const structures = await listStructures(knex);
    if (idText === undefined) {
      console.table(structures);
      console.log('Delete one with: npx tsx scripts/delete-structure.ts <id> --yes');
      return;
    }

    const structure = structures.find((s) => s.id === Number(idText));
    if (!structure) throw new Error(`There is no structure with id ${idText}`);

    const label = `${structure.name} (id ${structure.id}, ${structure.type}, ${structure.nodes} nodes)`;
    if (flag !== '--yes') {
      console.log(`Would delete: ${label}`);
      console.log(`Nothing is deleted yet. Run again with --yes: npx tsx scripts/delete-structure.ts ${structure.id} --yes`);
      return;
    }

    await deleteStructure(knex, structure.id);
    console.log(`Deleted: ${label}`);
  } finally {
    await knex.destroy();
  }
}

// Only when run as a script
if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
