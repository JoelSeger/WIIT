import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LoginService } from '../../core/services/login.service';

@Component({
  imports: [RouterLink],
  selector: 'app-settings',
  styleUrl: './settings.scss',
  templateUrl: './settings.html',
})
export class Settings {
  private authService = inject(LoginService);
  isAdmin = this.authService.isAdmin;
}
