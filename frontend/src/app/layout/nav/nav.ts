import { Component, inject, output, HostListener, ElementRef, DestroyRef, ChangeDetectorRef, OnInit } from '@angular/core';
import { RouterLink, Router } from '@angular/router';
import { LoginService } from '../../core/services/login.service';
import { SearchService } from '../../services/search.service';
import { SearchResult } from '../../models/search';
import { Subject, debounceTime, distinctUntilChanged, switchMap, of, catchError } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LayoutService } from '../../services/layout.service';

@Component({
  imports: [RouterLink],
  standalone: true,
  selector: 'app-nav',
  styleUrl: './nav.scss',
  templateUrl: './nav.html',
})
export class Nav implements OnInit {

  loginService = inject(LoginService);
  layoutService = inject(LayoutService);  
  
  constructor(private elementRef: ElementRef) {}
  
  menuIconUrl: string = '/menu.png';
  addIconUrl: string = '/add.png';
  homeIconUrl: string = '/home.png';
  downloadIconUrl: string = '/download.png';
  logoutIconUrl: string = '/logout.png';
  loginIconUrl: string = '/login.png';

  menuClicked = output<void>();
  openMenu(): void {
    this.menuClicked.emit();
  }

  addItem(): void {
    console.log('Add button clicked');
  }

  goHome(): void {
    console.log('Home button clicked');
  }

  download(): void {
    console.log('Download button clicked');
  }

  logout(): void {
    console.log('Logout button clicked');
  }

  searchText = '';
  searchSuggestions: SearchResult[] = [];
  searchCompleted: boolean = false;

  private searchSubject = new Subject<string>();
  private searchService = inject(SearchService);
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);

  ngOnInit(): void {
    // Handles search requests with debounce
    this.searchSubject.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(query => {
        if (query.length < 3) {
          return of(null);
        }

        return this.searchService.search(query, 10).pipe(
          catchError(error => {
            console.error('Search failed:', error);
            return of(null);
          })
        );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(response => {
      this.searchSuggestions = response?.results ?? [];
      this.searchCompleted = response !== null;
      this.cdr.detectChanges();
    });
  }

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchText = input.value;

    this.searchCompleted = false;

    if (this.searchText.trim().length < 3) {
      this.searchSuggestions = [];
    }
    this.searchSubject.next(this.searchText.trim());
  }

  onSearchEnter(): void {
    const query = this.searchText.trim();
    if (query.length >= 3) {
      this.searchSuggestions = [];
      this.searchCompleted = false;
      this.searchText = '';
      this.searchSubject.next('');

      this.router.navigate(['/search'], {
        queryParams: { q: query, page: 1 }
      });
    }
  }
  
  // Navigates to the selected node from the navigation search
  selectSuggestion(result: SearchResult): void {
    this.searchSuggestions = [];
    this.searchCompleted = false;
    this.searchText = '';
    this.searchSubject.next('');

    this.router.navigate([
    '/structures',
    result.structureId,
    'nodes',
    result.nodeId
  ]);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const searchElement = this.elementRef.nativeElement.querySelector('.nav-search');

    if (searchElement && !searchElement.contains(event.target as Node)) {
      this.searchSuggestions = [];
    }
  }
}