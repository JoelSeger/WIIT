import { Component, inject, input, signal, computed, output, effect, OnDestroy, DestroyRef } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NavigationEnd, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { LoadingSpinner } from '../../components/loading-spinner/loading-spinner';
import { TreeRefreshService } from '../../core/services/tree-refresh.service';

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
  private destroyRef = inject(DestroyRef);
  private refreshService = inject(TreeRefreshService);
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
    // Reload when another structure is chosen
    effect(() => {
      const id = this.structureId();
      this.refreshService.version();
      if (id) this.fetchTree(id);
    });

    this.router.events
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(event => {
        if (event instanceof NavigationEnd) {
        const match = event.urlAfterRedirects.match(/\/nodes\/(\d+)/);
        const id = (match ? Number(match[1]) : null);
        this.selectedId.set(id);
        if (id) this.expandPathTo(id);
        }
      });
    const start = this.router.url.match(/\/nodes\/(\d+)/);
    if (start) this.selectedId.set(Number(start[1]));
  }

  private expandPathTo(targetId: number): void {
    const path = this.findPath(this.nodes(), targetId);
    if (!path || path.length <2) return;

    const next = new Set(this.expandedIds());
    for (const node of path.slice(0, -1)) {
      next.add(node.id);
    }
    this.expandedIds.set(next);
  }

  private findPath(nodes: TreeNode[], targetId: number, current: TreeNode[] = []): TreeNode[] | null {
    for (const node of nodes) {
      const nextPath = [...current, node];
      if (node.id === targetId) return nextPath;
      if (node.children && node.children.length > 0) {
        const found = this.findPath(node.children, targetId, nextPath);
        if (found) return found;
      }
    }
    return null;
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
        const prevExpanded = this.expandedIds();
        this.nodes.set(tree);
        if (prevExpanded.size === 0) {
          this.expandedIds.set(new Set(tree.map((n) => n.id))); // roots open from start
        }
        const selected = this.selectedId();
        if (selected) this.expandPathTo(selected);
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
