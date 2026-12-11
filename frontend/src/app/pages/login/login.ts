import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { LoginService } from '../../core/services/login.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule],
  styleUrl: './login.scss',
  templateUrl: './login.html',
})

export class LoginComponent {
  loginService = inject(LoginService);
  router = inject(Router);

  email = '';
  password = '';

  isSubmitting = false;
  loginError = '';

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