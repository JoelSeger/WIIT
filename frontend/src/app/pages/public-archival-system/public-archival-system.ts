import { Component, inject, DestroyRef, ChangeDetectorRef, OnInit, OnDestroy } from '@angular/core'; // <-- Lagt till OnInit, OnDestroy
import { SearchService } from '../../services/search.service';
import { SearchResult } from '../../models/search';
import { Subject, debounceTime, distinctUntilChanged, switchMap, of, catchError } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LayoutService } from '../../services/layout.service';
import { Router } from '@angular/router';
import { LoginService } from '../../core/services/login.service';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-public-archival-system',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './public-archival-system.html',
  styleUrl: './public-archival-system.scss'
})

export class PublicArchivalSystem implements OnInit, OnDestroy {

  layoutService = inject(LayoutService);
  loginService = inject(LoginService);

  searchText: string = '';
  searchResults: SearchResult[] = [];
  searchCompleted: boolean = false;

  private searchSubject = new Subject<string>();
  private searchService = inject(SearchService);
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);

  // Handles search requests with debounce
  ngOnInit(): void {
    this.layoutService.showNavSearch.set(false);

    // Handles search requests with debounce
    this.searchSubject.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(query => {
        if (query.length < 3) {
          return of(null);
        }
        // catchError keeps the search working after a failed request
        return this.searchService.search(query, 10).pipe(
          catchError(error => {
            console.error('Search failed:', error);
            return of(null);
          })
        );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(response => {
      this.searchResults = response?.results ?? [];
      this.searchCompleted = response !== null;
      this.cdr.detectChanges();
    });
  }

  ngOnDestroy(): void {
    this.layoutService.showNavSearch.set(true);
  }

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchText = input.value;

    this.searchCompleted = false;

    if (this.searchText.trim().length < 3) {
      this.searchResults = [];
    }

    this.searchSubject.next(this.searchText.trim());
  }

  onSearchEnter(): void {
    console.log('Enter pressed!', this.searchText);
    const query = this.searchText.trim();

    if (query.length >= 3){
      this.router.navigate(['/search'], {
        queryParams: { q: query,page: 1}
      })
    }
  }

  // Navigates to the selected node when a search suggestion is clicked
  selectSearchResult(result: SearchResult): void {
    this.searchResults = [];
    this.searchCompleted = false;
    this.searchText = '';

    this.router.navigate([
    '/structures',
    result.structureId,
    'nodes',
    result.nodeId
  ]);  }
}