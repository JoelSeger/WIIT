import { Component, Input, OnInit, Output, EventEmitter, inject, signal, DestroyRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NodeForm } from '../node-edit-form/node-edit-form';

export interface AllowedNodeType {
  code: string;
  name: string;
  description?: string | null;
}

@Component({
  selector: 'app-node-create-form',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './node-create-form.html',
  styleUrl: './node-create-form.scss',
})
export class NodeCreateForm implements OnInit {
  @Input() structureId!: number;
  @Input() parentId!: number;

  @Output() cancel = new EventEmitter<void>();
  @Output() created = new EventEmitter<number>();

  private http = inject(HttpClient);
  private destroyRef = inject(DestroyRef);

  allowedTypes = signal<AllowedNodeType[]>([]);
  selectedTypeCode = signal<string | null>(null);
  formData = signal<NodeForm | null>(null);

  isLoading = signal(true);
  isLoadingForm = signal(false);
  isSaving = signal(false);
  errorMessage = signal<string | null>(null);

  title = '';
  referenceCode = '';
  previousReferenceCode = '';
  description = '';
  validFrom = '';
  validTo = '';

  ngOnInit(): void {
    this.http.get<{ success: boolean; data: AllowedNodeType[] }>(
      `/api/nodes/allowed-types?structureId=${this.structureId}&parentId=${this.parentId}`
    ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        const types = res.data ?? [];
        this.allowedTypes.set(types);
        if (types.length === 0) {
          this.errorMessage.set('Inga nodtyper kan skapas under den här noden.');
        } else if (types.length === 1) {
          this.selectType(types[0].code);
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.errorMessage.set('Kunde inte hämta tillåtna nodtyper.');
        this.isLoading.set(false);
      },
    });
  }

  selectType(code: string): void {
    this.selectedTypeCode.set(code);
    this.errorMessage.set(null);
    this.formData.set(null);
    this.isLoadingForm.set(true);

    this.http.get<{ success: boolean; data: NodeForm }>(
      `/api/nodes/new-form?structureId=${this.structureId}&nodeTypeCode=${encodeURIComponent(code)}`
    ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        const data = res.data;
        this.normalize(data);
        this.formData.set(data);
        this.isLoadingForm.set(false);
      },
      error: () => {
        this.isLoadingForm.set(false);
        this.errorMessage.set('Kunde inte hämta formulär för vald typ.');
      },
    });
  }

  private normalize(data: NodeForm): void {
    for (const tab of data.tabs ?? []) {
      if (tab.kind !== 'fields') continue;
      for (const f of tab.fields ?? []) {
        if (!f.values || f.values.length === 0) f.values = [{ rowIndex: 0, value: null }];
      }
    }
  }

  onSave(): void {
    if (!this.selectedTypeCode()) {
      this.errorMessage.set('Välj en nodtyp.');
      return;
    }
    if (!this.title.trim()) {
      this.errorMessage.set('Titel får inte vara tom.');
      return;
    }

    const data = this.formData();
    const properties = (data?.tabs ?? [])
      .filter((t) => t.kind === 'fields')
      .flatMap((t) => t.fields ?? [])
      .flatMap((f) =>
        f.values.map((v) => ({
          key: f.key,
          value: v.value,
          rowIndex: v.rowIndex ?? 0,
          isOwn: v.isOwn ?? null,
          publishedText: v.publishedText ?? null,
        }))
      );

    const payload = {
      structureId: this.structureId,
      parentId: this.parentId,
      nodeTypeCode: this.selectedTypeCode(),
      referenceCode: this.referenceCode || null,
      previousReferenceCode: this.previousReferenceCode || null,
      title: this.title.trim(),
      sortOrder: 0,
      description: this.description || null,
      validFrom: this.validFrom || null,
      validTo: this.validTo || null,
      properties,
    };

    this.isSaving.set(true);
    this.errorMessage.set(null);

    this.http.post<{ success: boolean; data: { id: number } }>('/api/nodes', payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.isSaving.set(false);
          this.created.emit(res.data.id);
        },
        error: (err) => {
          this.isSaving.set(false);
          if (err.status === 409) {
            this.errorMessage.set(err.error?.error || 'Referenskoden finns redan under denna förälder.');
          } else if (err.status === 400) {
            this.errorMessage.set(err.error?.error || 'Ogiltiga värden eller otillåten nodtyp.');
          } else if (err.status === 403) {
            this.errorMessage.set('Du saknar behörighet att skapa noder.');
          } else {
            this.errorMessage.set(err.error?.error || 'Kunde inte skapa noden.');
          }
        },
      });
  }
}