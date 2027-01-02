import { Component, inject, signal, OnInit, DestroyRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { take } from 'rxjs';

export interface PropertyTab { 
  key: string;
  label: string;
  kind: string;
  sortOrder: number;
  isActive: boolean | number | null;
}

type TabOwner = { kind: 'node_type'; nodeTypeId: number }
                | { kind: 'structure_type'; structureType: string }
                | { kind: 'archive_creator' };

@Component({
  selector: 'app-admin-tabs',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-tabs.html',
  styleUrl: './admin-tabs.scss',
})
export class AdminTabs implements OnInit {
  private http = inject(HttpClient);
  private destroyRef = inject(DestroyRef);

  // Hårdkodade nodtyper (fallback)
  nodeTypes = signal<{ id: number; name: string }[]>([
    { id: 2002, name: 'Verksamhetsområde' },
    { id: 2003, name: 'Processgrupp' },
    { id: 2004, name: 'Process' },
    { id: 2005, name: 'Handlingsslag' },
    { id: 2006, name: 'Handlingstyp' },
    { id: 2007, name: 'Strukturenhet' },
    { id: 2008, name: 'Verksamhetssystem' },
    { id: 2009, name: 'Svit' },
    { id: 2010, name: 'Arkivbox' },
    { id: 2011, name: 'Arkivpaket' },
  ]);
  selectedNodeTypeId = signal<number | null>(null);

  tabs = signal<PropertyTab[]>([]);
  allTabs = signal<PropertyTab[]>([]);
  isLoading = signal(false);
  errorMessage = signal<string | null>(null);
  successMessage = signal<string | null>(null);

  newLabel = '';
  renameKey: string | null = null;
  renameLabel = '';
  attachKey = '';

  ngOnInit(): void {
    this.loadAllTabs();
    this.loadNodeTypes();
  }

  private owner(): TabOwner {
    return { kind: 'node_type', nodeTypeId: this.selectedNodeTypeId()!};
  }

  onNodeTypeChange(): void {
    this.loadOwnerTabs();
  }

  loadAllTabs(): void {
    this.http.get<{ success: boolean; data: PropertyTab[] }>('/api/tab/all')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => this.allTabs.set(res.data ?? []),
        error: (err) => console.error('Kunde inte hämta alla flikar:', err)
      });
  }

  loadOwnerTabs(): void {
    if (!this.selectedNodeTypeId()) return;
    this.isLoading.set(true);
    this.errorMessage.set(null);

    this.http.post<{ success: boolean; data: PropertyTab[] }>('/api/tab/owner', this.owner())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.tabs.set(res.data ?? []);
          this.isLoading.set(false);
        },
        error: (err) => {
          this.errorMessage.set(err.error?.error || 'Kunde inte hämta flikar.');
          this.isLoading.set(false);
        }
      });
  }

    loadNodeTypes(): void {
    this.http.get<{ success: boolean; data: { id: number; code: string; name: string; structureType: string }[] }>('/api/nodes/types')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          const types = (res.data ?? []).map(t => ({ id: t.id, name: t.name }));
          if (types.length > 0) {
            this.nodeTypes.set(types);
            this.selectedNodeTypeId.set(types[0].id);
            this.loadOwnerTabs();
          }
        },
        error: () => {
          // fallback, behåller hårdkodade listan om anropet misslyckas
          const first = this.nodeTypes()[0]?.id ?? null;
          if (first) {
            this.selectedNodeTypeId.set(first);
            this.loadOwnerTabs();
          }
        }
      });
  }

  createTab(): void {
    const label = this.newLabel.trim();
    if (!label) return;
    if (label.length > 30) {
      this.errorMessage.set('Namnet får vara högst 30 tecken.');
      return;
    }

    this.http.post<{ success: boolean; data: PropertyTab }>('/api/tab',
      {
        label,
        owner: this.owner(),
      }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          this.newLabel = '';
          this.successMessage.set('Fliken skapades.');
          this.loadOwnerTabs();
          this.loadAllTabs();
        },
        error: (err) => this.errorMessage.set(err.error?.error || 'Kunde inte skapa fliken.')
      });
  }

  startRename(tab: PropertyTab): void {
    this.renameKey = tab.key;
    this.renameLabel = tab.label;
  }

  cancelRename(): void {
    this.renameKey = null;
    this.renameLabel = '';
  }

  saveRename(): void {
    const key = this.renameKey;
    const label = this.renameLabel.trim();
    if (!key || !label) return;

    this.http.patch(`/api/tab/rename/${key}`, { key, label })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.renameKey = null;
          this.successMessage.set('Fliken bytte namn.');
          this.loadOwnerTabs();
          this.loadAllTabs();
        },
        error: (err) => this.errorMessage.set(err.error?.error || 'Kunde inte byta namn.')
      });
  }

  toggleActive(tab: PropertyTab): void {
    const isActive = !(tab.isActive === true || tab.isActive === 1);
    this.http.patch(`/api/tab/active/${tab.key}`, { key: tab.key, isActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.successMessage.set(isActive ? 'Fliken aktiverades.' : 'Fliken inaktiverades.');
          this.loadOwnerTabs();
          this.loadAllTabs();
        },
        error: (err) => this.errorMessage.set(err.error?.error || 'Kunde inte ändra status.')
      });
  }

  detach(tab: PropertyTab): void {
    this.http.delete('/api/tab/dettach', { body: { key: tab.key, owner: this.owner() } })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.successMessage.set('Fliken togs bort från nodtypen.');
          this.loadOwnerTabs();
        },
        error: (err) => this.errorMessage.set(err.error?.error || 'Kunde inte ta bort fliken.')
      });
  }

  attach(): void {
    const key = this.attachKey;
    if (!key) return;

    this.http.post('/api/tab/attach', { key, owner: this.owner() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.attachKey = '';
          this.successMessage.set('Fliken kopplades till nodtypen.');
          this.loadOwnerTabs();
        },
        error: (err) => this.errorMessage.set(err.error?.error || 'Kunde inte koppla till fliken.')
      });
  }
}