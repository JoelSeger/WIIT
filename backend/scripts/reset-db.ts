// Drops all tables and views, then migrates from scratch.
// Usage: npx tsx scripts/reset-db.ts
import { createInterface } from 'node:readline/promises';
import createKnex, { Knex } from 'knex';
import config from '../knexfile';

const environments = config as Record<string, Knex.Config>;
const knex = createKnex(environments[process.env.NODE_ENV || 'development']);

async function confirm(): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const { database, server } = environments[process.env.NODE_ENV || 'development'].connection as { database?: string; server?: string };
  const target = database ? `"${database}" on ${server}` : 'your database';
  const answer = await rl.question(`Are you sure you want to wipe ${target}? (y/N) `);
  rl.close();
  return answer.trim().toLowerCase() === 'y';
}

async function main(): Promise<void> {
  if (!(await confirm())) {
    console.log('Aborted, nothing changed');
    return;
  }

  // SQL Server can roll back drops, so a failure here leaves everything in place
  await knex.transaction(async (trx) => {
    // Foreign keys go first, so tables can be dropped in any order
    const foreignKeys: { schema: string; table: string; name: string }[] = await trx.raw(
      `SELECT SCHEMA_NAME(t.schema_id) AS [schema], t.name AS [table], f.name AS [name]
         FROM sys.foreign_keys f
         JOIN sys.tables t ON t.object_id = f.parent_object_id`
    );
    for (const { schema, table, name } of foreignKeys) {
      await trx.raw('ALTER TABLE ??.?? DROP CONSTRAINT ??', [schema, table, name]);
    }

    const objects: { schema: string; name: string; type: string }[] = await trx.raw(
      `SELECT SCHEMA_NAME(schema_id) AS [schema], name AS [name], type AS [type]
         FROM sys.objects
        WHERE type IN ('U', 'V') AND is_ms_shipped = 0
        ORDER BY CASE type WHEN 'V' THEN 0 ELSE 1 END`
    );
    for (const { schema, name, type } of objects) {
      const kind = type.trim() === 'V' ? 'VIEW' : 'TABLE';
      await trx.raw(`DROP ${kind} ??.??`, [schema, name]);
    }
  });

  await knex.migrate.latest();
  console.log('Database reset and migrated');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => knex.destroy());
