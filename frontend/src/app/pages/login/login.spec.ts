import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LoginComponent } from './login';

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      /* The page needs a router and a http client. This http client sends nothing for real. */
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should show email and password fields', () => {
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('#email')).toBeTruthy();
    expect(element.querySelector('#password')).toBeTruthy();
  });

  it('should disable login when the form is empty', () => {
    const element: HTMLElement = fixture.nativeElement;
    const button = element.querySelector(
      'button[type="submit"]' 
    ) as HTMLButtonElement;

    expect(button.disabled).toBeTruthy();
  });

  /* The backend answers that the login is wrong, and the page gets an error message. */
  it('should set an error message when the login fails', () => {
    component.email = 'anna@mau.se';
    component.password = 'fel';
    component.onSubmit();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/auth/dev-login').flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(component.loginError).toBe('Felaktig e-postadress eller lösenord.');
  });
});