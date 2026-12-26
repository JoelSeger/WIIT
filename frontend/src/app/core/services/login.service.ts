import { Injectable, inject, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { Router } from '@angular/router';
import { TreeRefreshService } from './tree-refresh.service';

export interface UserProfile {
  id: number;
  username: string;
  displayName: string;
  email: string;
  roles: string[];
}

@Injectable({ providedIn: 'root' })
export class LoginService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private apiUrl = '/api/auth';
  private treeRefresh = inject(TreeRefreshService);

  currentUser = signal<UserProfile | null>(null);
  isLoggedIn = computed(() => this.currentUser() !== null);

  // Checks if user is already logged in.
  checkSession(): void {
    this.http.get<{ success: boolean, data: UserProfile | null }>(`${this.apiUrl}/me`).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.currentUser.set(res.data);
        } else {
          this.currentUser.set(null);
        }
      },
      error: () => {
        this.currentUser.set(null);
      }
    });
  }
  // Real login with an MAU account. The browser leaves the app: backend, then Microsoft, then back to /.
  ssoLogin(): void {
    window.location.href = `${this.apiUrl}/login`;
  }

  // Dev-login for testing purposes before SSO is implemented.
  login(email: string, password: string): Observable<any> {
    // Email som username, password är valfritt för dev-login
    const payload = {
      username: email.split('@')[0],
      groups: ['MAU-Arkivfunktionen']
    };

    return this.http.post<{ success: boolean, data: UserProfile }>(`${this.apiUrl}/dev-login`, payload).pipe(
      tap((res) => {
        if (res.success && res.data) {
          this.currentUser.set(res.data);
          this.treeRefresh.refresh();
        }
      })
    );
  }

  logout(): Observable<any> {
    return this.http.post<{ success: boolean }>(`${this.apiUrl}/logout`, {}).pipe(
      tap((res) => {
          this.currentUser.set(null);
        })
    );
  }

  logoutAndRedirect(): void {
    this.logout().subscribe({
      next: () => {
        this.treeRefresh.refresh();
        this.router.navigate(['/']);
      },
      error: () => {
        this.treeRefresh.refresh();
        this.router.navigate(['/']);
      }
    });
  }

  isAdmin = computed(() => {
    const roles = this.currentUser()?.roles ?? [];
    return roles.includes('admin') || roles.includes('editor');
  });
}
