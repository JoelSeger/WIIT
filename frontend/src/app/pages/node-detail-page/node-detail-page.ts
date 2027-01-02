import { Component, inject, signal, DestroyRef, OnDestroy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DetailViewComponent } from '../detail-view/detail-view';
import { NodeEditForm, FormTab } from '../node-edit-form/node-edit-form';
import { NodeCreateForm } from '../node-create-form/node-create-form';
import { TreeNode } from '../../models/tree-node.model';
import { LoadingSpinner } from '../../components/loading-spinner/loading-spinner';
import { NotificationPopup } from '../../components/notification-popup/notification-popup';
import { TreeRefreshService } from '../../core/services/tree-refresh.service';

@Component({
  standalone: true,
  imports: [DetailViewComponent, NodeEditForm, NodeCreateForm, LoadingSpinner, NotificationPopup],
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
    } @else if (isCreating() && createParentId() !== null) {
      <app-node-create-form
        [structureId]="structureId()"
        [parentId]="createParentId()!"
        (cancel)="isCreating.set(false)"
        (created)="onCreated($event)">
      </app-node-create-form>
    } @else {
      <app-detail-view
        [node]="selectedNode()"
        [ancestors]="ancestors()"
        (editRequested)="onEditNode($event)"
        (addChildRequested)="onAddChild($event)"
        (publishRequested)="onPublishToggle($event)"
        (deleteRequested)="onDeleteNode($event)">
      </app-detail-view>
    }

    @if (deleteCandidate(); as node) {
      <div class="modal-backdrop" (click)="cancelDelete()">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="delete-title"
             (click)="$event.stopPropagation()">
          <h3 id="delete-title">Radera noden?</h3>
          <p>Är du säker på att du vill radera <strong>{{ node.title }}</strong>? Detta går inte att ångra.</p>
          <div class="modal-actions">
            <button type="button" class="btn btn-outline" (click)="cancelDelete()">Avbryt</button>
            <button type="button" class="btn btn-danger" (click)="confirmDelete()">Radera</button>
          </div>
        </div>
      </div>
    }

    @if (notificationMessage()) {
      <app-notification-popup
        [type]="notificationType()"
        [message]="notificationMessage()!"
        (closed)="notificationMessage.set(null)">
      </app-notification-popup>
    }
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.4);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1000;
    }
    .modal {
      background: #fff;
      padding: 24px;
      border-radius: 8px;
      max-width: 420px;
      width: 90%;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
    }
    .modal h3 {
      margin: 0 0 12px;
      font-size: 18px;
      color: #333;
    }
    .modal p {
      margin: 0;
      color: #505050;
      font-size: 14px;
      line-height: 1.5;
    }
    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 20px;
    }
    .btn {
      padding: 0.75rem 1.5rem;
      border-radius: 20px;
      font-size: 1rem;
      font-weight: 500;
      cursor: pointer;
      border: 1px solid transparent;
    }
    .btn-outline {
      background: #fff;
      border-color: #666;
      color: #333;
    }
    .btn-outline:hover {
      background: #f0f0f0;
    }
    .btn-danger {
      background: #b91c1c;
      border-color: #b91c1c;
      color: #fff;
    }
    .btn-danger:hover {
      background: #991b1b;
      border-color: #991b1b;
    }
  `]
})
export class NodeDetailPage implements OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private destroyRef = inject(DestroyRef);
  private treeRefresh = inject(TreeRefreshService);

  selectedNode = signal<TreeNode | null>(null);
  isLoading = signal<boolean>(true);
  errorMessage = signal<string | null>(null);
  actionError = signal<string | null>(null);
  ancestors = signal<TreeNode[]>([]);
  structureId = signal<number>(0);
  deleteCandidate = signal<TreeNode | null>(null);

  isEditing = signal<boolean>(false);
  isCreating = signal<boolean>(false);
  createParentId = signal<number | null>(null);

  notificationType = signal<'success' | 'error'>('success');
  notificationMessage = signal<string | null>(null);
  private notifyTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(params => {
      const structureId = Number(params.get('structureId'));
      const nodeId = Number(params.get('nodeId'));

      this.structureId.set(structureId);
      this.isEditing.set(false);
      this.isCreating.set(false);
      this.createParentId.set(null);
      this.actionError.set(null);
      this.deleteCandidate.set(null);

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
            this.selectedNode.set(foundNode);
            this.ancestors.set(path.slice(0, -1));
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
      if (node.id === targetId) return newPath;
      if (node.children && node.children.length > 0) {
        const found = this.findPathToNode(node.children, targetId, newPath);
        if (found) return found;
      }
    }
    return null;
  }

  private notifySuccess(message: string): void {
    this.notificationType.set('success');
    this.notificationMessage.set(message);
    this.scheduleDismiss();
  }

  private notifyError(message: string): void {
    this.notificationType.set('error');
    this.notificationMessage.set(message);
    this.actionError.set(message);
    this.scheduleDismiss();
  }

  private scheduleDismiss(): void {
    clearTimeout(this.notifyTimer);
    this.notifyTimer = setTimeout(() => this.notificationMessage.set(null), 4000);
  }

  ngOnDestroy(): void {
    clearTimeout(this.notifyTimer);
  }

  onEditNode(_id: number) {
    this.actionError.set(null);
    this.isEditing.set(true);
  }

  onSaved() {
    this.isEditing.set(false);
    this.notifySuccess('Ändringarna sparades.');
    this.treeRefresh.refresh();
    const id = this.selectedNode()?.id;
    if (id) this.fetchTreeAndFindNode(this.structureId(), id);
  }

  onAddChild(parentId: number) {
    this.actionError.set(null);
    this.createParentId.set(parentId);
    this.isCreating.set(true);
  }

  onCreated(newId: number) {
    this.isCreating.set(false);
    this.createParentId.set(null);
    this.notifySuccess('Noden skapades.');
    this.treeRefresh.refresh();
    this.router.navigate(['/structures', this.structureId(), 'nodes', newId]);
  }

  onPublishToggle(node: TreeNode) {
    this.actionError.set(null);
    const newStatus = !node.isPublished;

    this.http.patch<{ data: { changedCount: number } }>(
      `/api/nodes/${node.id}/publish`, { isPublished: newStatus },
    ).subscribe({
      next: (res) => {
        const count = res.data.changedCount;
        const verb = newStatus ? 'publicerades' : 'avpublicerades';
        this.notifySuccess(count === 1 ? `1 nod ${verb}.` : `${count} noder ${verb}.`);
        this.treeRefresh.refresh();
        this.fetchTreeAndFindNode(this.structureId(), node.id);
      },
      error: (err) => {
        this.notifyError(err.error?.error || 'Kunde inte ändra publiceringsstatus.');
      }
    });
  }

  onDeleteNode(_id: number) {
    const node = this.selectedNode();
    if (node) this.deleteCandidate.set(node);
  }

  cancelDelete() {
    this.deleteCandidate.set(null);
  }

  confirmDelete() {
    const node = this.deleteCandidate();
    if (!node) return;

    this.deleteCandidate.set(null);
    this.actionError.set(null);

    this.http.delete(`/api/nodes/${node.id}`).subscribe({
      next: () => {
        this.notifySuccess('Noden har raderats.');
        this.treeRefresh.refresh();
        const parentId = this.ancestors().at(-1)?.id;
        if (parentId) {
          this.router.navigate(['/structures', this.structureId(), 'nodes', parentId]);
        } else {
          this.router.navigate(['/archive-structure']);
        }
      },
      error: (err) => {
        if (err.status === 409 || err.status === 400) {
          this.notifyError(err.error?.error || 'Noden har undernoder. Ta bort dessa först.');
        } else {
          this.notifyError(err.error?.error || 'Kunde inte ta bort noden.');
        }
      }
    });
  }
}
