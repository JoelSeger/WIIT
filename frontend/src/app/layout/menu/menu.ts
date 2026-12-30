import { Component, HostListener, ElementRef, ViewChild, inject, signal, OnInit } from '@angular/core';
import { RouterLink, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TreeView, FlatTreeNode } from '../tree-view/tree-view';
import { CreateArchiveCreator } from '../../pages/create-archive-creator/create-archive-creator';

export interface StructureSummary {
  id: number;
  code: string;
  name: string;
  structureType: 'klassificering' | 'arkivforteckning' | 'forvaring';
  isPublished: boolean | number;
  version: string | null;
}

// Summary data for archive creators displayed in the menu
export interface ArchiveCreatorSummary {
  id: number;
  name: string;
  parentId: number | null;
  creatorType: string;
  startYear: number | null;
  endYear: number | null;
  isPublished: boolean;
}

// Structure information linked to an archive creator
export interface ArchiveCreatorStructure {
  id: number;
  name: string;
  version: string | null;
  structureType: string;
}

// Tabs returned by the archive creator details API
export interface ArchiveCreatorTab {
  tabKey: string;
  label: string;
  kind: string;
  structures?: ArchiveCreatorStructure[];
}

// Expected response when fetching archive creator details
export interface ArchiveCreatorDetailsResponse {
  success: boolean;
  data: {
    id: number;
    tabs: ArchiveCreatorTab[];
  };
}



@Component({
  imports: [RouterLink, TreeView, CreateArchiveCreator],
  selector: 'app-menu',
  styleUrl: './menu.scss',
  templateUrl: './menu.html',
})
export class Menu implements OnInit {
  // Controls the visibility of the create archive creator modal
  showCreateArchiveCreator = false;

openCreateArchiveCreator(): void {
  this.showCreateArchiveCreator = true;
}

closeCreateArchiveCreator(): void {
  this.showCreateArchiveCreator = false;
}

  @ViewChild('menuContainer') menuContainer!: ElementRef<HTMLElement>;
  private http = inject(HttpClient);
  private router = inject(Router);

  isOpen = false;
  menuWidth = 350;
  private isResizing = false;
  private startX = 0;
  private startWidth = 0;

  structures = signal<StructureSummary[]>([]);
  archiveCreators = signal<ArchiveCreatorSummary[]>([]);
  expandedArchiveCreators = signal<Set<number>>(new Set());
  expandedCreatorStructures = signal<Set<number>>(new Set());
  archiveCreatorStructures = signal<Record<number, ArchiveCreatorStructure[]>>({});
  expandedStructures = signal<Set<number>>(new Set());
  selectedNode = signal<FlatTreeNode | null>(null);
  isLoadingStructures = signal<boolean>(true);
  structureError = signal<boolean>(false);

  ngOnInit() {
    // Fetch archive creators and update the menu
    this.loadArchiveCreators();
    this.http.get<{ success: boolean; data: StructureSummary[] }>('/api/structures/summaries').subscribe({
      next: (res) => {
        const published = res.data ?? [];
        // Struktur först, sedan Förvaring
        const sorted = [...published].sort((a, b) => {
          const order: Record<string, number> = { klassificering: 1, forvaring: 2, arkivforteckning: 3 };
          return (order[a.structureType] ?? 99) - (order[b.structureType] ?? 99);
        });

        this.structures.set(sorted);

        this.expandedStructures.set(new Set(sorted.map((s) => s.id)));
        this.expandedStructures.set(new Set());

        this.isLoadingStructures.set(false);
      },
      error: (err) => {
        console.error('Fel vid hämtning av strukturer:', err);
        this.structureError.set(true);
        this.isLoadingStructures.set(false);
      },
    });
  }


loadArchiveCreators(): void {
  this.http.get<{
    success: boolean;
    data: ArchiveCreatorSummary[];
  }>('/api/archive-creators/list').subscribe({
    next: (response) => {
      if (response.success) {
        this.archiveCreators.set(response.data);
      }
    },
    error: (error) => {
      console.error('Kunde inte hämta arkivbildare:', error);
    }
  });
}

// Expand or collapse an archive creator and load its structures
toggleArchiveCreator(id: number, event: Event): void {
  event.stopPropagation();

  const expanded = new Set(this.expandedArchiveCreators());

  if (expanded.has(id)) {
    expanded.delete(id);
    this.expandedArchiveCreators.set(expanded);
    return;
  }

  expanded.add(id);
  this.expandedArchiveCreators.set(expanded);

  // Fetch structures only if they have not already been loaded.
  if (Object.prototype.hasOwnProperty.call(this.archiveCreatorStructures(), id)) {
    return;
  }

  this.http.get<ArchiveCreatorDetailsResponse>(
    `/api/archive-creators/${id}/form`
  ).subscribe({
    next: (response) => {
      if (response.success) {
        const tab = response.data.tabs.find(
          (tab) => tab.kind === 'structures'
        );

        this.archiveCreatorStructures.update((current) => ({
          ...current,
          [id]: tab?.structures ?? []
        }));
      }
    },
    error: (error) => {
      console.error('Kunde inte hämta arkivbildarens strukturer:', error);
    }
  });
}

// Expand or collapse a structure linked to an archive creator
toggleCreatorStructure(id: number, event: Event): void {
  event.stopPropagation();

  const expanded = new Set(this.expandedCreatorStructures());

  if (expanded.has(id)) {
    expanded.delete(id);
  } else {
    expanded.add(id);
  }

  this.expandedCreatorStructures.set(expanded);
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

    this.router.navigate(['/structures', structureId, 'nodes', node.id])
  }
}
