/**
 * 016 – creating structures and Förvaring
 *
 * 1. Structure type arkivforteckning is renamed arkivschema (Allmänna arkivschemat).
 *    In Klara "Arkivförteckning" is the name of a Förvaring, so the old code was confusing.
 * 2. The relation type forvaras_i: a handlingstyp is kept in a level of a Förvaring.
 *    Until now only seed 01 inserted it, so a real database (never seeded) did not have it.
 * 3. The FE-typer (node types of a Förvaring) and which may lie under which, as in Klara.
 * 4. The levels of a klassificeringsstruktur and which may lie under which. Until now only the
 *    EAD import and seed 01 created them, so in a new database a new, empty IHP could not get
 *    a single node. A handlingstyp lies directly under its process: handlingsslag becomes
 *    fields on the process. The old type Handlingsslag and its rules are
 *    not touched here; that belongs to the change of the import.
 *
 * 3 and 4 find a node type the way the EAD import does (eadImport.ts findNodeType), or create
 * it, so the import uses these types instead of making new ones.
 *
 * Only plain schema and query builder: runs on SQL Server and on SQLite.
 */

// Every column that points at structure_types.code (found in migrations 008 and 014).
const TYPE_COLUMNS = [
  { table: 'structures',                column: 'structure_type' },
  { table: 'node_types',                column: 'structure_type' },
  { table: 'structure_type_tabs',       column: 'structure_type' },
  { table: 'structure_type_properties', column: 'structure_type' },
];

// The relation "förvaras i" (2). Same values as seed 01, so the EAD export works as it does.
const FORVARAS_I = {
  code: 'forvaras_i', name: 'förvaras i', inverse_name: 'innehåller', ead_element: 'physloc',
};

// FE-typer (3), as in Klara. ead_otherlevel is the value in Klara's export. description = Klara's text.
const FE_TYPES = [
  { code: 'strukturenhet',     name: 'Strukturenhet',     ead_otherlevel: 'Strukturenhet',     can_be_root: true,
    description: 'Logisk förvaringsenhet' },
  { code: 'verksamhetssystem', name: 'Verksamhetssystem', ead_otherlevel: 'Verksamhetssystem', can_be_root: true },
  { code: 'svit',              name: 'Svit',              ead_otherlevel: 'Svit',
    description: 'Logisk förvaringsenhet som representerar ett system eller annan avgränsad verksamhetsinformation' },
  { code: 'arkivbox',          name: 'Arkivbox',          ead_otherlevel: 'Arkivbox',
    description: 'Fysisk förvaringsenhet' },
  { code: 'arkivpaket',        name: 'Arkivpaket',        ead_otherlevel: 'Arkivpaket',
    description: 'Digital förvaringsenhet' },
];

// Which FE-typ may lie directly under which (3): parent code, then child codes.
// Klara's FE-typer, no exceptions.
const FE_RULES = {
  strukturenhet: ['strukturenhet', 'svit', 'verksamhetssystem'],
  svit:          ['arkivbox', 'arkivpaket'],
};

// Levels of a klassificeringsstruktur (4), the same values as seed 01. Klara exports the first
// three as otherlevel="structuralunit" and tells them apart with
// <didnote localtype="structuralunitdescription">, which the import keeps in ead_unit_description.
const SU = 'structuralunit';
const KLASS_TYPES = [
  { code: 'verksamhetsomrade', name: 'Verksamhetsområde', ead_otherlevel: SU, ead_unit_description: 'Verksamhetsområde',
    can_be_root: true },
  { code: 'processgrupp',      name: 'Processgrupp',      ead_otherlevel: SU, ead_unit_description: 'Processgrupp' },
  { code: 'process',           name: 'Process',           ead_otherlevel: SU, ead_unit_description: 'Process',
    has_activities: true },
  { code: 'handlingstyp',      name: 'Handlingstyp',      ead_otherlevel: 'recordtype' },
];

// Which level may lie directly under which (4). Counted in Klara's export KS_IHP.ead3:
// a processgrupp can lie in a processgrupp (15 times). Handlingstyp directly under Process.
const KLASS_RULES = {
  verksamhetsomrade: ['processgrupp'],
  processgrupp:      ['processgrupp', 'process'],
  process:           ['handlingstyp'],
};

/** Renames a structure type: new row, move every row that uses it, delete the old row (1). */
async function renameStructureType(knex, fromCode, to) {
  const old = await knex('structure_types').where({ code: fromCode }).first();
  if (!old) return;

  await knex('structure_types').insert({ ...old, code: to.code, name: to.name });

  for (const { table, column } of TYPE_COLUMNS) {
    await knex(table).where(column, fromCode).update({ [column]: to.code });
  }

  await knex('structure_types').where({ code: fromCode }).del();
}

/** Adds a relation type unless it already exists (2). */
async function addRelationType(knex, type) {
  const exists = await knex('relation_types').where({ code: type.code }).first('id');
  if (!exists) await knex('relation_types').insert(type);
}

/** Removes a relation type, but only if no link uses it (2, down). */
async function removeRelationTypeIfUnused(knex, code) {
  const type = await knex('relation_types').where({ code }).first('id');
  if (!type) return;
  const used = await knex('node_relations').where({ relation_type_id: type.id }).first('id');
  if (!used) await knex('relation_types').where({ id: type.id }).del();
}

/** Finds a node type the way the EAD import does (eadImport.ts findNodeType), or creates it.
 *  Returns its id (3, 4). */
async function findOrCreateNodeType(knex, structureType, type) {
  const unit = type.ead_unit_description ?? null;

  const found = await knex('node_types')
    .where({ structure_type: structureType, ead_level: 'otherlevel', ead_otherlevel: type.ead_otherlevel })
    .modify((q) => (unit ? q.where({ ead_unit_description: unit }) : q.whereNull('ead_unit_description')))
    .first('id');

  if (found) {
    // Only switch flags on, never off: what someone else decided is kept.
    const flags = {};
    if (type.can_be_root) flags.can_be_root = true;
    if (type.has_activities) flags.has_activities = true;
    if (Object.keys(flags).length) await knex('node_types').where({ id: found.id }).update(flags);
    return found.id;
  }

  const [row] = await knex('node_types').insert({
    code: type.code, name: type.name, structure_type: structureType,
    ead_level: 'otherlevel', ead_otherlevel: type.ead_otherlevel, ead_unit_description: unit,
    description: type.description ?? null,
    can_be_root: Boolean(type.can_be_root), has_activities: Boolean(type.has_activities),
  }, ['id']);
  return typeof row === 'object' ? row.id : row;
}

/** The node types of one structure type and their rules (3, 4). Adds only what is missing. */
async function addNodeTypes(knex, structureType, types, rules) {
  const ids = {};
  for (const type of types) ids[type.code] = await findOrCreateNodeType(knex, structureType, type);

  for (const [parent, children] of Object.entries(rules)) {
    for (const child of children) {
      const rule = { parent_type_id: ids[parent], child_type_id: ids[child] };
      const exists = await knex('node_type_rules').where(rule).first('parent_type_id');
      if (!exists) await knex('node_type_rules').insert(rule);
    }
  }
}

/** 3 and 4 together. Exported for seed 05, so `npm run seed` gets the same types. */
async function addAllNodeTypes(knex) {
  await addNodeTypes(knex, 'forvaring', FE_TYPES, FE_RULES);
  await addNodeTypes(knex, 'klassificering', KLASS_TYPES, KLASS_RULES);
}

exports.up = async function (knex) {
  // 1. arkivforteckning -> arkivschema
  await renameStructureType(knex, 'arkivforteckning', { code: 'arkivschema', name: 'Arkivschema' });

  // 2. förvaras i
  await addRelationType(knex, FORVARAS_I);

  // 3 and 4. FE-typer, the levels of a klassificeringsstruktur, and their rules
  await addAllNodeTypes(knex);
};

exports.down = async function (knex) {
  // In reverse order: the last part first.
  // 4 and 3. The node types and their rules are left in place: a node type is used by nodes,
  //    rules, fields and tabs (five tables), so deleting it could stop the whole rollback.
  //    Leaving them is harmless, since up only adds what is missing.

  // 2.
  await removeRelationTypeIfUnused(knex, FORVARAS_I.code);

  // 1. back again
  await renameStructureType(knex, 'arkivschema', { code: 'arkivforteckning', name: 'Arkivförteckning' });
};

exports._nodeTypes = { addAllNodeTypes };
