import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Observable, Subscription, catchError, map, of, switchMap } from 'rxjs';
import { LoginService } from '../../core/services/login.service';
import { AllowedRelation, NodeRelation, NodeRelations } from '../../models/node-relation.model';
import { TreeNode } from '../../models/tree-node.model';

interface RelationGroup {
  key: string;
  label: string;
  relations: NodeRelation[];
  /** Satt när användaren får lägga till fler relationer i gruppen */
  allowed: AllowedRelation | null;
}

interface StructureOption {
  id: number;
  name: string;
}

interface NodeOption {
  id: number;
  label: string;
  typeName: string;
  depth: number;
}

/** Visar nodens relationer, t.ex. "Förvaras i", och låter admin lägga till och ta bort dem. */
@Component({
  selector: 'app-node-relations',
  imports: [RouterLink],
  templateUrl: './node-relations.html',
  styleUrl: './node-relations.scss',
})
export class NodeRelationsComponent {
  nodeId = input.required<number>();

  private http = inject(HttpClient);
  private destroyRef = inject(DestroyRef);
  private loginService = inject(LoginService);

  isAdmin = this.loginService.isAdmin;

  private data = signal<NodeRelations | null>(null);
  errorMessage = signal<string | null>(null);
  isSaving = signal(false);
  confirmRemoveId = signal<number | null>(null);

  // Väljaren för en ny relation
  adding = signal<AllowedRelation | null>(null);
  structures = signal<StructureOption[]>([]);
  selectedStructureId = signal<number | null>(null);
  filterText = signal('');
  isLoadingOptions = signal(false);
  private nodeOptions = signal<NodeOption[]>([]);
  private optionsRequest?: Subscription;

  groups = computed<RelationGroup[]>(() => {
    const data = this.data();
    if (!data) return [];

    const groups = new Map<string, RelationGroup>();
    const groupFor = (key: string, label: string): RelationGroup => {
      let group = groups.get(key);
      if (!group) {
        group = { key, label: this.capitalize(label), relations: [], allowed: null };
        groups.set(key, group);
      }
      return group;
    };

    // Tillåtna relationer visas även när de är tomma, så att det går att lägga till den första
    if (this.isAdmin()) {
      for (const a of data.allowed) groupFor(`out:${a.relationType}`, a.name).allowed ??= a;
    }
    for (const r of data.outgoing) groupFor(`out:${r.relationType}`, r.label).relations.push(r);
    for (const r of data.incoming) groupFor(`in:${r.relationType}`, r.label).relations.push(r);
    return [...groups.values()];
  });

  filteredOptions = computed<NodeOption[]>(() => {
    const text = this.filterText().trim().toLowerCase();
    if (!text) return this.nodeOptions();
    return this.nodeOptions().filter((o) => o.label.toLowerCase().includes(text));
  });

  private linkedNodeIds = computed(() => {
    const type = this.adding()?.relationType;
    const linked = (this.data()?.outgoing ?? []).filter((r) => r.relationType === type);
    return new Set(linked.map((r) => r.node.id));
  });

  constructor() {
    // Hämtas om när noden byts och när någon loggar in eller ut (admin ser även opublicerade)
    const source = computed(() => ({ nodeId: this.nodeId(), isAdmin: this.isAdmin() }));
    toObservable(source).pipe(
      switchMap(({ nodeId }) => {
        this.data.set(null);
        this.errorMessage.set(null);
        this.confirmRemoveId.set(null);
        this.closePicker();
        return this.fetchRelations(nodeId);
      }),
      takeUntilDestroyed(),
    ).subscribe((data) => this.data.set(data));
  }

  nodeLabel(node: { referenceCode: string | null; title: string }): string {
    return node.referenceCode ? `${node.referenceCode} - ${node.title}` : node.title;
  }

  isLinked(option: NodeOption): boolean {
    return this.linkedNodeIds().has(option.id);
  }

  openPicker(allowed: AllowedRelation): void {
    this.closePicker();
    this.errorMessage.set(null);
    this.confirmRemoveId.set(null);
    this.adding.set(allowed);
    this.isLoadingOptions.set(true);

    this.optionsRequest = this.http
      .get<{ data: StructureOption[] }>('/api/structures/summaries', { params: { type: allowed.toStructureType } })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.structures.set(res.data ?? []);
          this.isLoadingOptions.set(false);
          if (this.structures().length === 1) this.selectStructure(this.structures()[0].id);
        },
        error: () => this.failLoadingOptions(),
      });
  }

  selectStructure(id: number | null): void {
    this.optionsRequest?.unsubscribe();
    this.selectedStructureId.set(id);
    this.nodeOptions.set([]);
    this.filterText.set('');
    this.isLoadingOptions.set(id !== null);
    if (id === null) return;

    this.optionsRequest = this.http
      .get<TreeNode[]>(`/api/tree/structures/${id}`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (tree) => {
          this.nodeOptions.set(this.flatten(tree));
          this.isLoadingOptions.set(false);
        },
        error: () => this.failLoadingOptions(),
      });
  }

  closePicker(): void {
    this.optionsRequest?.unsubscribe();
    this.adding.set(null);
    this.structures.set([]);
    this.selectedStructureId.set(null);
    this.nodeOptions.set([]);
    this.filterText.set('');
    this.isLoadingOptions.set(false);
  }

  add(option: NodeOption): void {
    const allowed = this.adding();
    if (!allowed) return;
    this.save(
      this.http.post(`/api/nodes/${this.nodeId()}/relations`, {
        relationTypeCode: allowed.relationType,
        toNodeId: option.id,
      }),
      'Kunde inte lägga till kopplingen.',
    );
  }

  remove(relation: NodeRelation): void {
    this.save(
      this.http.delete(`/api/nodes/${this.nodeId()}/relations/${relation.relationId}`),
      'Kunde inte ta bort kopplingen.',
    );
  }

  /** Sparar och hämtar sedan listan på nytt. Svaret ignoreras om användaren hunnit byta nod. */
  private save(request: Observable<unknown>, failure: string): void {
    if (this.isSaving()) return;
    const nodeId = this.nodeId();
    this.isSaving.set(true);
    this.errorMessage.set(null);

    request.pipe(
      switchMap(() => this.fetchRelations(nodeId)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: (data) => {
        this.isSaving.set(false);
        if (this.nodeId() !== nodeId) return;
        if (data) this.data.set(data);
        this.confirmRemoveId.set(null);
        this.closePicker();
      },
      error: () => {
        this.isSaving.set(false);
        if (this.nodeId() === nodeId) this.errorMessage.set(failure);
      },
    });
  }

  private fetchRelations(nodeId: number): Observable<NodeRelations | null> {
    return this.http.get<{ data: NodeRelations }>(`/api/nodes/${nodeId}/relations`).pipe(
      map((res) => res.data),
      catchError(() => {
        if (this.nodeId() === nodeId) this.errorMessage.set('Kunde inte hämta kopplingar.');
        return of(null);
      }),
    );
  }

  private failLoadingOptions(): void {
    this.isLoadingOptions.set(false);
    this.errorMessage.set('Kunde inte hämta listan att välja från.');
  }

  private flatten(nodes: TreeNode[], depth = 0): NodeOption[] {
    return nodes.flatMap((n) => [
      { id: n.id, label: this.nodeLabel(n), typeName: n.nodeType.name, depth },
      ...this.flatten(n.children ?? [], depth + 1),
    ]);
  }

  private capitalize(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
}
