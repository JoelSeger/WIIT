/*
 Unit tests for the menu (layout/menu/menu.ts).
 The menu is on every page. It lists the structures, and a click on a node opens it.
 The backend, the login and the router are replaced by small fakes.

 Test Naming Convention: _FTnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing FT id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests_vitest
    (check the highest FT id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the FTnnn part stays.
*/

import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { LoginService } from '../app/core/services/login.service';
import { Menu } from '../app/layout/menu/menu';
import { FlatTreeNode } from '../app/layout/tree-view/tree-view';


/* The setup */

const fakeHttp = {get: vi.fn()};
const fakeLogin = {isLoggedIn: vi.fn()};
const classification = {id: 1, name: 'Plan', structureType: 'klassificering'};
const storage = {id: 2, name: 'Lokaler', structureType: 'forvaring'};

/* The menu without its page, for the tests that only need the class. */
function createMenu() {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
        providers:[
            Menu,
            provideRouter([]),
            {provide: HttpClient, useValue: fakeHttp},
            {provide: LoginService, useValue: fakeLogin},
        ],
    });
    return TestBed.inject(Menu);
}


/* The finished menu on the page, without any structures in it. */
function showMenu() {
    vi.clearAllMocks();
    fakeHttp.get.mockReturnValue(of({data:[]}));
    TestBed.configureTestingModule({
        providers:[
            provideRouter([]),
            {provide: HttpClient, useValue: fakeHttp},
            {provide: LoginService, useValue: fakeLogin},

        ],
    });
    const fixture =TestBed.createComponent(Menu);
    fixture.detectChanges();
    return fixture.nativeElement;

}


/* The tests */

describe('Menu', () =>{
    /* The menu gets the structures from the backend. Classification comes before storage. */
    it('_FT039_ngOnInit_listsTheStructures', () =>{
        const menu = createMenu();
        fakeHttp.get.mockReturnValue(of({data: [storage, classification]}));
        menu.ngOnInit();

        expect(fakeHttp.get).toHaveBeenCalledWith('/api/structures/summaries');
        expect(menu.structures()).toEqual([classification, storage]);
        expect(menu.isLoadingStructures()).toBe(false);

    });

    /* When the structures can not be loaded, the menu stops loading and shows an error. */
    it('_FT040_ngOnInit_showsAnErrorWhenStructuresCanNotBeLoaded', () =>{
        const menu = createMenu();
        vi.spyOn(console, 'error').mockImplementation(() =>{});

        fakeHttp.get.mockReturnValue(throwError(() =>({status: 500})));
        menu.ngOnInit();
        expect(menu.structureError()).toBe(true);
        expect(menu.isLoadingStructures()).toBe(false);
    });



    /* A click on a structure opens it, and one more click closes it. */
    it('_FT041_toggleStructure_opensAndClosesAStructure', () =>{
        const menu = createMenu();
        const click =new Event('click');

        menu.toggleStructure(1, click);
        expect(menu.expandedStructures().has(1)).toBe(true);
        menu.toggleStructure(1, click);
        expect(menu.expandedStructures().has(1)).toBe(false);

    });



    /* A click on a node in the tree opens the page of that node. */
    it('_FT042_onNodeSelected_opensTheNode', () =>{
        const menu = createMenu();
        const navigate =vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

        menu.onNodeSelected({id: 42} as FlatTreeNode, 5);
        expect(navigate).toHaveBeenCalledWith(['/structures',5,'nodes', 42]);
    });



    /* A visitor does not see the links for import and export. */
    it('_FT043_page_hidesImportAndExportFromAVisitor', () =>{
        fakeLogin.isLoggedIn.mockReturnValue(false);
        const html = showMenu();
        expect(html.textContent).not.toContain('Importera arkiv');
        expect(html.textContent).not.toContain('Exportera arkiv');

    });



    /* A user who is logged in sees both links. */
    it('_FT047_page_showsImportAndExportAfterLogin', () =>{
        fakeLogin.isLoggedIn.mockReturnValue(true);
        const html = showMenu();
        expect(html.textContent).toContain('Importera arkiv');
        expect(html.textContent).toContain('Exportera arkiv');

    });


});
