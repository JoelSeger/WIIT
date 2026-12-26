import { ConflictError } from "../helper/errors";
import type { NodeType } from "../models/node/nodeType";
import type { NodeRepository } from "../repos/nodeRepository";

/** Rules for the reference code (beteckning), shared by creating and editing a node. */

type CodeLookup = Pick<NodeRepository, "existsReferenceCode">;
type CodeSource = Pick<NodeRepository, "existsReferenceCode" | "findSiblingCodes">;
type CodeRules = Pick<NodeType, "referenceCodeUniqueInStructure" | "referenceCodePrefix">;

/** The place in the tree the code is for. nodeId is null while the node is being created. */
export interface CodePlace {
  structureId: number;
  parentId: number | null;
  nodeId: number | null;
}

/** undefined = look in the whole structure, otherwise only under this parent (null = the top). */
const scopeOf = (type: CodeRules, place: CodePlace): number | null | undefined =>
  type.referenceCodeUniqueInStructure ? undefined : place.parentId;

/** Throws ConflictError (409) if another node already has the code where it must be unique. */
export async function assertReferenceCodeFree(
  nodes: CodeLookup,
  type: CodeRules,
  place: CodePlace,
  code: string,
): Promise<void> {
  const taken = await nodes.existsReferenceCode(place.structureId, code, scopeOf(type, place), place.nodeId);
  if (taken) {
    const where = type.referenceCodeUniqueInStructure ? "in this structure" : "under this parent";
    throw new ConflictError(`A node with reference code '${code}' already exists ${where}`);
  }
}

/** The next code under a parent, e.g. 2.3.4 or HT5. null = no code can be worked out. */
export async function suggestReferenceCode(
  nodes: CodeSource,
  type: CodeRules,
  place: CodePlace,
  parentCode: string | null,
): Promise<string | null> {
  // Types without any of the rules (Förvaring, arkivschema) are numbered freely by the users
  if (!type.referenceCodeUniqueInStructure && !type.referenceCodePrefix) return null;

  let prefix = type.referenceCodePrefix ?? "";
  if (!prefix && place.parentId !== null) {
    if (!parentCode) return null;
    prefix = `${parentCode}.`;
  }

  // All siblings count, whatever their type: a processgrupp and a process share one number series
  const codes = await nodes.findSiblingCodes(place.structureId, place.parentId);
  const numbers = codes
    .filter((c) => c.startsWith(prefix) && /^\d{1,9}$/.test(c.slice(prefix.length)))
    .map((c) => Number(c.slice(prefix.length)));

  // The siblings have codes, but none that can be counted: free text, so do not guess
  if (!type.referenceCodePrefix && codes.length > 0 && numbers.length === 0) return null;

  // Never suggest a code that createNode would refuse
  let next = Math.max(0, ...numbers) + 1;
  while (await nodes.existsReferenceCode(place.structureId, `${prefix}${next}`, scopeOf(type, place), null)) next++;
  return `${prefix}${next}`;
}
