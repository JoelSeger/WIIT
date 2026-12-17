import { Component, inject, signal, DestroyRef } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DetailViewComponent } from '../detail-view/detail-view';
import { NodeEditForm } from '../node-edit-form/node-edit-form';
import { TreeNode } from '../../models/tree-node.model';
import { LoadingSpinner } from '../../components/loading-spinner/loading-spinner';
import { LoginService } from '../../core/services/login.service';

@Component({
  standalone: true,
  imports: [DetailViewComponent, NodeEditForm, LoadingSpinner],
  selector: 'app-node-detail-page',
  template: `
    @if (isLoading()) {
      <div style="display: flex; justify-content: center; align-items: center; height: 50vh;">
        <app-loading-spinner></app-loading-spinner>
      </div>
    } @else if (errorMessage()) {
      <div style="padding: 32px; color: #b30000;">{{ errorMessage() }}</div>
    } @else if (isEditing()) {
      <app-node-edit-form
        [nodeId]="selectedNode()!.id"
        (cancel)="isEditing.set(false)"
        (saved)="onSaved()">
      </app-node-edit-form>
    } @else {
      @if (actionError()) {
        <div style="margin: 16px 32px; padding: 12px; background: #fef2f2; color: #b91c1c; border: 1px solid #fca5a5; border-radius: 4px;">
          {{ actionError() }}
        </div>
      }
      <app-detail-view
        [node]="selectedNode()"
        [ancestors]="ancestors()"
        (editRequested)="onEditNode($event)"
        (addChildRequested)="onAddChild($event)"
        (publishRequested)="onPublishToggle($event)"
        (deleteRequested)="onDeleteNode($event)">
      </app-detail-view>
    }
  `
})
export class NodeDetailPage {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private destroyRef = inject(DestroyRef);

  selectedNode = signal<TreeNode | null>(null);
  isLoading = signal<boolean>(true);
  errorMessage = signal<string | null>(null);
  actionError = signal<string | null>(null);
  ancestors = signal<TreeNode[]>([]);
  structureId = signal<number>(0);
  actionSuccess = signal<string | null>(null);
  isEditing = signal<boolean>(false);

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(params => {
      const structureId = Number(params.get('structureId'));
      const nodeId = Number(params.get('nodeId'));

      this.structureId.set(structureId);
      this.isEditing.set(false);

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
  this.actionError.set(null);
  this.selectedNode.set(null);
  this.ancestors.set([]);

  this.http.get<TreeNode[]>(`/api/tree/structures/${structureId}`)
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

  onEditNode(_id: number) {
    this.actionError.set(null);
    this.isEditing.set(true);
  }

  onSaved() {
    this.isEditing.set(false);
    const id = this.selectedNode()?.id;
    if (id) this.fetchTreeAndFindNode(this.structureId(), id);
  }

  onAddChild(parentId: number) {
    console.log('Skapa undernod till:', parentId);
  }

  onPublishToggle(node: TreeNode) {
    this.actionError.set(null);
    const newStatus = !node.isPublished;

    this.http.patch(`/api/nodes/${node.id}/publish`, { isPublished: newStatus }).subscribe({
      next: () => {
        this.fetchTreeAndFindNode(this.structureId(), node.id);
      },
      error: (err) => {
        this.actionError.set(err.error?.error || 'Kunde inte ändra publiceringsstatus.');
      }
    });
  }

  onDeleteNode(id: number) {
    if (!confirm('Är du säker på att du vill radera denna nod?')) return;

    this.actionError.set(null);
    this.http.delete(`/api/nodes/${id}`).subscribe({
      next: () => {
        this.actionSuccess.set('Noden har raderats.');
        setTimeout(() => this.actionSuccess.set(null), 3000);

        const parentId = this.ancestors().at(-1)?.id;
        if (parentId) {
          this.router.navigate(['/structures', this.structureId(), 'nodes', parentId]);
        } else {
          this.router.navigate(['/archive-structure']); // eller vad din trädsida heter
        }
      },
      error: (err) => {
        if (err.status === 409) {
          this.actionError.set(err.error?.error || 'Noden har undernoder. Ta bort dessa först.');
        } else {
          this.actionError.set(err.error?.error || 'Kunde inte ta bort noden.');
        }
      }
    });
  }
}
