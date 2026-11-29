import { Component, inject, signal, DestroyRef, computed } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DetailViewComponent } from '../detail-view/detail-view';
import { TreeNode } from '../../models/tree-node.model';
import { LoadingSpinner } from '../../components/loading-spinner/loading-spinner';

@Component({
  standalone: true,
  imports: [DetailViewComponent, LoadingSpinner],
  selector: 'app-node-detail-page',
  template: `
    @if (isLoading()) {
      <div style="display: flex; justify-content: center; align-items: center; height: 50vh;">
      <app-loading-spinner></app-loading-spinner>
      </div>
    } @else if (errorMessage()) {
      <div style="padding: 32px; color: #b30000;">{{ errorMessage() }}</div>
    } @else {
      <app-detail-view 
      [node]="selectedNode()" 
      [ancestors]="ancestors()">
      </app-detail-view>
    }
  `
})
export class NodeDetailPage {
  private route = inject(ActivatedRoute);
  private http = inject(HttpClient);
  private destroyRef = inject(DestroyRef);

  selectedNode = signal<TreeNode | null>(null);
  isLoading = signal<boolean>(true);
  errorMessage = signal<string | null>(null);
  ancestors = signal<TreeNode[]>([]);

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(params => {
      const structureId = Number(params.get('structureId'));
      const nodeId = Number(params.get('nodeId'));

      if (structureId && nodeId) {
        this.fetchTreeAndFindNode(structureId, nodeId);
      } else {
        this.errorMessage.set('Ogiltig adress.');
        this.isLoading.set(false);
      }
    });
  }

  private fetchTreeAndFindNode(structureId: number, nodeId: number) {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.selectedNode.set(null);
    this.ancestors.set([]);

    this.http.get<TreeNode[]>(`/api/node/public/structures/${structureId}/tree`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (tree) => {
          const path = this.findPathToNode(tree, nodeId);

          if (path && path.length > 0) {
            const foundNode = path[path.length - 1];
            const parents = path.slice(0, -1);

            this.selectedNode.set(foundNode);
            this.ancestors.set(parents);
          } else {
              this.errorMessage.set('Noden existerar inte, eller är inte publicerad.');
          }
          this.isLoading.set(false);
        },
        error: () => {
          this.errorMessage.set('Kunde inte hämta data från servern.');
          this.isLoading.set(false);
        }
    });
}

  private findPathToNode(nodes: TreeNode[], targetId: number, currentPath: TreeNode[] = []): TreeNode[] | null {
    for (const node of nodes) {
      const newPath = [...currentPath, node];

      if (node.id === targetId) {
        return newPath;
      }

      if (node.children && node.children.length > 0) {
        const found = this.findPathToNode(node.children, targetId, newPath);
        if (found) return found;
      }
    }
    return null;
  }
}