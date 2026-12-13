/** Types for GET/POST/DELETE /api/nodes/:id/relations (F2, F2.1). */

/** POST /api/nodes/:id/relations, after the controller has checked the body. */
export interface CreateRelationRequest {
  fromNodeId: number;
  relationTypeCode: string;
  toNodeId: number;
  note: string | null;
  validFrom: string | null;   // YYYY-MM-DD
  validTo: string | null;
  /** Taken from the logged-in user by the controller, never from the body. */
  createdBy: number | null;
}

/** DELETE /api/nodes/:id/relations/:relationId */
export interface RemoveRelationRequest {
  nodeId: number;
  relationId: number;
  removedBy: number | null;
}

/** What the repository inserts. Dates as text, as the request has them. */
export interface NewNodeRelation {
  relationTypeId: number;
  fromNodeId: number;
  toNodeId: number;
  note: string | null;
  validFrom: string | null;
  validTo: string | null;
  createdBy: number | null;
}

/** One relation seen from one node: one row of the repository's join. */
export interface RelationRow {
  relationId: number;
  relationType: string;
  name: string;
  inverseName: string | null;
  nodeId: number;
  referenceCode: string | null;
  title: string;
  isPublished: boolean | number | null;   // MSSQL: boolean, SQLite: 0/1
  nodeType: string;
  structureId: number;
  structureName: string;
  structureType: string;
  note: string | null;
  validFrom: Date | string | null;
  validTo: Date | string | null;
}

/** One relation in the answer of GET. */
export interface RelationView {
  relationId: number;
  relationType: string;
  /** "förvaras i" on the handlingstyp, "innehåller" on the node in the Förvaring */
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
  note: string | null;
  validFrom: Date | string | null;
  validTo: Date | string | null;
}

/** A relation this node may get (from relation_type_rules), so the frontend knows what to offer. */
export interface AllowedRelation {
  relationType: string;
  name: string;
  toStructureType: string;
}

/** The answer of GET /api/nodes/:id/relations */
export interface NodeRelationsView {
  nodeId: number;
  /** Relations from this node, e.g. the handlingstyp's "förvaras i" */
  outgoing: RelationView[];
  /** Relations to this node, e.g. what a Svit "innehåller" */
  incoming: RelationView[];
  /** Empty for the public */
  allowed: AllowedRelation[];
}
