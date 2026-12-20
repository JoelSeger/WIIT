import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NodeCreateForm } from './node-create-form';

describe('NodeCreateForm', () => {
  let component: NodeCreateForm;
  let fixture: ComponentFixture<NodeCreateForm>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NodeCreateForm],
    }).compileComponents();

    fixture = TestBed.createComponent(NodeCreateForm);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
