/**
 * 017 – a structure belongs to its arkivbildare directly, and the tabs of an arkivbildare
 *
 * 1. structures.archive_creator_id: the arkivbildare a klassificeringsstruktur or an arkivschema
 *    belongs to. Until now a structure only reached its arkivbildare through an arkiv
 *    (archive_structures), so every klassificeringsstruktur needed an arkiv of its own or a
 *    hidden one. Now:
 *      klassificering  archive_creator_id, no arkiv
 *      arkivschema     archive_creator_id, and its arkiv in archive_structures (GV, LS): the arkiv
 *                      is a real unit with its own name and reference code, and the RA-EAD
 *                      export reads it
 *      forvaring       neither: a Förvaring belongs to no arkivbildare and no arkiv
 *    The same as Klara, where an arkivbildare has two separate tabs: Klassificeringsstrukturer
 *    and Ingående arkiv.
 *
 * 2. Data: every structure linked to an arkiv gets the arkiv's arkivbildare in the new column.
 *    Then the links of klassificeringsstrukturer and Förvaringar are removed, and an arkiv that
 *    is left without any structure is deleted: it only existed to reach the arkivbildare.
 *
 * 3. The tabs of an arkivbildare, as kunden listed them: Allmänt, Beskrivning, Ingående
 *    arkivbildare, Ingående arkiv, Klassificeringsstrukturer, Historik.
 *      - new tab kind 'archives': a list of the arkiv of an arkivbildare (Ingående arkiv)
 *      - new tab Historik with one long text field
 *      - Referenser is removed from the arkivbildare and from klassificering. The rows of
 *        property_tabs stay: a node type still uses Referenser.
 *
 * Changing the CHECK on property_tabs.kind is SQL Server only: SQLite cannot change a constraint,
 * and the tests build their SQLite schema themselves.
 */

// Ordered by sort_order in property_tabs: after the 10 tabs of 013 and 014.
const NEW_TABS = [
  { key: 'ingaende_arkiv', label: 'Ingående arkiv', kind: 'archives', sort_order: 11 },
  { key: 'historik',       label: 'Historik',       kind: 'fields',   sort_order: 12 },
];

const TAB_KINDS_BEFORE = ['fields', 'activities', 'children', 'diagram', 'structures'];
const TAB_KINDS_AFTER  = [...TAB_KINDS_BEFORE, 'archives'];

// The tabs of an arkivbildare after and before this migration (before = 014).
const ARCHIVE_CREATOR_TABS_AFTER = ['allmant', 'beskrivning', 'ingaende_arkivbildare', 'ingaende_arkiv',
  'klassificeringsstrukturer', 'historik'];
const ARCHIVE_CREATOR_TABS_BEFORE = ['allmant', 'beskrivning', 'ingaende_arkivbildare',
  'klassificeringsstrukturer', 'referenser'];

// The field on the Historik tab.
const HISTORIK_FIELD = { key: 'arkivbildarens_historik', label: 'Historik', data_type: 'longtext' };

const REFERENSER = 'referenser';
const DEFAULT_TAB = 'allmant';

const list = (values) => values.map((v) => `'${v}'`).join(',');
const isSqlServer = (knex) => knex.client.config.client === 'mssql';
const idOf = (row) => (typeof row === 'object' ? row.id : row);

/** Replaces the CHECK on property_tabs.kind with one that allows these kinds. */
async function allowTabKinds(knex, kinds) {
  if (!isSqlServer(knex)) return;
  await knex.raw('ALTER TABLE property_tabs DROP CONSTRAINT ck_property_tabs_kind');
  await knex.raw(`ALTER TABLE property_tabs ADD CONSTRAINT ck_property_tabs_kind
                  CHECK (kind IN (${list(kinds)}))`);
}

/** Sets the tab list of the arkivbildare: removes tabs not in the list, inserts or reorders the rest. */
async function setArchiveCreatorTabs(knex, keys) {
  await knex('archive_creator_tabs').whereNotIn('tab_key', keys).del();
  for (const [i, tab_key] of keys.entries()) {
    const sort_order = (i + 1) * 10;
    const updated = await knex('archive_creator_tabs').where({ tab_key }).update({ sort_order });
    if (!updated) await knex('archive_creator_tabs').insert({ tab_key, sort_order });
  }
}


exports.up = async function (knex) {

  // 1. The column. NO ACTION: an arkivbildare that has structures cannot be deleted.
  await knex.schema.alterTable('structures', (t) => {
    t.integer('archive_creator_id');
    t.foreign('archive_creator_id', 'fk_structures_archive_creator')
      .references('id').inTable('archive_creators').onDelete('NO ACTION');
    t.index(['archive_creator_id'], 'ix_structures_archive_creator');
  });

  // 2. Data. A structure linked to several arkiv takes the arkivbildare of the newest link,
  //    the same arkiv that the EAD export uses (loadStructure.ts loadArchive).
  const links = await knex('archive_structures as l')
    .join('archives as a', 'a.id', 'l.archive_id')
    .join('structures as s', 's.id', 'l.structure_id')
    .select('l.id', 'l.structure_id', 'l.archive_id', 'a.archive_creator_id', 's.structure_type')
    .orderBy([{ column: 'l.valid_from', order: 'desc' }, { column: 'a.id' }]);

  const done = new Set();
  for (const link of links) {
    if (link.structure_type === 'forvaring' || done.has(link.structure_id)) continue;
    done.add(link.structure_id);
    await knex('structures').where({ id: link.structure_id })
      .update({ archive_creator_id: link.archive_creator_id });
  }

  const removed = links.filter((l) => l.structure_type !== 'arkivschema');
  if (removed.length > 0) {
    await knex('archive_structures').whereIn('id', removed.map((l) => l.id)).del();

    const archiveIds = [...new Set(removed.map((l) => l.archive_id))];
    const stillUsed = new Set((await knex('archive_structures').whereIn('archive_id', archiveIds)
      .distinct('archive_id')).map((r) => r.archive_id));
    const unused = archiveIds.filter((id) => !stillUsed.has(id));
    if (unused.length > 0) await knex('archives').whereIn('id', unused).del();
  }

  // 3. The tabs of an arkivbildare
  await allowTabKinds(knex, TAB_KINDS_AFTER);
  for (const tab of NEW_TABS) {
    const exists = await knex('property_tabs').where({ key: tab.key }).first('key');
    if (!exists) await knex('property_tabs').insert({ ...tab, is_active: true });
  }

  let field = await knex('property_definitions').where({ key: HISTORIK_FIELD.key }).first('id');
  if (!field) {
    const [row] = await knex('property_definitions').insert(HISTORIK_FIELD, ['id']);
    field = { id: idOf(row) };
  }
  const placed = await knex('archive_creator_properties')
    .where({ property_definition_id: field.id }).first('property_definition_id');
  if (!placed) {
    await knex('archive_creator_properties').insert({
      property_definition_id: field.id, tab_key: 'historik', sort_order: 10,
    });
  }

  await setArchiveCreatorTabs(knex, ARCHIVE_CREATOR_TABS_AFTER);
  await knex('structure_type_tabs').where({ structure_type: 'klassificering', tab_key: REFERENSER }).del();
};


exports.down = async function (knex) {

  // 3. The tabs, as 014 left them
  await setArchiveCreatorTabs(knex, ARCHIVE_CREATOR_TABS_BEFORE);
  const hasReferenser = await knex('structure_type_tabs')
    .where({ structure_type: 'klassificering', tab_key: REFERENSER }).first();
  const klassTypeExists = await knex('structure_types').where({ code: 'klassificering' }).first('code');
  if (!hasReferenser && klassTypeExists) {
    await knex('structure_type_tabs').insert({ structure_type: 'klassificering', tab_key: REFERENSER, sort_order: 40 });
  }

  const field = await knex('property_definitions').where({ key: HISTORIK_FIELD.key }).first('id');
  if (field) {
    await knex('archive_creator_property_values').where({ property_definition_id: field.id }).del();
    await knex('archive_creator_properties').where({ property_definition_id: field.id }).del();
    await knex('property_definitions').where({ id: field.id }).del();
  }

  // A field an admin placed on one of the new tabs goes back to Allmänt
  const keys = NEW_TABS.map((tab) => tab.key);
  for (const table of ['node_type_properties', 'structure_type_properties', 'archive_creator_properties']) {
    await knex(table).whereIn('tab_key', keys).update({ tab_key: DEFAULT_TAB });
  }
  for (const table of ['node_type_tabs', 'structure_type_tabs', 'archive_creator_tabs']) {
    await knex(table).whereIn('tab_key', keys).del();
  }
  await knex('property_tabs').whereIn('key', keys).del();
  await allowTabKinds(knex, TAB_KINDS_BEFORE);

  // 2. Each structure with an arkivbildare but no arkiv is linked to an arkiv of that
  //    arkivbildare again, the oldest one, or a new one with the arkivbildare's name.
  const structures = await knex('structures as s')
    .join('archive_creators as c', 'c.id', 's.archive_creator_id')
    .whereNotExists(knex('archive_structures as l').whereRaw('l.structure_id = s.id').select('l.id'))
    .select('s.id', 's.archive_creator_id', 'c.name as creator_name', 's.created_by');

  for (const s of structures) {
    let archive = await knex('archives').where({ archive_creator_id: s.archive_creator_id })
      .orderBy('id').first('id');
    if (!archive) {
      const [row] = await knex('archives').insert({
        archive_creator_id: s.archive_creator_id, name: s.creator_name.slice(0, 500), is_published: false,
      }, ['id']);
      archive = { id: idOf(row) };
    }
    await knex('archive_structures').insert({ archive_id: archive.id, structure_id: s.id, created_by: s.created_by });
  }

  // 1. The column
  await knex.schema.alterTable('structures', (t) => {
    t.dropForeign('archive_creator_id', 'fk_structures_archive_creator');
    t.dropIndex(['archive_creator_id'], 'ix_structures_archive_creator');
    t.dropColumn('archive_creator_id');
  });
};
