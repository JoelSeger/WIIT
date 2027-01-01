import { Component, Input, OnChanges, SimpleChanges, Output, EventEmitter, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TreeNode, NodeValue } from '../../models/tree-node.model';
import { NodeRelationsComponent } from '../../components/node-relations/node-relations';
import { LoginService } from '../../core/services/login.service';
import { Location } from '@angular/common';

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

  @Output() editRequested = new EventEmitter<number>();
  @Output() addChildRequested = new EventEmitter<number>();
  @Output() publishRequested = new EventEmitter<TreeNode>();
  @Output() deleteRequested = new EventEmitter<number>(); 

  private loginService = inject(LoginService)
  private location = inject(Location);

  activeTab: 'allmant' | 'detaljer' = 'allmant';

  isAdmin(): boolean {
    const user = this.loginService.currentUser();
    return !!user && (user.roles.includes('admin') || user.roles.includes('editor'));
  }

  goBack(): void {
    this.location.back();
  }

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

  getValueText(val: NodeValue): string {
    if (val.valueText) return val.valueText;
    if (val.valueBoolean !== null) return val.valueBoolean ? 'Ja' : 'Nej';
    if (val.valueDate) return val.valueDate.slice(0, 10);
    if (val.valueNumber !== null) return String(val.valueNumber);
    return ''; 
  }
}