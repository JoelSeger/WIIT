export interface StructureTypeProperty {
    structureType: string,
    propertyDefinitionId: number,
    tabKey: string;
    groupKey: string | null;
    sortOrder: number;
    isRequired: boolean | null;
    /** Label on this node type. null = the field's own label. det är våran eget typ */
    labelOverride: string | null;
}
