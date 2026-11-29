import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TreeNode } from '../../models/tree-node.model';

@Component({
  standalone: true,
  imports: [CommonModule],
  selector: 'app-detail-view',
  styleUrl: './detail-view.scss',
  templateUrl: './detail-view.html',
})

export class DetailViewComponent implements OnChanges {
  @Input() node: TreeNode | null = null;

  activeTab: 'allmant' | 'detaljer' = 'allmant';

  ngOnChanges(changes: SimpleChanges) {
    if (changes['node']) {
      this.activeTab = 'allmant';
    }
  }

  selectTab(tab: 'allmant' | 'detaljer') {
    this.activeTab = tab;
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

  getValueText(val: any): string {
    if (val.valueText) return val.valueText;
    if (val.valueBoolean !== null) return val.valueBoolean ? 'Ja' : 'Nej';
    if (val.valueDate) return val.valueDate.slice(0, 10);
    if (val.valueNumber !== null) return String(val.valueNumber);
    return ''; 
  }
}