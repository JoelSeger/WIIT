import type { Node } from "./node";
import type { NodeType } from "./nodeType";
import type { NodePropertyValues } from "./nodePropertyValues";
import type { PropertyDefinition } from "../property/propertyDefinition";

/** A field in the tree, together with the tab it is shown in. tabKey is always filled in. */
export interface TreeFieldDefinition extends PropertyDefinition {
  tabKey: string;
  tabLabel: string;
  tabSortOrder: number;
}

export interface NodeValue extends NodePropertyValues {
  definition: TreeFieldDefinition;
}

// rowVersion is a Buffer used for optimistic locking, so it is left out of the tree
export interface TreeNode extends Omit<Node, "rowVersion"> {
  nodeType: NodeType;
  values: NodeValue[];
  children: TreeNode[];
}
