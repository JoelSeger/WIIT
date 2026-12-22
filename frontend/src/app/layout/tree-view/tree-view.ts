import { Component, inject, input, signal, computed, output, effect, untracked, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NavigationEnd, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, filter } from 'rxjs';
import { LoadingSpinner } from '../../components/loading-spinner/loading-spinner';
import { TreeRefreshService } from '../../core/services/tree-refresh.service';

// Same shape as the backend TreeNode (backend/src/models/node/treeNode.ts)
export interface NodeValue {
  id: number;
  nodeId: number;
  propertyDefinitionId: number;
  value: string;
  valueOrder: number;
  definition?: { id: number; name: string; isPublic: boolean; sortOrder: number };
}
export interface NodeType { id: number; name: string; code?: string }
export interface TreeNode {
  id: number;
  parentId: number | null;
  nodeTypeId: number;
  title: string;
  referenceCode: string | null;
  isPublished: boolean | number;
  nodeType: NodeType;
  values: NodeValue[];
  children: TreeNode[];
}
export interface FlatTreeNode extends TreeNode {
  level: number;
  hasChildren: boolean;
  isExpanded: boolean;
}

/** F4.3 Tree-view, F4.3.1 Expand/Collapse */
@Component({
  imports: [LoadingSpinner],
  selector: 'app-tree-view',
  styleUrl: './tree-view.scss',
  templateUrl: './tree-view.html',
})
export class TreeView implements OnDestroy {
  private http = inject(HttpClient);
  private router = inject(Router);
  private treeRefresh = inject(TreeRefreshService);
  private request?: Subscription;

  structureId = input.required<number>();
  nodeSelected = output<FlatTreeNode>();

  nodes = signal<TreeNode[]>([]);
  expandedIds = signal<Set<number>>(new Set());
  selectedId = signal<number | null>(null);
  isLoading = signal<boolean>(true);
  hasError = signal<boolean>(false);

  flatNodes = computed(() => this.flatten(this.nodes(), this.expandedIds(), 0));

  constructor() {
    // Reload when another structure is chosen, and after changes to nodes or logout
    effect(() => {
      const id = this.structureId();
      this.treeRefresh.version();
      if (id) untracked(() => this.fetchTree(id));
    });

    // The tree is outside the node's route, so the chosen node is read from the URL
    this.selectedId.set(this.nodeIdFromUrl());
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => {
        this.selectedId.set(this.nodeIdFromUrl());
        this.expandToSelected();
      });
  }

  ngOnDestroy() {
    this.request?.unsubscribe();
  }

  private fetchTree(id: number) {
    this.request?.unsubscribe(); // ignore the answer for a structure that is no longer chosen
    this.isLoading.set(true);
    this.hasError.set(false);

    // The backend returns the tree array directly (no { success, data } wrapper)
    this.request = this.http.get<TreeNode[]>(`/api/tree/structures/${id}`).subscribe({
      next: (tree) => {
        this.nodes.set(tree);
        // Everything starts collapsed. What the user has opened stays open, and the path to the
        // chosen node is opened so that it can be seen.
        this.expandToSelected();
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Kunde inte hämta träd från backend:', err);
        this.nodes.set([]);
        this.hasError.set(true);
        this.isLoading.set(false);
      },
    });
  }

  private nodeIdFromUrl(): number | null {
    const match = this.router.url.match(/^\/structures\/\d+\/nodes\/(\d+)/);
    return match ? Number(match[1]) : null;
  }

  /** Opens the nodes above the chosen one, so that it is visible */
  private expandToSelected() {
    const above = this.ancestorIds(this.nodes(), this.selectedId());
    if (above.length > 0) this.expandedIds.update((open) => new Set([...open, ...above]));
  }

  private ancestorIds(nodes: TreeNode[], targetId: number | null, above: number[] = []): number[] {
    for (const node of nodes) {
      if (node.id === targetId) return above;
      const found = this.ancestorIds(node.children ?? [], targetId, [...above, node.id]);
      if (found.length > 0) return found;
    }
    return [];
  }

  toggle(id: number, event?: Event) {
    event?.stopPropagation();
    const next = new Set(this.expandedIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.expandedIds.set(next);
  }

  selectNode(node: FlatTreeNode) {
    this.selectedId.set(node.id);
    this.nodeSelected.emit(node);
    if (node.hasChildren) this.toggle(node.id);
  }

  private flatten(nodes: TreeNode[], expanded: Set<number>, level: number): FlatTreeNode[] {
    let result: FlatTreeNode[] = [];
    for (const node of nodes) {
      const hasChildren = !!node.children && node.children.length > 0;
      const isExpanded = expanded.has(node.id);
      result.push({ ...node, level, hasChildren, isExpanded });
      if (hasChildren && isExpanded) {
        result = result.concat(this.flatten(node.children, expanded, level + 1));
      }
    }
    return result;
  }

  /** e.g. "3.2.1 Hantera kursplaner" or "HT1 Begäran om utlämnande av allmän handling" */
  getLabel(node: FlatTreeNode): string {
    const title = node.title || `Namnlös nod (${node.id})`;
    return node.referenceCode ? `${node.referenceCode} ${title}` : title;
  }

  getIcon(node: FlatTreeNode): string {
    if (node.level === 0) return '/landmark.png';
    if (node.level === 1) return '/warehouse.png';
    if (node.level === 2) return '/shelving-unit.png';
    return '/file-text.png';
  }
}