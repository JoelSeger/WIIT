import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NodeEditForm } from './node-edit-form';

describe('NodeEditForm', () => {
  let component: NodeEditForm;
  let fixture: ComponentFixture<NodeEditForm>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NodeEditForm],
    }).compileComponents();

    fixture = TestBed.createComponent(NodeEditForm);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
