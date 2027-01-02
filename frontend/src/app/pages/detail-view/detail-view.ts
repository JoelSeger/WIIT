import { Component, Input, OnChanges, SimpleChanges, Output, EventEmitter, inject, signal, computed } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TreeNode, NodeValue } from '../../models/tree-node.model';
import { NodeRelationsComponent } from '../../components/node-relations/node-relations';
import { LoginService } from '../../core/services/login.service';
import { FormTab } from '../node-edit-form/node-edit-form';

interface VisibleTab {
  tabKey: string;
  label: string;
  sortOrder: number;
  kind: 'fields' | 'children' | 'activities' | string;
  fields?: any[];
}

@Component({
  standalone: true,
  imports: [CommonModule, RouterLink, NodeRelationsComponent],
  selector: 'app-detail-view',
  styleUrl: './detail-view.scss',
  templateUrl: './detail-view.html',
})

export class DetailViewComponent implements OnChanges {
  @Input() node: TreeNode | null = null;
  @Input() ancestors: TreeNode[] = [];

  private _tabs: FormTab[] = [];

  @Input()
  set tabs(value: FormTab[]) {
    this._tabs = value ?? [];
  }
  get tabs(): FormTab[] {
    return this._tabs;
  }

  @Output() editRequested = new EventEmitter<number>();
  @Output() addChildRequested = new EventEmitter<number>();
  @Output() publishRequested = new EventEmitter<TreeNode>();
  @Output() deleteRequested = new EventEmitter<number>(); 

  private loginService = inject(LoginService)
  private location = inject(Location);

  activeTabKey = signal<string | null>(null);

  isLoggedIn(): boolean {
    return !!this.loginService.currentUser();
  }

  isAdmin(): boolean {
    const user = this.loginService.currentUser();
    return !!user && (user.roles.includes('admin') || user.roles.includes('editor'));
  }

  visibleTabs = computed<VisibleTab[]>(() => {
    // 1. Flikar från node.values (fälten har tabKey/tabLabel/tabSortOrder från backend)
    const values = this.node?.values ?? [];
    const byTab = new Map<string, { label: string; sortOrder: number; fields: any[] }>();

    for (const v of values as any[]) {
      const def = v.definition ?? {};
      const tabKey = def.tabKey ?? 'allmant';
      const label = def.tabLabel ?? (tabKey === 'allmant' ? 'Allmänt' : tabKey);
      const sortOrder = def.tabSortOrder ?? 0;

      const entry = byTab.get(tabKey) ?? { label, sortOrder, fields: [] as any[] };
      entry.label = label;
      entry.sortOrder = Math.min(entry.sortOrder, sortOrder);
      entry.fields.push({
        key: def.key ?? '',
        label: def.label ?? '',
        dataType: def.dataType ?? 'text',
        values: [{ rowIndex: v.valueOrder ?? 0, value: this.getValueText(v) }],
      });
      byTab.set(tabKey, entry);
    }

    const tabs: VisibleTab[] = [...byTab.entries()]
      .sort((a, b) => a[1].sortOrder - b[1].sortOrder)
      .map(([tabKey, entry]) => ({
        tabKey,
        label: entry.label,
        sortOrder: entry.sortOrder,
        kind: 'fields',
        fields: entry.fields,
      }));

    // Allmänt ska alltid finnas, läggs först om den saknas
    if (!tabs.some(t => t.tabKey === 'allmant')) {
      tabs.unshift({ tabKey: 'allmant', label: 'Allmänt', sortOrder: -1, kind: 'fields', fields: [] });
    }

    // 2. Extra flikar utan fält: children (från node.children) och activities (bara inloggad)
    const hasChildrenTab = tabs.some(t => t.kind === 'children');
    if (!hasChildrenTab && this.node?.children && this.node.children.length > 0) {
      tabs.push({ tabKey: 'children', label: 'Handlingstyper', sortOrder: 999, kind: 'children' });
    }

    if (this.isLoggedIn()) {
      const hasActivitiesTab = tabs.some(t => t.kind === 'activities');
      if (!hasActivitiesTab && this._tabs?.some((t: any) => t.kind === 'activities')) {
        const act = (this._tabs as any[]).find(t => t.kind === 'activities');
        tabs.push({ tabKey: act.tabKey, label: act.label, sortOrder: 999, kind: 'activities' });
      }
    }

    return tabs;
  });

  ngOnChanges(changes: SimpleChanges) {
    if (changes['node'] || changes['tabs']) {
      const list = this.visibleTabs();
      if (list.length > 0) {
        this.activeTabKey.set(list[0].tabKey);
      } else {
      this.activeTabKey.set(null);
      }
    }
  }

  selectTab(key: string) {
    this.activeTabKey.set(key);
  }

  goBack(): void {
    this.location.back();
  }

  getValidityText(): string {
    if (!this.node) return '';
    const from = this.node.validFrom ? this.node.validFrom.slice(0, 10) : null;
    const to = this.node.validTo ? this.node.validTo.slice(0, 10) : null;

    if (from && to) return `${from} - ${to}`;
    if (from) return `från ${from}`;
    if (to) return `till ${to}`;
    return 'Saknas';
  }

  getValueText(val: NodeValue): string {
    if (val.valueText) return val.valueText;
    if (val.valueBoolean !== null) return val.valueBoolean ? 'Ja' : 'Nej';
    if (val.valueDate) return val.valueDate.slice(0, 10);
    if (val.valueNumber !== null) return String(val.valueNumber);
    return ''; 
  }

  getFieldValue(field: any): string {
    if (!field?.values || field.values.length === 0) return '-';
    const parts = field.values
      .map((v: any) => {
        if (v.value === null || v.value === undefined || v.value === '') return '';
        if (typeof v.value === 'boolean') return v.value ? 'Ja' : 'Nej';
        return String(v.value);
      })
      .filter((s: string) => s !== '');
    return parts.length ? parts.join(', ') : '-';
  }
}