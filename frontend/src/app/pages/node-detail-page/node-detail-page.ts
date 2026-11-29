import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DetailViewComponent } from '../detail-view/detail-view';
import { TreeNode } from '../../models/tree-node.model';

@Component({
  standalone: true,
  imports: [DetailViewComponent],
  selector: 'app-node-detail-page',
  template: `
    @if (isLoading()) {
      <div style="padding: 32px; color: #666;">Laddar nod...</div>
    } @else if (errorMessage()) {
      <div style="padding: 32px; color: #b30000;">{{ errorMessage() }}</div>
    } @else {
      <app-detail-view [node]="selectedNode()"></app-detail-view>
    }
  `
})
export class NodeDetailPage implements OnInit {
  private route = inject(ActivatedRoute);
  private http = inject(HttpClient);

  selectedNode = signal<TreeNode | null>(null);
  isLoading = signal<boolean>(true);
  errorMessage = signal<string | null>(null);

  ngOnInit() {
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

    this.http.get<TreeNode[]>(`/api/node/public/structures/${structureId}/tree`)
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (tree) => {
          const foundNode = this.findNodeById(tree, nodeId);
          if (foundNode) {
            this.selectedNode.set(foundNode);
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

  private findNodeById(nodes: TreeNode[], id: number): TreeNode | null {
    for (const node of nodes) {
      if (node.id === id) return node;
      if (node.children) {
        const found = this.findNodeById(node.children, id);
        if (found) return found;
      }
    }

    return null;
  }
}