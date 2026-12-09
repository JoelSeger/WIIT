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
 * 5. An arkivbildare gets the column is_under_work ("Under arbete", as structures got in 015)
 *    and its fields from Klara's Allmänt tab: Organisationskod, Etikettext, Topografiskt namn
 *    and the table Alternativa namn. Beteckning is left out: kunden do
 *    not use it. The fields that are lists in Klara (Huvudkategori, Depåer …) come later.
 *
 * 6. relation_type_rules: which node type may have a relation of a given type, and in which
 *    structure type the other node must lie. Works like node_type_rules does for parent and
 *    child. The first rule: a handlingstyp förvaras i a node in a Förvaring. An arkivschema
 *    (EAD2) never gets one: its own structure already says where things are kept.
 *
 * 3 and 4 find a node type the way the EAD import does (eadImport.ts findNodeType), or create
 * it, so the import uses these types instead of making new ones.
 *
 * Only plain schema and query builder: runs on SQL Server and on SQLite.
 */

// Every column that points at structure_types.code as in migrations 008 and 014.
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

// Which node type may have which relation, and where the other node must lie (6).
// from = the code of a node type in KLASS_TYPES or FE_TYPES, to = a structure type.
const RELATION_RULES = [
  { relation: 'forvaras_i', from: { structureType: 'klassificering', code: 'handlingstyp' }, toStructureType: 'forvaring' },
];

// Fields on an arkivbildare (5), all on the Allmänt tab as in Klara. None is required: only
// Namn is, and that is a column. Fields with the same group_key are the columns of one table,
// and is_repeatable lets the table have many rows (the same way as Referenser in seed 02).
// Användes från / till are years: kunden only want from which year to which year.
const AB_FIELDS_TAB = 'allmant';
const AB_FIELDS = [
  { key: 'organisationskod',      label: 'Organisationskod',  data_type: 'text' },
  { key: 'etikettext',            label: 'Etikettext',        data_type: 'longtext' },
  { key: 'topografiskt_namn',     label: 'Topografiskt namn', data_type: 'text' },
  { key: 'alternativt_namn',      label: 'Alternativt namn',  data_type: 'text',
    group_key: 'alternativa_namn', is_repeatable: true },
  { key: 'alternativt_namn_fran', label: 'Användes från',     data_type: 'integer',
    group_key: 'alternativa_namn', is_repeatable: true },
  { key: 'alternativt_namn_till', label: 'Användes till',     data_type: 'integer',
    group_key: 'alternativa_namn', is_repeatable: true },
];

/** SQL Server returns an inserted row as { id }, SQLite as the id itself (same as 015). */
const idOf = (row) => (typeof row === 'object' ? row.id : row);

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
  return idOf(row);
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

/** The table of 6. The key is the whole row, so the same rule cannot be added twice. */
async function createRelationTypeRules(knex) {
  await knex.schema.createTable('relation_type_rules', (t) => {
    // Removing a relation type removes its rules (only one cascade path, so SQL Server allows it)
    t.integer('relation_type_id').notNullable()
      .references('id').inTable('relation_types').onDelete('CASCADE');
    // A node type that a rule uses cannot be removed, the same as in node_type_rules
    t.integer('from_node_type_id').notNullable()
      .references('id').inTable('node_types').onDelete('NO ACTION');
    t.string('to_structure_type', 20).notNullable()
      .references('code').inTable('structure_types').onDelete('NO ACTION');
    t.primary(['relation_type_id', 'from_node_type_id', 'to_structure_type']);
  });
}

/** The rules in RELATION_RULES (6). Adds only what is missing. The node type is found the
 *  same way as in 3 and 4, so it is the row the import and the tree already use.
 *  Exported for seed 07: seed 01 empties the table and inserts forvaras_i again. */
async function addRelationTypeRules(knex) {
  const allTypes = [...KLASS_TYPES.map((t) => ['klassificering', t]), ...FE_TYPES.map((t) => ['forvaring', t])];

  for (const r of RELATION_RULES) {
    const relation = await knex('relation_types').where({ code: r.relation }).first('id');
    if (!relation) continue;   // seed 01 inserts it; a real database got it in 2

    const [structureType, type] = allTypes.find(([st, t]) => st === r.from.structureType && t.code === r.from.code);
    const rule = {
      relation_type_id: relation.id,
      from_node_type_id: await findOrCreateNodeType(knex, structureType, type),
      to_structure_type: r.toStructureType,
    };
    const exists = await knex('relation_type_rules').where(rule).first('relation_type_id');
    if (!exists) await knex('relation_type_rules').insert(rule);
  }
}

/** The fields of an arkivbildare and where they are shown (5). Idempotent like
 *  addStructureFields in 015: a field that exists is placed, not created again, and a
 *  placement that exists is left as it is (an admin may have moved it). */
async function addArchiveCreatorFields(knex) {
  for (const [i, f] of AB_FIELDS.entries()) {
    let def = await knex('property_definitions').where({ key: f.key }).first('id');
    if (!def) {
      const [row] = await knex('property_definitions').insert({
        key: f.key, label: f.label, data_type: f.data_type, is_repeatable: Boolean(f.is_repeatable),
      }, ['id']);
      def = { id: idOf(row) };
    }

    const placed = await knex('archive_creator_properties')
      .where({ property_definition_id: def.id }).first('property_definition_id');
    if (!placed) {
      await knex('archive_creator_properties').insert({
        property_definition_id: def.id, tab_key: AB_FIELDS_TAB,
        group_key: f.group_key ?? null, sort_order: (i + 1) * 10,
      });
    }
  }
}

/** Takes the fields of 5 off the arkivbildare, values first (down). A field that is also used
 *  on a node type or a structure type is kept, the same way as 015's down. */
async function removeArchiveCreatorFields(knex) {
  const ids = await knex('property_definitions').whereIn('key', AB_FIELDS.map((f) => f.key)).pluck('id');
  if (!ids.length) return;

  await knex('archive_creator_property_values').whereIn('property_definition_id', ids).del();
  await knex('archive_creator_properties').whereIn('property_definition_id', ids).del();

  for (const id of ids) {
    const used = await knex('node_type_properties').where({ property_definition_id: id }).first('node_type_id')
      || await knex('node_property_values').where({ property_definition_id: id }).first('id')
      || await knex('structure_type_properties').where({ property_definition_id: id }).first('structure_type')
      || await knex('structure_property_values').where({ property_definition_id: id }).first('id');
    if (used) continue;
    await knex('property_options').where({ property_definition_id: id }).del();
    await knex('property_definitions').where({ id }).del();
  }
}

exports.up = async function (knex) {
  // 1. arkivforteckning -> arkivschema
  await renameStructureType(knex, 'arkivforteckning', { code: 'arkivschema', name: 'Arkivschema' });

  // 2. förvaras i
  await addRelationType(knex, FORVARAS_I);

  // 3 and 4. FE-typer, the levels of a klassificeringsstruktur, and their rules
  await addAllNodeTypes(knex);

  // 5. Under arbete on an arkivbildare, and its fields
  await knex.schema.alterTable('archive_creators', (t) => {
    t.boolean('is_under_work').notNullable().defaultTo(false);
  });
  await addArchiveCreatorFields(knex);

  // 6. Which node type may have which relation
  await createRelationTypeRules(knex);
  await addRelationTypeRules(knex);
};

exports.down = async function (knex) {
  // In reverse order: the last part first.
  // 6. The rules, before forvaras_i is removed in 2
  await knex.schema.dropTableIfExists('relation_type_rules');

  // 5. The fields (and their values) on arkivbildare, then the column
  await removeArchiveCreatorFields(knex);
  await knex.schema.alterTable('archive_creators', (t) => {
    t.dropColumn('is_under_work');   // Knex drops the DEFAULT constraint first (as in 015)
  });

  // 4 and 3. The node types and their rules are left in place: a node type is used by nodes,
  //    rules, fields and tabs (five tables), so deleting it could stop the whole rollback.
  //    Leaving them is harmless, since up only adds what is missing.

  // 2.
  await removeRelationTypeIfUnused(knex, FORVARAS_I.code);

  // 1. back again
  await renameStructureType(knex, 'arkivschema', { code: 'arkivforteckning', name: 'Arkivförteckning' });
};

// For seeds 05, 06 and 07: the lists are written in one place
exports._nodeTypes = { addAllNodeTypes };
exports._archiveCreatorFields = { addArchiveCreatorFields };
exports._relationTypeRules = { addRelationTypeRules };
