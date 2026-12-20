import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { LoginService } from '../../core/services/login.service';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, RouterLink],
  styleUrl: './login.scss',
  templateUrl: './login.html',
})

export class LoginComponent {
  loginService = inject(LoginService);
  router = inject(Router);
  private route = inject(ActivatedRoute);

  email = '';
  password = '';

  isSubmitting = false;
  loginError = '';

  // The backend sends the user back here with ?login=... when the MAU login did not work
  private readonly ssoErrors: Record<string, string> = {
    failed: 'Inloggningen misslyckades. Försök igen.',
    inactive: 'Ditt konto är avstängt i WIIT. Kontakta en administratör.',
  };

  constructor() {
    const status = this.route.snapshot.queryParamMap.get('login');
    if (status) this.loginError = this.ssoErrors[status] ?? this.ssoErrors['failed'];
  }

  loginWithMau(): void {
    this.isSubmitting = true;
    this.loginService.ssoLogin();
  }

  onSubmit(): void {
    if (!this.email || !this.password) return;

      this.isSubmitting = true;
      this.loginError = '';

      this.loginService.login(this.email, this.password).subscribe({
        next: () => {
          this.isSubmitting = false;
          this.router.navigate(['/']);
        },
        error: (err) => {
          this.isSubmitting = false;
          this.loginError = err.error?.error || 'Felaktig e-postadress eller lösenord.';
        }
      });
  }
}
