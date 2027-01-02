/*
 Unit tests for the navigation component (layout/nav/nav.ts).
 The services and router are replaced with fakes or a local test router, so
 no real API requests or application navigation happen.

 Test Naming Convention: _FTnnn_<function>_<description>

 IMPORTANT: Test IDs are permanent. New tests start at FT200 for this task.
 Never renumber or reuse an ID, even if a test is later removed.
*/

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';

import { LoginService } from '../app/core/services/login.service';
import { SearchResult } from '../app/models/search';
import { LayoutService } from '../app/services/layout.service';
import { SearchService } from '../app/services/search.service';
import { Nav } from '../app/layout/nav/nav';

//// The setup ////

const fakeLoginService = {
    currentUser: signal(null),
    logoutAndRedirect: vi.fn(),
};

const fakeLayoutService = {
    showNavSearch: signal(true),
};

const fakeSearchService = {
    search: vi.fn(),
};

const searchSuggestion: SearchResult = {
    nodeId: 42,
    structureId: 7,
    structureName: 'Arkiv',
    structureType: 'Arkiv',
    title: 'Protokoll',
    referenceCode: 'A1',
    nodeType: { code: 'record', name: 'Volym' },
    path: [],
    matches: [],
};

function createInputEvent(value: string): Event {
    return { target: { value } } as unknown as Event;
}

function createNav() {
    vi.resetAllMocks();
    fakeSearchService.search.mockReturnValue(of({ results: [] }));

    TestBed.configureTestingModule({
        imports: [Nav],
        providers: [
            { provide: LoginService, useValue: fakeLoginService },
            { provide: LayoutService, useValue: fakeLayoutService },
            { provide: SearchService, useValue: fakeSearchService },
            provideRouter([]),
        ],
    });

    const fixture = TestBed.createComponent(Nav);
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture.detectChanges();

    return { page: fixture.componentInstance, fixture, navigateSpy };
}

//// The tests ////

describe('Nav', () => {

    /* Clicking the menu action emits the event used by the parent layout. */
    it('_FT200_openMenu_emitsMenuClickedEvent', () => {
        const { page } = createNav();
        const menuClicked = vi.fn();
        page.menuClicked.subscribe(menuClicked);

        page.openMenu();

        expect(menuClicked).toHaveBeenCalledTimes(1);
    });


    /* A query shorter than three characters must not be sent to the search service. */
    it('_FT201_onSearch_doesNotSearchWhenQueryIsTooShort', () => {
        vi.useFakeTimers();
        const { page, fixture } = createNav();

        try {
            page.searchSuggestions = [searchSuggestion];
            page.onSearch(createInputEvent('ab'));

            expect(page.searchText).toBe('ab');
            expect(page.searchSuggestions).toEqual([]);

            vi.advanceTimersByTime(300);

            expect(fakeSearchService.search).not.toHaveBeenCalled();
        } finally {
            fixture.destroy();
            vi.useRealTimers();
        }
    });


    /* Search waits 300 ms and sends the trimmed query to the service. */
    it('_FT202_onSearch_waits300MillisecondsBeforeSearching', () => {
        vi.useFakeTimers();
        const { page, fixture } = createNav();

        try {
            fakeSearchService.search.mockReturnValue(of({ results: [searchSuggestion] }));
            page.onSearch(createInputEvent('  arkiv  '));

            vi.advanceTimersByTime(299);
            expect(fakeSearchService.search).not.toHaveBeenCalled();

            vi.advanceTimersByTime(1);

            expect(fakeSearchService.search).toHaveBeenCalledWith('arkiv', 10);
            expect(page.searchSuggestions).toEqual([searchSuggestion]);
            expect(page.searchCompleted).toBe(true);
        } finally {
            fixture.destroy();
            vi.useRealTimers();
        }
    });


    /* Pressing Enter navigates with the trimmed query and starts on page one. */
    it('_FT203_onSearchEnter_navigatesWithTrimmedQuery', () => {
        const { page, navigateSpy } = createNav();
        page.searchText = '  arkiv  ';
        page.searchSuggestions = [searchSuggestion];
        page.searchCompleted = true;

        page.onSearchEnter();

        expect(navigateSpy).toHaveBeenCalledWith(['/search'], {
            queryParams: { q: 'arkiv', page: 1 },
        });
        expect(page.searchText).toBe('');
        expect(page.searchSuggestions).toEqual([]);
        expect(page.searchCompleted).toBe(false);
    });


    /* A query shorter than three characters must not trigger navigation. */
    it('_FT204_onSearchEnter_doesNotNavigateWhenQueryIsTooShort', () => {
        const { page, navigateSpy } = createNav();
        page.searchText = 'ab';

        page.onSearchEnter();

        expect(navigateSpy).not.toHaveBeenCalled();
        expect(page.searchText).toBe('ab');
    });


    /* Selecting a suggestion opens the structure and node represented by it. */
    it('_FT205_selectSuggestion_navigatesToSelectedNode', () => {
        const { page, navigateSpy } = createNav();
        page.searchText = 'protokoll';
        page.searchSuggestions = [searchSuggestion];
        page.searchCompleted = true;

        page.selectSuggestion(searchSuggestion);

        expect(navigateSpy).toHaveBeenCalledWith([
            '/structures',
            7,
            'nodes',
            42,
        ]);
        expect(page.searchText).toBe('');
        expect(page.searchSuggestions).toEqual([]);
        expect(page.searchCompleted).toBe(false);
    });


    /* Clicking outside the search field closes the displayed suggestions. */
    it('_FT206_onDocumentClick_closesSuggestionsWhenClickingOutsideSearch', () => {
        const { page, fixture } = createNav();
        page.searchSuggestions = [searchSuggestion];

        page.onDocumentClick({ target: document.body } as unknown as MouseEvent);

        expect(page.searchSuggestions).toEqual([]);
        fixture.destroy();
    });

});