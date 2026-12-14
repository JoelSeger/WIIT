import { Component, inject, signal, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { LoginService } from './core/services/login.service';

@Component({
  imports: [RouterOutlet],
  standalone: true,
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})

export class App implements OnInit{
  private loginService = inject(LoginService);

  protected readonly title = signal('WIIT');

  ngOnInit() {
    this.loginService.checkSession();
  }
}