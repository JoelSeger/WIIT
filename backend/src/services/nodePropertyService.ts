import { type Repositories } from "../repos/repositories";
import type { NodePropertyValues } from "../models/node/nodePropertyValues";
import type { Node } from "../models/node/node";
import type { PropertyTab } from "../models/property/propertyTab";
import type {
  FormField,
  FormFieldValue,
  FormTab,
  NodeForm,
  NodeHeader,
  PropertyValueInput,
} from "../types/node.properties.types";
import { NotFoundError, ValidationError } from "../services/errorService";
import { UnitOfWork } from "../config/db";
import { EMPTY, checkOwnPublished, coerce, isEmpty, toDateString, toFormValue } from "./propertyValueHelper";
import { suggestReferenceCode } from "./referenceCodeRules";



export class NodePropertyService {
  constructor(private readonly uow: UnitOfWork) {}

  // ---------------------------------------------------------------------------
  // Read: the form of one node = its fields (for its node type) + the current values
  // ---------------------------------------------------------------------------

  async getForm(nodeId: number): Promise<NodeForm> {
    return this.buildForm(this.uow.repos, nodeId);
  }

  async buildForm(repos: Repositories, nodeId: number): Promise<NodeForm> {
    const node = await repos.nodes.findById(nodeId);
    if (!node) throw new NotFoundError(`Node ${nodeId} was not found`);

    const nodeType = await repos.nodeTypes.findOne(node.nodeTypeId);
    const structure = await repos.structures.findById(node.structureId);
    const stored = await repos.nodeProperties.findByNodeId(nodeId);
    return this.assembleForm(repos, nodeId, node, nodeType, structure, stored);
  }

  /**
   * The empty form for a node that does not exist yet. The same shape, tabs and fields as getForm
   * gives for a node of that type, but nodeId is null and nothing is filled in.
   */
  async getNewForm(structureId: number, nodeTypeCode: string, parentId: number | null = null): Promise<NodeForm> {
    const repos = this.uow.repos;

    const structure = await repos.structures.findById(structureId);
    if (!structure) throw new NotFoundError(`Structure ${structureId} was not found`);
    const nodeType = await repos.nodeTypes.findByCode(nodeTypeCode);
    if (!nodeType) throw new NotFoundError(`Node type '${nodeTypeCode}' does not exist or is inactive`);
    if (nodeType.structureType !== structure.structureType) {
      throw new ValidationError(
        `Node type '${nodeTypeCode}' belongs to ${nodeType.structureType} structures, ` +
        `but structure ${structure.id} is ${structure.structureType}`,
      );
    }

    let parentCode: string | null = null;
    if (parentId !== null) {
      const parent = await repos.nodes.findById(parentId);
      if (!parent) throw new NotFoundError(`Parent node ${parentId} was not found`);
      if (parent.structureId !== structureId) {
        throw new ValidationError("Parent node must belong to the same structure");
      }
      parentCode = parent.referenceCode ?? null;
    }

    const form = await this.assembleForm(repos, null, { title: "", nodeTypeId: nodeType.id }, nodeType, structure, []);
    // Without a parent only a type that may lie at the top has a place to suggest a code for
    const suggestedReferenceCode = parentId === null && !nodeType.canBeRoot
        ? null
        : await suggestReferenceCode(repos.nodes, nodeType, { structureId, parentId, nodeId: null }, parentCode);
    return { ...form, suggestedReferenceCode };
  }

  /** Puts a form together, for an existing node and for a new one, so the two always look the same. */
  private async assembleForm(
      repos: Repositories,
      nodeId: number | null,
      node: Partial<Node> & Pick<Node, "title" | "nodeTypeId">,
      nodeType: { code: string; name: string } | undefined,
      structure: { name: string } | undefined,
      stored: NodePropertyValues[],
  ): Promise<NodeForm> {
    const defs = await repos.propertyDefinitions.findActiveByNodeType(node.nodeTypeId);
    const options = await repos.propertyDefinitions.findActiveOptions(defs.filter((d) => d.dataType === "enum").map((d) => d.id));
    const allTabs = await repos.propertyDefinitions.findActiveTabs();

    const byTab = new Map<string, FormField[]>();
    for (const def of defs) {
      const tabKey = this.asTabKey(def.tabKey, allTabs);
      const field: FormField = {
        key: def.key,
        label: def.label,
        dataType: def.dataType,
        isRequired: !!def.isRequired,
        isPublic: def.isPublic !== false,
        isRepeatable: !!def.isRepeatable,
        hasOwnPublished: !!def.hasOwnPublished,
        groupKey: def.groupKey,
        helpText: def.helpText,
        options: options.filter((o) => o.propertyDefinitionId === def.id).map((o) => o.value),
        values: stored
            .filter((v) => v.propertyDefinitionId === def.id)
            .map((v) => toFormValue(def, v)),
      };
      byTab.set(tabKey, [...(byTab.get(tabKey) ?? []), field]);
    }

    // Tab order and labels come from property_tabs (migration 013). Only tabs with fields are sent.
    const tabs: FormTab[] = allTabs.filter((t) => byTab.has(t.key)).map((t) => ({
      tabKey: t.key,
      label: t.label,
      kind: t.kind,
      fields: byTab.get(t.key)!,
    }));

    // The columns of the node itself (Namn, Beteckning, Giltig från/till …). They are not property
    // definitions, but the Allmänt tab shows them next to the fields, so the form carries them too.
    const header: NodeHeader = {
      title: node.title,
      referenceCode: node.referenceCode ?? null,
      previousReferenceCode: node.previousReferenceCode ?? null,
      validFrom: toDateString(node.validFrom),
      validTo: toDateString(node.validTo),
      description: node.description ?? null,
      isPublished: !!node.isPublished,
      rowVersion: Buffer.isBuffer(node.rowVersion) ? node.rowVersion.toString("base64") : null,
      nodeTypeName: nodeType?.name ?? "",
      structureName: structure?.name ?? "",
    };

    return { nodeId, nodeTypeCode: nodeType?.code ?? "", node: header, tabs };
  }

  // ---------------------------------------------------------------------------
  // Write
  // ---------------------------------------------------------------------------

  /**
   * The stored values of the given fields of one node, as the form shows them. Used to record
   * what an edit changed (change_log). Call inside the transaction that does the edit.
   */
  async snapshotValues(
      repos: Repositories,
      node: Pick<Node, "id" | "nodeTypeId">,
      keys: string[],
  ): Promise<Record<string, FormFieldValue[]>> {
    const result: Record<string, FormFieldValue[]> = {};
    if (keys.length === 0) return result;

    const defs = (await repos.propertyDefinitions.findActiveByNodeType(node.nodeTypeId))
        .filter((d) => keys.includes(d.key));
    const stored = await repos.nodeProperties.findByNodeId(node.id);

    for (const def of defs) {
      result[def.key] = stored
          .filter((v) => v.propertyDefinitionId === def.id)
          .map((v) => toFormValue(def, v));
    }
    return result;
  }

  /** Saves some fields of an existing node (e.g. everything on one tab). */
  async saveValues(nodeId: number, inputs: PropertyValueInput[], userId?: number | null): Promise<NodeForm> {
    await this.uow.run(async (repos) => {
      const node = await repos.nodes.findById(nodeId);
      if (!node) throw new NotFoundError(`Node ${nodeId} was not found`);
      await this.saveValuesInTransaction(repos, node, inputs, userId, false);
    });
    return this.getForm(nodeId);
  }

  /**
   * Same, inside a transaction started by someone else (used by node creation, so the node and
   * its values are saved together or not at all).
   *
   * requireAll = true  (creating a node): every isRequired field must be present.
   * requireAll = false (editing): only the fields sent are checked.
   */
  async saveValuesInTransaction(
      repos: Repositories,
      node: Pick<Node, "id" | "nodeTypeId" | "structureId">,
      inputs: PropertyValueInput[] | undefined,
      userId: number | null | undefined,
      requireAll: boolean,
  ): Promise<void> {
    const list = inputs ?? [];
    const defRepo = repos.propertyDefinitions;
    const defs = await defRepo.findActiveByNodeType(node.nodeTypeId);
    if (list.length === 0 && !(requireAll && defs.some((d) => d.isRequired))) return;

    const defsByKey = new Map(defs.map((d) => [d.key, d]));
    const options = await defRepo.findActiveOptions(defs.filter((d) => d.dataType === "enum").map((d) => d.id));

    // 1. group by field; unknown fields are an error, not silently ignored
    const byKey = new Map<string, PropertyValueInput[]>();
    for (const input of list) {
      if (!defsByKey.has(input.key)) {
        throw new ValidationError(`Field '${input.key}' does not exist for this node type`);
      }
      byKey.set(input.key, [...(byKey.get(input.key) ?? []), input]);
    }

    // 2. validate and build the rows
    const rows: Omit<NodePropertyValues, "id">[] = [];
    for (const [key, group] of byKey) {
      const def = defsByKey.get(key)!;
      const allowed = options.filter((o) => o.propertyDefinitionId === def.id).map((o) => o.value);
      const seenRows = new Set<number>();
      let kept = 0;

      group.forEach((input, position) => {
        const { isOwn, publishedText } = checkOwnPublished(def, input);
        const hasValue = !isEmpty(input.value);
        // An unchecked Eget with nothing else in the row means "not filled in": nothing is stored.
        if (!hasValue && isOwn !== true && publishedText === null) return;

        const rowIndex = def.isRepeatable ? (input.rowIndex ?? position) : 0;
        if (!Number.isInteger(rowIndex) || rowIndex < 0) {
          throw new ValidationError(`Field '${key}': rowIndex must be 0 or higher`);
        }
        if (seenRows.has(rowIndex)) {
          throw new ValidationError(
              def.isRepeatable
                  ? `Field '${key}': row ${rowIndex} was sent twice`
                  : `Field '${key}' can only have one value`,
          );
        }
        seenRows.add(rowIndex);
        kept++;

        rows.push({
          nodeId: node.id,
          propertyDefinitionId: def.id,
          ...(hasValue ? coerce(def, input.value, allowed) : EMPTY),
          valueOrder: rowIndex,
          isOwn,
          publishedText,
          updatedAt: new Date(),
          updatedBy: userId ?? null,
        });
      });

      if (!def.isRepeatable && kept > 1) {
        throw new ValidationError(`Field '${key}' can only have one value`);
      }
      if (def.isRequired && kept === 0) {
        throw new ValidationError(`Field '${def.label}' is required`);
      }
    }

    if (requireAll) {
      for (const def of defs) {
        if (def.isRequired && !byKey.has(def.key)) {
          throw new ValidationError(`Field '${def.label}' is required`);
        }
      }
    }

    // 3. replace the stored values of exactly the fields that were sent
    const ids = [...byKey.keys()].map((k) => defsByKey.get(k)!.id);
    await repos.nodeProperties.replaceValues(node.id, ids, rows);
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * A field on a tab that is retired (or missing) is shown on Allmänt, so its values do not
   * disappear from the form.
   */
  private asTabKey(value: string | null, tabs: PropertyTab[]): string {
    return value && tabs.some((t) => t.key === value) ? value : "allmant";
  }
}