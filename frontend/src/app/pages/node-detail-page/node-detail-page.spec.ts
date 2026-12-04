import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NodeDetailPage } from './node-detail-page';

describe('NodeDetailPage', () => {
  let component: NodeDetailPage;
  let fixture: ComponentFixture<NodeDetailPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NodeDetailPage],
    }).compileComponents();

    fixture = TestBed.createComponent(NodeDetailPage);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
