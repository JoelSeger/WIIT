import { Component, HostListener, ElementRef, ViewChild, inject, signal, effect, untracked, OnDestroy } from '@angular/core';
import { RouterLink, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { TreeView, FlatTreeNode } from '../tree-view/tree-view';
import { LoginService } from '../../core/services/login.service';
import { TreeRefreshService } from '../../core/services/tree-refresh.service';

export interface StructureSummary {
  id: number;
  code: string;
  name: string;
  structureType: 'klassificering' | 'arkivforteckning' | 'forvaring';
  isPublished: boolean | number;
  version: string | null;
}

@Component({
  imports: [RouterLink, TreeView],
  selector: 'app-menu',
  styleUrl: './menu.scss',
  templateUrl: './menu.html',
})
export class Menu implements OnDestroy {
  @ViewChild('menuContainer') menuContainer!: ElementRef<HTMLElement>;
  private http = inject(HttpClient);
  private router = inject(Router);
  private treeRefresh = inject(TreeRefreshService);
  private request?: Subscription;
  loginService = inject(LoginService)

  isOpen = true; // Trädvyn är öppen som standard

  menuWidth = 350;
  private isResizing = false;
  private startX = 0;
  private startWidth = 0;

  structures = signal<StructureSummary[]>([]);
  expandedStructures = signal<Set<number>>(new Set());
  selectedNode = signal<FlatTreeNode | null>(null);
  isLoadingStructures = signal<boolean>(true);
  structureError = signal<boolean>(false);

  constructor() {
    // Load at start, and again after an import, changes to nodes or logout
    effect(() => {
      this.treeRefresh.version();
      untracked(() => this.fetchStructures());
    });
  }

  ngOnDestroy() {
    this.request?.unsubscribe();
  }

  /** The old list stays on screen while the new one loads, so that opened trees stay open */
  private fetchStructures() {
    this.request?.unsubscribe();
    this.request = this.http.get<{ success: boolean; data: StructureSummary[] }>('/api/structures/summaries').subscribe({
      next: (res) => {
        const published = res.data ?? [];

        const sorted = [...published].sort((a, b) => {
          const order: Record<string, number> = { klassificering: 1, forvaring: 2, arkivforteckning: 3 };
          return (order[a.structureType] ?? 99) - (order[b.structureType] ?? 99);
        });

        // New structures start open, and what the user has closed stays closed
        const known = new Set(this.structures().map((s) => s.id));
        const added = sorted.filter((s) => !known.has(s.id)).map((s) => s.id);
        this.expandedStructures.update((open) => new Set([...open, ...added]));
        this.structures.set(sorted);

        this.structureError.set(false);
        this.isLoadingStructures.set(false);
      },
      error: (err) => {
        console.error('Fel vid hämtning av strukturer:', err);
        this.structureError.set(true);
        this.isLoadingStructures.set(false);
      },
    });
  }

  getStructureLabel(type: string): string {
    switch (type) {
      case 'klassificering': return 'Struktur';
      case 'forvaring': return 'Förvaring';
      case 'arkivforteckning': return 'Arkivförteckning';
      default: return type;
    }
  }

  toggleStructure(id: number, event: Event): void {
    event.stopPropagation();
    const next = new Set(this.expandedStructures());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.expandedStructures.set(next);
  }

  toggleMenu(): void {
    this.isOpen = !this.isOpen;
    this.isResizing = false;
  }

  startResize(event: MouseEvent): void {
    if (!this.isOpen || event.button !== 0) return;
    this.isResizing = true;
    this.startX = event.clientX;
    this.startWidth = this.menuContainer.nativeElement.offsetWidth;
    event.preventDefault();
  }

  @HostListener('document:mousemove', ['$event'])
  onMouseMove(event: MouseEvent): void {
    if (!this.isResizing) return;
    const deltaX = event.clientX - this.startX;
    const newWidth = this.startWidth + deltaX;
    this.menuWidth = Math.max(200, Math.min(850, newWidth));
  }

  @HostListener('document:mouseup')
  stopResize(): void {
    this.isResizing = false;
  }

  onNodeSelected(node: FlatTreeNode, structureId: number) {
    this.selectedNode.set(node);
    this.router.navigate(['/structures', structureId, 'nodes', node.id]);
  }
}