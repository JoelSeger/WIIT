export interface NodeType {
    id: number;
    code: string;
    name: string;
}

export interface NodeValue {
    id: number;
    nodeId: number;
    propertyDefinitionId: number;
    valueText?: string | null;
    valueNumber?: number | null;
    valueDate?: string | null;
    valueBoolean?: boolean | null;
    valueOrder?: number;
    definition: {
        id: number;
        label: string;
        dataType: string;
    };
}

export interface TreeNode {
    id: number;
    structureId: number; 
    parentId: number | null;
    referenceCode: string | null;
    previousReferenceCode: string | null;
    title: string;
    sortOrder: number;
    isPublished: boolean | null;
    validFrom: string | null;
    validTo: string | null;
    description: string | null;
    portalUrl: string | null;
    nodeType: NodeType;
    values: NodeValue[];
    children: TreeNode[];
}
