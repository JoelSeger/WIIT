import { Component, Input, OnInit, Output, EventEmitter, inject, signal, DestroyRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

export interface FormValue {
  rowIndex: number;
  value: any;
  isOwn?: boolean | null;
  publishedText?: string | null;
}

export interface FormField {
  key: string;
  label: string;
  dataType: string;
  isRepeatable?: boolean;
  hasOwnPublished?: boolean;
  options?: string[];
  values: FormValue[];
}

export interface FormTab {
  tabKey: string;
  label: string;
  kind: 'fields' | 'activities' | 'children' | string;
  fields?: FormField[];
}

export interface NodeForm {
  nodeId: number;
  nodeTypeCode: string;
  node: {
    title: string;
    referenceCode: string | null;
    validFrom: string | null;
    validTo: string | null;
    description: string | null;
    isPublished?: boolean;
    rowVersion: any;
  };
  tabs: FormTab[];
}

@Component({
  selector: 'app-node-edit-form',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './node-edit-form.html',
  styleUrl: './node-edit-form.scss',
})
export class NodeEditForm implements OnInit {
  @Input() nodeId!: number;
  @Output() cancel = new EventEmitter<void>();
  @Output() saved = new EventEmitter<void>();

  private http = inject(HttpClient);
  private destroyRef = inject(DestroyRef);

  formData = signal<NodeForm | null>(null);
  isLoading = signal(true);
  isSaving = signal(false);
  errorMessage = signal<string | null>(null);

  ngOnInit(): void {
    this.http.get<{ success: boolean; data: NodeForm }>(`/api/nodes/${this.nodeId}/form`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          const data = res?.data ?? (res as unknown as NodeForm);
          this.normalize(data);
          this.formData.set(data);
          this.isLoading.set(false);
        },
        error: () => {
          this.errorMessage.set('Kunde inte hämta formuläret.');
          this.isLoading.set(false);
        },
      });
  }

  private normalize(data: NodeForm): void {
    if (!data?.node) return;

    for (const key of ['validFrom', 'validTo'] as const) {
      const v = data.node[key];
      if (v) data.node[key] = String(v).slice(0, 10);
    }

    for (const tab of data.tabs ?? []) {
      if (tab.kind !== 'fields') continue;
      for (const f of tab.fields ?? []) {
        if (!f.values || f.values.length === 0) {
          f.values = [{ rowIndex: 0, value: null }];
        }
      }
    }
  }

  private rowVersionPayload(): string | null {
    const rv = this.formData()?.node.rowVersion;
    if (!rv) return null;
    if (typeof rv === 'string') return rv;
    if (rv.type === 'Buffer' && Array.isArray(rv.data)) {
      return btoa(String.fromCharCode(...rv.data));
    }
    return null;
  }

  onSave(): void {
    const data = this.formData();
    if (!data) return;

    if (!data.node.title || data.node.title.trim() === '') {
      this.errorMessage.set('Titeln får inte vara tom.');
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);

    const payload = {
      title: data.node.title.trim(),
      referenceCode: data.node.referenceCode,
      validFrom: data.node.validFrom || null,
      validTo: data.node.validTo || null,
      description: data.node.description,
      properties: (data.tabs ?? [])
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
        ),
      rowVersion: this.rowVersionPayload(),
    };

    this.http.patch(`/api/nodes/${this.nodeId}`, payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isSaving.set(false);
          this.saved.emit();
        },
        error: (err) => {
          this.isSaving.set(false);
          if (err.status === 409) {
            this.errorMessage.set('Noden har redan blivit uppdaterad. Ladda om sidan och försök igen.');
          } else if (err.status === 400) {
            this.errorMessage.set(err.error?.error || 'Ogiltiga värden i formuläret.');
          } else {
            this.errorMessage.set(err.error?.error || 'Kunde inte spara ändringarna.');
          }
        },
      });
  }
}