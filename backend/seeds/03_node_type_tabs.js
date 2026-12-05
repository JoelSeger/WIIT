/**
 * Which tabs a node type shows (node_type_tabs, migration 014).
 *
 * Seed 01 empties node_type_tabs, because it deletes and creates the node types again (they get
 * new ids). This seed puts the tab list back, the same way migration 014 does it:
 *   Process: Allmänt, Handlingsslag, Handlingstyper, Aktiviteter  (kunden 2026-11-24)
 *
 * The list is written once, in migration 014 (_ownerTabs), so the seed and the migration cannot
 * drift apart.
 *
 * structure_type_tabs and archive_creator_tabs are not touched: seed 01 does not empty them, so
 * the rows from migration 014 (or what an admin has changed) stay as they are.
 *
 * Idempotent: a tab a node type already has is left as it is.
 *
 * Run after 01_demo.js:  npm run seed
 */
const { _ownerTabs } = require('../migrations/20261204000014_tabs_per_owner');

exports.seed = async function (knex) {
  const { PROCESS_TABS } = _ownerTabs;
  const processTypes = await knex('node_types').where({ code: 'process' }).select('id');

  for (const { id } of processTypes) {
    const existing = new Set(
      (await knex('node_type_tabs').where({ node_type_id: id }).select('tab_key')).map((r) => r.tab_key),
    );
    const rows = PROCESS_TABS
      .map((tab_key, i) => ({ node_type_id: id, tab_key, sort_order: (i + 1) * 10 }))
      .filter((row) => !existing.has(row.tab_key));

    if (rows.length > 0) await knex('node_type_tabs').insert(rows);
  }
};
