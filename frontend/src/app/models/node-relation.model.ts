/** GET /api/nodes/:id/relations */

export interface NodeRelation {
  relationId: number;
  relationType: string;
  /** "förvaras i" på handlingstypen, "innehåller" på noden i förvaringen */
  label: string;
  node: {
    id: number;
    referenceCode: string | null;
    title: string;
    nodeType: string;
    structureId: number;
    structureName: string;
    structureType: string;
  };
}

/** En relation som noden får ha enligt reglerna i backend. */
export interface AllowedRelation {
  relationType: string;
  name: string;
  toStructureType: string;
}

export interface NodeRelations {
  nodeId: number;
  outgoing: NodeRelation[];
  incoming: NodeRelation[];
  /** Tom för besökare */
  allowed: AllowedRelation[];
}
