/**
 * NF5: writes an EAD file that eadMapper.ts has read into the WIIT tables, so that it can be
 * exported again with loadStructure.ts / buildEad3.ts.
 *
 *   EAD                                         WIIT
 *   <c otherlevel="classificationstructure">    structures, type 'klassificering'
 *   <c otherlevel="recordkeepingentity">        structures, type 'forvaring' (Klara's second tree)
 *     its unittitle / unitid@label / scopecontent  structures.name / version / description
 *     its @id                                   structures.external_id
 *   <c> below                                   nodes
 *     @id                                       nodes.external_id
 *     <unitid>                                  nodes.reference_code (unique per parent)
 *     <unittitle>                               nodes.title
 *     @audience="external"                      nodes.is_published
 *     <scopecontent>                            nodes.description
 *     <unitdatestructured><daterange>           nodes.valid_from / valid_to
 *     <unitid localtype="modified"/"modifiedby"> nodes.source_updated_at / _by
 *     @level / @otherlevel / didnote            node_types (found, or created with a warning)
 *     <appraisal>, <accessrestrict>, <physloc>,
 *     <abstract>, <legalstatus>, <odd>, …       node_property_values, in the field found by
 *                                               ead_element or key, or a new field
 *     <unitid localtype="relations"><ref>       node_relations 'relaterad_till'
 *   <c otherlevel="recordgroup">                no node (F1.1): the handlingsslag is fields on its
 *                                               parent, and its handlingstyper lie directly
 *                                               under the parent. See liftRecordGroups
 *     <unittitle> / <scopecontent>              fields handlingsslag_namn / handlingsslag_beskrivning
 *     @id                                       nodes.record_group_external_id of the parent
 *
 * RA-EAD (Riksarkivet's EAD 2002 variant: the old arkivförteckningar GV.ead / LS.ead) goes
 * through the same code. What is specific to it:
 *
 *   <archdesc level="fonds">                    node type Arkiv, the top node of one structure of
 *                                               type 'arkivschema'. The structure is also
 *                                               linked to a row in archives (found by name, or
 *                                               created), which the EAD3 export uses, and gets
 *                                               the arkivbildare in structures.archive_creator_id
 *   <origination><corpname role="arkivbildare"> archive_creators (found, or created)
 *   <custodhist>                                field Historik on the Arkiv node (and archives.description)
 *   fonds-level <odd>                           field Anmärkning on the Arkiv node
 *   <c level="series">                          node type Serie, under the Arkiv node
 *   <c level="otherlevel" otherlevel="volym">   node type Volym; title = its number, since the
 *                                               file has no <unittitle> for volumes
 *   <unitdate> (free text)                      field Tid
 *   <physdesc><extent unit="vol.">              field Omfång ("26 vol.")
 *   <physloc>                                   field Placering
 *   <odd>                                       field Anmärkning
 *
 * The series are imported flat, as they are in the file. Their codes (F2, F2C, F2CC) follow
 * allmänna arkivschemat, but the file does not nest them.
 *
 * Archive data must not be lost on import, so a value that does not fit (a repeated code, a
 * reference to a node that does not exist) is kept as a field and reported as a warning.
 */

import type { Knex } from 'knex';
import type { EadArchive, EadMetadata, EadNode, EadProperty } from './ead.types';


export type StructureType = 'klassificering' | 'arkivschema' | 'forvaring';

export interface ImportInput {
  metadata: EadMetadata;
  rootNode: EadNode;
  sourceFileName?: string | null;
  /** Name for the structure when the file holds ONE tree. Ignored for Klara's two-tree files. */
  structureName?: string | null;
  /** Structure type when the file holds one tree without a Klara wrapper. Default 'klassificering'. */
  structureType?: StructureType;
  /**
   * The arkivbildare a klassificeringsstruktur in the file belongs to (structures.archive_creator_id).
   * Klara's files do not name it. Not used for a Förvaring (it belongs to no arkivbildare) or an
   * RA-EAD file (the file names its own).
   */
  archiveCreatorId?: number | null;
  /**
   * RA-EAD: the arkiv and arkivbildare described in the file. The archive is looked up by name
   * and created if it does not exist.
   */
  archive?: EadArchive | null;
  userId?: number | null;
}

/** The archive an RA-EAD import linked its structure to. */
export interface ImportedArchive {
  id: number;
  name: string;
  /** false = an archive with this name already existed and was reused. */
  created: boolean;
  creatorId: number;
  creatorName: string;
  creatorCreated: boolean;
}

export interface ImportedStructure {
  id: number;
  code: string;
  name: string;
  structureType: string;
  nodeCount: number;
}

export interface ImportResult {
  structures: ImportedStructure[];
  relationCount: number;
  createdNodeTypes: string[];
  warnings: string[];
  /** Only for RA-EAD files: the arkiv and arkivbildare named in the file. */
  archive?: ImportedArchive;
}

/** A tree in the file has already been imported. The route answers 409. */
export class EadImportConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EadImportConflictError';
  }
}

interface NodeTypeRow {
  id: number;
  code: string;
  structure_type: string;
  ead_level: string;
  ead_otherlevel: string | null;
  ead_unit_description: string | null;
}

/** A field in the shared list (013: no node type of its own, see node_type_properties). */
interface PropertyDefRow {
  id: number;
  key: string;
  label: string;
  data_type: string;
  ead_element: string | null;
  is_repeatable: boolean | number;
}

/** The field an EAD element is stored in, and how to create it if the node type lacks it. */
interface PropertySpec {
  key: string;
  label: string;
  eadElement: string | null;
  dataType: 'text' | 'longtext' | 'url';
  isPublic: boolean;
  repeatable: boolean;
}

interface Tree {
  structureType: StructureType;
  /** The EAD element that becomes the structure (null = the document itself). */
  wrapper: EadNode | null;
  topNodes: EadNode[];
}

interface PendingValue { nodeId: number; nodeTypeId: number; spec: PropertySpec; value: string }
interface PendingRef { nodeId: number; target: string; label: string | null }


const EAD_LEVELS = new Set([
  'collection', 'fonds', 'class', 'recordgrp', 'series', 'subfonds',
  'subgrp', 'subseries', 'file', 'item', 'otherlevel',
]);

/** Klara's wrappers directly under <dsc>: each one becomes its own structure. */
const WRAPPERS: Record<string, StructureType> = {
  classificationstructure: 'klassificering',
  recordkeepingentity: 'forvaring',
};

/** Klara's level for a handlingsslag, and the two fields it is stored in (migration 021). */
const RECORD_GROUP = 'recordgroup';
const RECORD_GROUP_NAME = { key: 'handlingsslag_namn', label: 'Handlingsslagets namn' };
const RECORD_GROUP_DESCRIPTION = { key: 'handlingsslag_beskrivning', label: 'Handlingsslagets beskrivning' };

/**
 * EAD elements that are stored as fields. ead_element is the same value that buildEad3.ts
 * reads, so each value is written back to the element it came from. Keys and labels are the
 * ones in the seed and the client's Excel (sekretess, gallringsforeskrifter, placering), so an
 * import fills the existing fields instead of creating new ones.
 */
const ELEMENT_SPECS: Record<string, PropertySpec> = {
  appraisal:      { key: 'gallringsforeskrifter', label: 'Gallringsföreskrifter', eadElement: 'appraisal',      dataType: 'longtext', isPublic: true,  repeatable: false },
  accessrestrict: { key: 'sekretess',             label: 'Sekretess',             eadElement: 'accessrestrict', dataType: 'longtext', isPublic: false, repeatable: false },
  abstract:       { key: 'abstract',              label: 'Sammanfattning',        eadElement: 'did/abstract',   dataType: 'longtext', isPublic: true,  repeatable: false },
  physloc:        { key: 'placering',             label: 'Placering',             eadElement: 'did/physloc',    dataType: 'text',     isPublic: false, repeatable: true  },
  legalstatus:    { key: 'rattslig_status',       label: 'Rättslig status',       eadElement: 'legalstatus',    dataType: 'text',     isPublic: true,  repeatable: false },
  relation:       { key: 'lank',                  label: 'Länk',                  eadElement: 'dao',            dataType: 'url',      isPublic: true,  repeatable: true  },
  unitid:         { key: 'annan_beteckning',      label: 'Annan beteckning',      eadElement: 'did/unitid',     dataType: 'text',     isPublic: true,  repeatable: true  },
  // RA-EAD (also written by WIIT's own EAD3 export for fields with these ead_element values)
  unitdate:       { key: 'tid',                   label: 'Tid',                   eadElement: 'did/unitdate',   dataType: 'text',     isPublic: true,  repeatable: false },
  physdesc:       { key: 'omfang',                label: 'Omfång',                eadElement: 'did/physdesc',   dataType: 'text',     isPublic: true,  repeatable: false },
  unittitle_label: { key: 'titel_etikett',        label: 'Titel (etikett)',       eadElement: null,             dataType: 'text',     isPublic: true,  repeatable: false },
  custodhist:     { key: 'historik',              label: 'Historik',              eadElement: 'custodhist',     dataType: 'longtext', isPublic: true,  repeatable: false },
};

/**
 * Swedish names for node types that the import has to create. Only the two levels in the
 * RA-EAD files are listed; any other unknown level keeps the name it has in the file.
 */
const TYPE_NAMES: Record<string, string> = { fonds: 'Arkiv', series: 'Serie', volym: 'Volym' };
const UNITID_LABEL: PropertySpec = { key: 'beteckning_etikett', label: 'Etikett för beteckning', eadElement: null, dataType: 'text', isPublic: true, repeatable: false };
const UNRESOLVED_REF: PropertySpec = { key: 'ead_referens', label: 'Olöst EAD-referens', eadElement: null, dataType: 'text', isPublic: false, repeatable: true };

const RELATION_TYPE = { code: 'relaterad_till', name: 'relaterad till', inverse_name: 'relaterad från', ead_element: 'relatedmaterial' };

// Column lengths in the migrations; longer values would make SQL Server reject the whole import
const MAX = { title: 500, reference_code: 100, external_id: 255, code: 50, source_updated_by: 255, key: 100 };

/** text and longtext hold the same kind of value, so a field of one can take a value meant for the other. */
const TEXTUAL = new Set(['text', 'longtext']);


/**
 * Normalises a value for comparison: case-insensitive like SQL Server's default collation,
 * and without accents, so 'Verksamhetsområde' and 'verksamhetsomrade' match.
 */
export const norm = (value: unknown): string =>
  String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** A code made from a name: 'Förvaring 2024 -' becomes 'forvaring_2024'. Also used when a structure is created. */
export const slug = (value: string): string =>
  norm(value).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'typ';

const insertId = (rows: unknown): number => {
  const first = (rows as Array<{ id: number } | number>)[0];
  return typeof first === 'object' ? first.id : Number(first);
};

/** Only full YYYY-MM-DD dates fit the DATE columns; anything else becomes null. */
const isoDate = (v: string | null): string | null => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function countNodes(nodes: EadNode[]): number {
  return nodes.reduce((sum, n) => sum + 1 + countNodes(n.children), 0);
}

const isRecordGroup = (node: EadNode): boolean => norm(node.otherlevel) === RECORD_GROUP;
const isExternal = (node: EadNode): boolean => norm(node.audience) === 'external';

/**
 * F1.1: a handlingsslag is not a level in the tree. Its name, description and @id move to the
 * parent, and its handlingstyper take its place under the parent. Returns a copy of the node.
 *
 * Klara has one handlingsslag per process. If a file has several under one parent, their names
 * and descriptions are joined and a warning is given, so that nothing is lost.
 */
function liftRecordGroups(node: EadNode, warnings: string[]): EadNode {
  const lifted = node.children.map((c) => liftRecordGroups(c, warnings));
  const groups = lifted.filter(isRecordGroup);
  if (groups.length === 0) return { ...node, children: lifted };

  const where = `Handlingsslag under "${[node.unitid, node.name].filter(Boolean).join(' ')}"`;
  if (groups.length > 1) {
    warnings.push(`${where}: ${groups.length} stycken i filen. Namn och beskrivningar slogs ihop, och bara det första id:t sparades.`);
  }
  // The fields are as public as the node, so an unpublished handlingsslag must not end up in them
  const isHidden = (g: EadNode): boolean => isExternal(node) && !isExternal(g);
  const visible = groups.filter((g) => !isHidden(g));
  for (const g of groups) {
    if (g.appraisal || g.accessRestrict || g.description || g.properties.length || g.refs.length || g.validFrom || g.validTo) {
      warnings.push(`${where}: har fler uppgifter än namn och beskrivning. De importerades inte.`);
    }
    if (isHidden(g)) {
      const text = [g.name !== g.unitid ? g.name : null, g.scopeContent].filter(Boolean).join(' – ');
      warnings.push(`${where}: är inte publicerat i filen, men det är noden. Handlingstyperna importerades som opublicerade. Namn och beskrivning sparades inte, för då hade de blivit publika: "${text}".`);
    }
  }

  // The mapper uses the beteckning (HS) as name when the file has none: then the field stays empty
  const names = visible.filter((g) => g.name !== g.unitid).map((g) => g.name);
  const descriptions = visible.map((g) => g.scopeContent).filter(Boolean);
  const field = ({ key, label }: { key: string; label: string }, value: string): EadProperty[] =>
    (value ? [{ element: 'odd', localtype: key, label, value }] : []);

  return {
    ...node,
    recordGroupEadId: groups.find((g) => g.eadId)?.eadId ?? null,
    properties: [
      ...node.properties,
      ...field(RECORD_GROUP_NAME, names.join('; ')),
      ...field(RECORD_GROUP_DESCRIPTION, descriptions.join('\n\n')),
    ],
    children: lifted.flatMap((c) => {
      if (!isRecordGroup(c)) return [c];
      // An unpublished level hides what is below it, so that must not become public here
      return isExternal(c) ? c.children : c.children.map((child) => ({ ...child, audience: null }));
    }),
  };
}

/**
 * Finds the trees in a file; each one becomes a structure. In a klassificeringsstruktur every
 * handlingsslag is turned into fields here, before anything is counted or saved, so the preview
 * and the import give the same number of nodes.
 */
export function findTrees(root: EadNode, fallbackType: StructureType, warnings: string[],
  format: EadMetadata['format'] = 'ead3'): Tree[] {
  return splitTrees(root, fallbackType, warnings, format).map((tree) => {
    if (tree.structureType !== 'klassificering') return tree;
    return { ...tree, topNodes: tree.topNodes.map((n) => liftRecordGroups(n, warnings)) };
  });
}

/**
 * Splits a file into its trees.
 *
 * Klara puts its trees as wrappers directly under <dsc> (classificationstructure,
 * recordkeepingentity). Other files hold one tree: when <archdesc> is a fonds or collection,
 * for example WIIT's own export, its children are the top nodes; otherwise <archdesc> is the
 * top node itself. Components next to Klara's wrappers are not imported and get a warning.
 *
 * RA-EAD (the old arkivförteckningar) always keeps <archdesc> as the top node, so the tree is
 * Arkiv / Serie / Volym.
 */
function splitTrees(root: EadNode, fallbackType: StructureType, warnings: string[],
  format: EadMetadata['format']): Tree[] {
  if (format === 'ra-ead') return [{ structureType: fallbackType, wrapper: null, topNodes: [root] }];
  const wrapped = root.children.filter((c) => WRAPPERS[norm(c.otherlevel)]);
  if (wrapped.length > 0) {
    for (const other of root.children.filter((c) => !WRAPPERS[norm(c.otherlevel)])) {
      warnings.push(`"${other.name}" (${other.otherlevel || other.level}) ligger bredvid Klaras träd och importerades inte.`);
    }
    return wrapped.map((w) => ({
      structureType: WRAPPERS[norm(w.otherlevel)]!,
      wrapper: w,
      topNodes: w.children,
    }));
  }
  const isContainer = !root.level || ['fonds', 'collection'].includes(norm(root.level));
  return [{ structureType: fallbackType, wrapper: null, topNodes: isContainer ? root.children : [root] }];
}


/**
 * Imports one EAD document: creates a structure per tree with its nodes, fields and relations,
 * and logs each structure in transfer_jobs.
 *
 * Everything runs in one transaction (section 5.5), so a failed import leaves nothing behind.
 *
 * @throws EadImportConflictError if a tree with the same external id has already been imported.
 * @throws Error if a component has level="otherlevel" without @otherlevel, or if the database
 *   rejects a row.
 */
export async function importEad(knex: Knex, input: ImportInput): Promise<ImportResult> {
  const warnings: string[] = [];
  const isRaEad = input.metadata.format === 'ra-ead';
  // An RA-EAD file is always an arkivförteckning; an EAD3 file without Klara's wrappers is a
  // klassificeringsstruktur unless the caller says otherwise
  const trees = findTrees(input.rootNode, input.structureType ?? defaultStructureType(input.metadata), warnings,
    input.metadata.format);
  const userId = input.userId ?? null;

  return knex.transaction(async (trx) => {
    // Read once and kept in memory: a Klara file has ~1 400 nodes but only a handful of types
    const nodeTypes: NodeTypeRow[] = await trx('node_types')
      .select('id', 'code', 'structure_type', 'ead_level', 'ead_otherlevel', 'ead_unit_description');
    const usedTypeCodes = new Set(nodeTypes.map((t) => norm(t.code)));
    const createdNodeTypes: string[] = [];
    const createdTypeIds = new Set<number>();
    /** "parentTypeId|childTypeId" for every parent/child pair in the file, see node_type_rules below. */
    const typePairs = new Set<string>();
    /** Types that are a top node somewhere in the file, see can_be_root below. */
    const rootTypeIds = new Set<number>();

    const propertyDefs: PropertyDefRow[] = await trx('property_definitions')
      .select('id', 'key', 'label', 'data_type', 'ead_element', 'is_repeatable');
    // 013: which node types have which field. Kept in memory like propertyDefs.
    const fieldsOfType = new Map<number, Set<number>>();
    for (const l of await trx('node_type_properties').select('node_type_id', 'property_definition_id')) {
      const typeId = Number(l.node_type_id);
      fieldsOfType.set(typeId, (fieldsOfType.get(typeId) ?? new Set()).add(Number(l.property_definition_id)));
    }
    const usedKeys = new Set(propertyDefs.map((d) => norm(d.key)));
    // F3.6: the database cannot check listruta values (migration 009), so the import does
    const options: Array<{ property_definition_id: number; value: string }> = await trx('property_options')
      .where({ is_active: true }).select('property_definition_id', 'value');

    const typeFor = async (node: EadNode, structureType: StructureType): Promise<number> => {
      let level = norm(node.level) || 'otherlevel';
      let otherlevel = node.otherlevel;
      if (!EAD_LEVELS.has(level)) { otherlevel = node.level; level = 'otherlevel'; }  // non-standard @level
      if (level === 'otherlevel' && !otherlevel) {
        throw new Error(`"${node.name}" har level="otherlevel" men saknar @otherlevel.`);
      }
      const unitDescription = norm(otherlevel) === 'structuralunit' ? node.structuralUnitDescription : null;

      const found = nodeTypes.find((t) =>
        t.structure_type === structureType &&
        norm(t.ead_level) === level &&
        norm(t.ead_otherlevel) === norm(level === 'otherlevel' ? otherlevel : null) &&
        norm(t.ead_unit_description) === norm(unitDescription));
      if (found) return found.id;

      // An unknown type is created rather than rejected, so one new level in Klara does not
      // stop the whole import. The warning tells the archivist to check its name and rules.
      const fileName = level === 'otherlevel' ? otherlevel! : level;
      const name = (unitDescription || TYPE_NAMES[norm(fileName)] || fileName).slice(0, 255);
      let code = slug(name).slice(0, MAX.code);
      for (let i = 2; usedTypeCodes.has(code); i++) code = `${slug(name).slice(0, MAX.code - 4)}_${i}`;
      usedTypeCodes.add(code);

      const row: Omit<NodeTypeRow, 'id'> = {
        code, structure_type: structureType, ead_level: level,
        ead_otherlevel: level === 'otherlevel' ? otherlevel : null,
        ead_unit_description: unitDescription,
      };
      const id = insertId(await trx('node_types').insert({ ...row, name }, ['id']));
      nodeTypes.push({ id, ...row });
      createdNodeTypes.push(`${name} (${structureType})`);
      createdTypeIds.add(id);
      return id;
    };

    /**
     * The field a value is stored in. A field the archivist has set up is reused and only a
     * missing one is created, so Klara's values land in the fields from the client's Excel:
     *   1. a field already on this node type, matched on EAD element first, then on key;
     *   2. a field with the same key on another node type, if the value fits its data type.
     *      It is linked to this node type too (013: one field, several node types);
     *   3. otherwise a new field. If the key is taken by a field of another data type, the
     *      new one gets the node type code added (gallringsfrist_arkiv), like migration 013.
     * A new link goes on the Allmänt tab, after the fields the archivist placed.
     */
    const definitionFor = async (nodeTypeId: number, spec: PropertySpec, multiple: boolean): Promise<PropertyDefRow> => {
      const linkedIds = fieldsOfType.get(nodeTypeId) ?? new Set<number>();
      const ofType = propertyDefs.filter((d) => linkedIds.has(d.id));
      let def = (spec.eadElement && ofType.find((d) => d.ead_element === spec.eadElement))
        || ofType.find((d) => norm(d.key) === norm(spec.key));

      if (!def) {
        def = propertyDefs.find((d) => norm(d.key) === norm(spec.key)
          && (d.data_type === spec.dataType || (TEXTUAL.has(d.data_type) && TEXTUAL.has(spec.dataType))));
      }

      if (!def) {
        let key = spec.key;
        if (usedKeys.has(norm(key))) {
          const typeCode = nodeTypes.find((t) => t.id === nodeTypeId)?.code ?? String(nodeTypeId);
          const base = `${spec.key}_${typeCode}`.slice(0, MAX.key);
          key = base;
          for (let i = 2; usedKeys.has(norm(key)); i++) key = `${base.slice(0, MAX.key - 4)}_${i}`;
        }
        usedKeys.add(norm(key));
        const id = insertId(await trx('property_definitions').insert({
          key, label: spec.label, data_type: spec.dataType,
          ead_element: spec.eadElement, is_public: spec.isPublic, is_repeatable: spec.repeatable || multiple,
        }, ['id']));
        def = { id, key, label: spec.label, data_type: spec.dataType,
          ead_element: spec.eadElement, is_repeatable: spec.repeatable || multiple };
        propertyDefs.push(def);
      } else if (multiple && !def.is_repeatable) {
        await trx('property_definitions').where({ id: def.id }).update({ is_repeatable: true });
        def.is_repeatable = true;
      }

      if (!linkedIds.has(def.id)) {
        await trx('node_type_properties').insert({
          node_type_id: nodeTypeId, property_definition_id: def.id,
          tab_key: 'allmant', sort_order: 100 + linkedIds.size,   // after the fields the archivist set up
        });
        fieldsOfType.set(nodeTypeId, linkedIds.add(def.id));
      }
      return def;
    };

    /**
     * F3.6: the value in the column that matches the field's type (fritext / listruta / ja-nej
     * from the client's Excel, plus date and number). EAD only carries text, so it is
     * converted here; a value that does not fit is kept as text and reported.
     */
    const typedValue = (def: PropertyDefRow, value: string, nodeId: number): Record<string, unknown> => {
      const where = `nod ${nodeId}, fält "${def.label}"`;
      switch (def.data_type) {
        case 'boolean': {
          const v = norm(value);
          if (['ja', 'yes', 'true', '1', 'x'].includes(v)) return { value_boolean: true };
          if (['nej', 'no', 'false', '0'].includes(v)) return { value_boolean: false };
          warnings.push(`${where}: "${value}" är inte ja/nej – sparad som text, syns inte i fältet.`);
          return { value_text: value };
        }
        case 'date': {
          const d = isoDate(value.trim().slice(0, 10));
          if (d) return { value_date: d };
          warnings.push(`${where}: "${value}" är inget datum (ÅÅÅÅ-MM-DD) – sparad som text, syns inte i fältet.`);
          return { value_text: value };
        }
        case 'number': {
          const n = Number(value.replace(',', '.').replace(/\s/g, ''));
          if (Number.isFinite(n)) return { value_number: n };
          warnings.push(`${where}: "${value}" är inget tal – sparad som text, syns inte i fältet.`);
          return { value_text: value };
        }
        case 'integer': {
          const n = Number(value.replace(/\s/g, ''));
          if (Number.isSafeInteger(n)) return { value_number: n };
          warnings.push(`${where}: "${value}" är inget heltal – sparad som text, syns inte i fältet.`);
          return { value_text: value };
        }
        case 'enum': {
          const choices = options.filter((o) => o.property_definition_id === def.id);
          const match = choices.find((o) => norm(o.value) === norm(value));
          if (match) return { value_text: match.value };          // the list's spelling
          if (choices.length) warnings.push(`${where}: "${value}" finns inte i listrutan (${choices.map((o) => o.value).join(' / ')}) – sparad ändå.`);
          return { value_text: value };
        }
        default:
          return { value_text: value };
      }
    };

    const usedStructureCodes = new Set(
      (await trx('structures').select('code')).map((r: { code: string }) => norm(r.code)));
    const nodeIdByEadId = new Map<string, number>();
    const values: PendingValue[] = [];
    const refs: PendingRef[] = [];
    const imported: ImportedStructure[] = [];

    // RA-EAD: the file says which arkiv and arkivbildare it belongs to
    let importedArchive: ImportedArchive | undefined;
    if (input.archive) {
      importedArchive = await archiveFor(trx, input.archive, input.metadata.recordId, userId);
    }

    /** Which arkivbildare a structure of this type gets: the file's (RA-EAD), the chosen one, or none. */
    const archiveCreatorFor = (structureType: StructureType): number | null => {
      if (structureType === 'forvaring') return null;
      return importedArchive?.creatorId ?? input.archiveCreatorId ?? null;
    };

    for (const tree of trees) {
      const w = tree.wrapper;
      const name = (w?.name || (trees.length === 1 ? input.structureName : null)
        || input.metadata.titleProper || 'Importerad struktur').slice(0, 255);
      // RA-EAD: <eadid> is not unique per file (GV.ead and LS.ead both have 5, the number of
      // their arkivbildare), so the name is part of the id that stops a second import
      const documentId = isRaEad ? `ra-ead:${input.metadata.recordId ?? ''}:${slug(name)}` : input.metadata.recordId;
      const externalId = (w?.eadId || documentId || null)?.slice(0, MAX.external_id) ?? null;

      if (externalId) {
        const existing = await trx('structures').where({ external_id: externalId }).first('id', 'name');
        if (existing) {
          throw new EadImportConflictError(
            `"${name}" är redan importerad som strukturen "${existing.name}" (id ${existing.id}). ` +
            'Ta bort den först om den ska importeras om.');
        }
      }

      const base = slug(w?.unitid ? `${name}_${w.unitid}` : name).slice(0, MAX.code - 4);
      let code = base;
      for (let i = 2; usedStructureCodes.has(code); i++) code = `${base}_${i}`;
      usedStructureCodes.add(code);

      const structureId = insertId(await trx('structures').insert({
        code, name,
        structure_type: tree.structureType,
        archive_creator_id: archiveCreatorFor(tree.structureType),
        description: w?.scopeContent ?? null,
        valid_from: isoDate(w?.validFrom ?? null),
        valid_to: isoDate(w?.validTo ?? null),
        is_published: w ? norm(w.audience) === 'external' : false,
        version: (w?.unitidLabel || input.metadata.edition || null)?.slice(0, 50) ?? null,
        agency_name: input.metadata.agencyName?.slice(0, 255) ?? null,
        language_code: (input.metadata.languageCode || 'swe').slice(0, 3),
        external_id: externalId,
        created_by: userId, updated_by: userId,
      }, ['id']));

      // Only an arkivschema has an arkiv (migration 017)
      if (importedArchive && tree.structureType !== 'forvaring') {
        await trx('archive_structures').insert({ archive_id: importedArchive.id, structure_id: structureId, created_by: userId });
      }

      // external_id is unique per structure (002); a repeated @id is dropped with a warning
      const usedExternalIds = new Set<string>();

      const insertNode = async (node: EadNode, parentId: number | null, parentTypeId: number | null,
        sortOrder: number, usedCodes: Set<string>): Promise<void> => {
        const nodeTypeId = await typeFor(node, tree.structureType);
        if (parentTypeId !== null) typePairs.add(`${parentTypeId}|${nodeTypeId}`);
        if (parentId === null) rootTypeIds.add(nodeTypeId);

        // F6.1: reference_code is unique among siblings (008); a repeat is kept as a field instead
        let referenceCode = node.unitid?.trim() || null;
        const extraValues: Array<{ spec: PropertySpec; value: string }> = [];
        if (referenceCode && (usedCodes.has(norm(referenceCode)) || referenceCode.length > MAX.reference_code)) {
          warnings.push(`"${node.name}": beteckningen "${referenceCode}" finns redan på samma nivå (eller är för lång) – sparad som Annan beteckning.`);
          extraValues.push({ spec: ELEMENT_SPECS.unitid!, value: referenceCode });
          referenceCode = null;
        }
        if (referenceCode) usedCodes.add(norm(referenceCode));

        let externalIdOfNode = node.eadId?.slice(0, MAX.external_id) || null;
        if (externalIdOfNode && usedExternalIds.has(externalIdOfNode)) {
          warnings.push(`"${node.name}": @id "${externalIdOfNode}" förekommer flera gånger – bara den första sparades.`);
          externalIdOfNode = null;
        }
        if (externalIdOfNode) usedExternalIds.add(externalIdOfNode);

        let validFrom = isoDate(node.validFrom);
        let validTo = isoDate(node.validTo);
        if (validFrom && validTo && validFrom > validTo) {
          warnings.push(`"${node.name}": slutdatum ${validTo} före startdatum ${validFrom} – slutdatum sparades inte.`);
          validTo = null;
        }

        if (node.name.length > MAX.title) {
          warnings.push(`"${node.name.slice(0, 60)}…": titeln är längre än ${MAX.title} tecken och kortades.`);
        }

        const nodeId = insertId(await trx('nodes').insert({
          structure_id: structureId,
          parent_id: parentId,
          node_type_id: nodeTypeId,
          reference_code: referenceCode,
          title: node.name.slice(0, MAX.title),
          sort_order: sortOrder,
          is_published: norm(node.audience) === 'external',
          external_id: externalIdOfNode,
          record_group_external_id: node.recordGroupEadId?.slice(0, MAX.external_id) ?? null,
          description: node.scopeContent,
          valid_from: validFrom,
          valid_to: validTo,
          source_updated_at: node.modifiedAt,
          source_updated_by: node.modifiedBy?.slice(0, MAX.source_updated_by) ?? null,
          created_by: userId, updated_by: userId,
        }, ['id']));
        if (node.eadId) nodeIdByEadId.set(node.eadId, nodeId);

        const add = (spec: PropertySpec, value: string | null): void => {
          if (value) values.push({ nodeId, nodeTypeId, spec, value });
        };
        add(ELEMENT_SPECS.appraisal!, node.appraisal);
        add(ELEMENT_SPECS.accessrestrict!, node.accessRestrict);
        add(ELEMENT_SPECS.abstract!, node.description);   // mapper: description = <abstract>
        if (node.unitidLabel) add(UNITID_LABEL, node.unitidLabel);
        for (const p of node.properties) add(specFor(p), p.value);
        for (const e of extraValues) add(e.spec, e.value);

        for (const r of node.refs) {
          if (r.targetEadId) refs.push({ nodeId, target: r.targetEadId, label: r.label });
        }

        const childCodes = new Set<string>();
        let i = 0;
        for (const c of node.children) await insertNode(c, nodeId, nodeTypeId, i++, childCodes);
      };

      const topCodes = new Set<string>();
      let i = 0;
      for (const top of tree.topNodes) await insertNode(top, null, null, i++, topCodes);

      imported.push({ id: structureId, code, name, structureType: tree.structureType, nodeCount: countNodes(tree.topNodes) });
    }

    // value_order keeps several values of one field on one node in file order (008)
    const counts = new Map<string, number>();
    for (const v of values) {
      const k = `${v.nodeId}|${v.nodeTypeId}|${v.spec.key}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const order = new Map<string, number>();
    const valueRows: object[] = [];
    for (const v of values) {
      const def = await definitionFor(v.nodeTypeId, v.spec, (counts.get(`${v.nodeId}|${v.nodeTypeId}|${v.spec.key}`) ?? 0) > 1);
      const k = `${v.nodeId}|${def.id}`;
      const n = order.get(k) ?? 0;
      order.set(k, n + 1);
      valueRows.push({ node_id: v.nodeId, property_definition_id: def.id, ...typedValue(def, v.value, v.nodeId), value_order: n, updated_by: userId });
    }
    // A batch insert needs the same columns in every row, so rows are grouped by which value
    // column they use. 100 rows × 5 columns stays under SQL Server's limit of 2 100 parameters.
    const byColumns = new Map<string, object[]>();
    for (const r of valueRows) {
      const cols = Object.keys(r).sort().join(',');
      byColumns.set(cols, [...(byColumns.get(cols) ?? []), r]);
    }
    for (const rows of byColumns.values()) await trx.batchInsert('node_property_values', rows, 100).transacting(trx);

    let relationCount = 0;
    if (refs.length) {
      let relType = await trx('relation_types').where({ code: RELATION_TYPE.code }).first('id');
      const relationTypeId = relType ? relType.id as number
        : insertId(await trx('relation_types').insert(RELATION_TYPE, ['id']));

      // A target that is not in this file may come from an earlier import; an @id that matches
      // more than one node is left unresolved rather than guessed
      const missing = [...new Set(refs.map((r) => r.target).filter((t) => !nodeIdByEadId.has(t)))];
      for (let i = 0; i < missing.length; i += 500) {
        const rows: Array<{ id: number; external_id: string }> = await trx('nodes')
          .whereIn('external_id', missing.slice(i, i + 500)).select('id', 'external_id');
        const byId = new Map<string, number[]>();
        for (const r of rows) byId.set(r.external_id, [...(byId.get(r.external_id) ?? []), r.id]);
        for (const [ext, ids] of byId) if (ids.length === 1) nodeIdByEadId.set(ext, ids[0]!);  // ambiguous → unresolved
      }

      const seen = new Set<string>();
      const relationRows: object[] = [];
      const unresolved: PendingValue[] = [];
      for (const r of refs) {
        const to = nodeIdByEadId.get(r.target);
        if (!to) {
          const nodeTypeId = (await trx('nodes').where({ id: r.nodeId }).first('node_type_id')).node_type_id as number;
          unresolved.push({ nodeId: r.nodeId, nodeTypeId, spec: UNRESOLVED_REF, value: r.label ? `${r.target} (${r.label})` : r.target });
          continue;
        }
        const k = `${r.nodeId}|${to}`;
        if (seen.has(k) || to === r.nodeId) continue;   // unique (type, from, to) in 004
        seen.add(k);
        relationRows.push({ relation_type_id: relationTypeId, from_node_id: r.nodeId, to_node_id: to, created_by: userId });
      }
      if (relationRows.length) await trx.batchInsert('node_relations', relationRows, 100).transacting(trx);
      relationCount = relationRows.length;

      if (unresolved.length) {
        warnings.push(`${unresolved.length} referens(er) pekar på noder som inte finns – sparade som "${UNRESOLVED_REF.label}".`);
        const rows: object[] = [];
        const n = new Map<number, number>();
        for (const u of unresolved) {
          const def = await definitionFor(u.nodeTypeId, u.spec, true);
          const i = n.get(u.nodeId) ?? 0;
          n.set(u.nodeId, i + 1);
          rows.push({ node_id: u.nodeId, property_definition_id: def.id, value_text: u.value, value_order: i, updated_by: userId });
        }
        await trx.batchInsert('node_property_values', rows, 100).transacting(trx);
      }
    }

    // A node type the import created has no rules yet, so nothing could be added under it or
    // of its kind afterwards (F3.1). The parent/child pairs found in the file become its rules.
    // Rules of types that already existed are left as the archivist set them up.
    for (const pair of typePairs) {
      const [parentTypeId, childTypeId] = pair.split('|').map(Number) as [number, number];
      if (!createdTypeIds.has(parentTypeId) && !createdTypeIds.has(childTypeId)) continue;
      const rule = { parent_type_id: parentTypeId, child_type_id: childTypeId };
      if (!(await trx('node_type_rules').where(rule).first('parent_type_id'))) {
        await trx('node_type_rules').insert(rule);
      }
    }
    // The same for top nodes (migration 012): a type the import created and used as the top
    // node of a structure may be a root, otherwise no such node could be created by hand.
    const newRootTypeIds = [...rootTypeIds].filter((id) => createdTypeIds.has(id));
    if (newRootTypeIds.length) {
      await trx('node_types').whereIn('id', newRootTypeIds).update({ can_be_root: true });
    }

    if (createdNodeTypes.length) {
      warnings.push(`Nya nodtyper skapades: ${createdNodeTypes.join(', ')}. Kontrollera namn och regler i administrationen.`);
    }

    // Arkivlagen: it must be possible to trace what came into the system, when and from which file
    for (const s of imported) {
      await trx('transfer_jobs').insert({
        direction: 'import', format: isRaEad ? 'ra-ead' : 'ead3', structure_id: s.id,
        file_name: input.sourceFileName?.slice(0, 255) ?? null,
        status: 'done', node_count: s.nodeCount,
        message: warnings.length ? warnings.join('\n').slice(0, 4000) : null,
        finished_at: trx.fn.now(), created_by: userId,
      });
    }

    return {
      structures: imported, relationCount, createdNodeTypes, warnings,
      ...(importedArchive ? { archive: importedArchive } : {}),
    };
  });
}

/** The structure type a file gets when the caller does not choose one. */
export function defaultStructureType(metadata: EadMetadata): StructureType {
  return metadata.format === 'ra-ead' ? 'arkivschema' : 'klassificering';
}

/**
 * RA-EAD: finds the arkivbildare and the arkiv named in the file, or creates them.
 *
 * GV.ead and LS.ead have the same arkivbildare ("Malmö högskola 1998-2015"), so the second
 * file reuses the creator that the first one made. It is matched on corpname/@authfilenumber
 * first and on the name second. The archive is matched on its name under that creator.
 * New rows are unpublished, like everything else an import creates.
 */
async function archiveFor(trx: Knex.Transaction, archive: EadArchive, recordId: string | null,
  userId: number | null): Promise<ImportedArchive> {
  const creatorName = (archive.creatorName || archive.name).slice(0, MAX.title);
  const creatorExternalId = archive.creatorExternalId?.slice(0, MAX.external_id) || null;

  const creators: Array<{ id: number; name: string; external_id: string | null }> =
    await trx('archive_creators').select('id', 'name', 'external_id');
  // "1998–2015" and "1998-2015" are the same name: an en dash is often typed for the hyphen
  const key = (value: string): string => norm(value).replace(/[\u2010-\u2015]/g, '-');
  let creator = (creatorExternalId && creators.find((c) => c.external_id === creatorExternalId))
    || creators.find((c) => key(c.name) === key(creatorName));
  const creatorCreated = !creator;
  if (creator && !creator.external_id && creatorExternalId) {
    // Found by name: remember the id from the file, so the next file matches on it
    await trx('archive_creators').where({ id: creator.id }).update({ external_id: creatorExternalId });
    creator.external_id = creatorExternalId;
  }
  if (!creator) {
    const id = insertId(await trx('archive_creators').insert({
      name: creatorName, creator_type: 'corporate', external_id: creatorExternalId,
      created_by: userId, updated_by: userId,
    }, ['id']));
    creator = { id, name: creatorName, external_id: creatorExternalId };
  }

  const name = archive.name.slice(0, MAX.title);
  const archives: Array<{ id: number; name: string }> =
    await trx('archives').where({ archive_creator_id: creator.id }).select('id', 'name');
  const existing = archives.find((a) => key(a.name) === key(name));
  const id = existing ? existing.id : insertId(await trx('archives').insert({
    archive_creator_id: creator.id, name, description: archive.description,
    external_id: recordId?.slice(0, MAX.external_id) ?? null,
    created_by: userId, updated_by: userId,
  }, ['id']));

  return { id, name: existing?.name ?? name, created: !existing, creatorId: creator.id, creatorName: creator.name, creatorCreated };
}

/** A mapper property (physloc, relation, odd …) → which field it is stored in. */
function specFor(p: EadProperty): PropertySpec {
  if (p.element === 'odd') {
    // WIIT's export sets localtype to the field key; Klara's <odd> has none
    const key = p.localtype ? slug(p.localtype).slice(0, 100) : 'ovrigt';
    return { key, label: p.label || p.localtype || 'Övrigt', eadElement: null, dataType: 'longtext', isPublic: true, repeatable: false };
  }
  return ELEMENT_SPECS[p.element]
    ?? { key: slug(p.element).slice(0, 100), label: p.element, eadElement: null, dataType: 'text', isPublic: true, repeatable: false };
}
