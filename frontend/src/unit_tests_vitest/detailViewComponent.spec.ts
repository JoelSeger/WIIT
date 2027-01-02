/*
 Unit tests for the detail view (pages/detail-view/detail-view.ts).
 It shows the information about one node. Administrators also see buttons for changing it.
 The page is built for real here, so the tests can check what the user sees.
 The login is a small fake, and the backend never answers.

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
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER } from 'rxjs';
import { LoginService } from '../app/core/services/login.service';
import { TreeNode } from '../app/models/tree-node.model';
import { DetailViewComponent } from '../app/pages/detail-view/detail-view';


/* The setup */

const visitor = null;
const admin = {username: 'anna', roles: ['admin']};
const userWithoutRole = {username: 'bo', roles: []};

/* The node that is shown in the tests. */
const node: TreeNode ={
    id: 42,
    structureId: 5,
    parentId: null,
    referenceCode: '4.2.1',
    previousReferenceCode: null,
    title: 'Förbereda forskning',
    sortOrder: 0,
    isPublished: true,
    validFrom: null,
    validTo: null,
    description: 'Allt som görs före ett projekt.',
    portalUrl: null,
    nodeType: {id: 1, code: 'process', name: 'Process'},
    values: [],
    children: [],
};

/* A field with a value. Only one of the four kinds of value is filled in. */
const emptyValue = {
    id: 1,
    nodeId: 42,
    propertyDefinitionId: 9,
    valueText: null,
    valueNumber: null,
    valueDate: null,
    valueBoolean: null,
    definition: {id: 9, label: 'Ansvarig roll', dataType: 'text'},
};



/* Shows a node to a user. html is the finished page, and page is the class behind it. */
function showNode(shownNode: TreeNode, user: object| null) {
    TestBed.configureTestingModule({
        providers: [
            provideRouter([]),
            {provide: LoginService, useValue: {currentUser: signal(user), isAdmin: () => false}},
            {provide: HttpClient, useValue: {get: () => NEVER}},
        ],
    });
    const fixture = TestBed.createComponent(DetailViewComponent);
    fixture.componentRef.setInput('node', shownNode);
    fixture.detectChanges();

    return {page: fixture.componentInstance, html: fixture.nativeElement, fixture: fixture};
}


/* The tests */

describe('DetailViewComponent', () =>{
    /* The page shows the code, the name, the type and the description of the node. */
    it('_FT028_page_showsTheInformationAboutTheNode', () =>{
        const {html} = showNode(node, visitor);

        expect(html.querySelector('h1').textContent).toBe('4.2.1 - Förbereda forskning');
        expect(html.querySelector('.node-type').textContent).toBe('Process');
        expect(html.textContent).toContain('Allt som görs före ett projekt.');

    });



    /* A node that is not published is marked. */
    it('_FT029_page_marksANodeThatIsNotPublished', () =>{
        const{html} = showNode({...node, isPublished: false}, admin);
        expect(html.textContent).toContain('Ej publicerad');
    });



    /* When the node has an address in MAU Arkiv, the page links to it. */
    it('_FT030_page_linksToMauArkiv', () =>{
        const {html} = showNode({...node, portalUrl: 'https://arkiv.mau.se/42'}, visitor);

        const link = html.querySelector('.portal-link');
        expect(link.textContent).toContain('MAU-arkiv');
        expect(link.getAttribute('href')).toBe('https://arkiv.mau.se/42');

    });



    /* There is no link without an address. */
    it('_FT031_page_hasNoLinkWithoutAnAddress', () =>{
        const {html} = showNode(node, visitor);
        expect(html.querySelector('.portal-link')).toBeNull();
    });



    /* The fields of the node are shown in the tab Detaljer. */
    it('_FT032_selectTab_showsTheFieldsInTheTabDetaljer', () =>{
        const field = {...emptyValue, valueText: 'Projektledare'};
        const {html, fixture} = showNode({...node, values: [field]}, visitor);
        expect(html.textContent).not.toContain('Projektledare');

        const detaljer = html.querySelectorAll('.tab')[1];
        detaljer.click();
        fixture.detectChanges();

        expect(html.textContent).toContain('Ansvarig roll:');
        expect(html.textContent).toContain('Projektledare');
    });



    /* An administrator sees the buttons for changing the node. */
    it('_FT033_page_showsTheButtonsToAnAdministrator', () =>{
        const {html} = showNode(node, admin);
        expect(html.querySelector('.btn-edit')).not.toBeNull();
        expect(html.querySelector('.btn-add')).not.toBeNull();
        expect(html.querySelector('.btn-publish')).not.toBeNull();
        expect(html.querySelector('.btn-delete')).not.toBeNull();

    });



    /* A visitor does not see the buttons. */
    it('_FT034_page_hidesTheButtonsFromAVisitor', () =>{
        const {html} = showNode(node, visitor);
        expect(html.querySelector('.action-bar')).toBeNull();
    });



    /* A user who is logged in but has no role does not see the buttons either. */
    it('_FT035_page_hidesTheButtonsFromAUserWithoutARole', () =>{
        const {html} = showNode(node, userWithoutRole);
        expect(html.querySelector('.action-bar')).toBeNull();
    });



    /* The button Radera only asks to delete this node. The question "are you sure?" comes after. */
    it('_FT036_deleteButton_asksToDeleteTheNode', () =>{
        const {page, html} = showNode(node, admin);
        const askedToDelete = vi.fn();
        page.deleteRequested.subscribe(askedToDelete);

        html.querySelector('.btn-delete').click();
        expect(askedToDelete).toHaveBeenCalledWith(42);

    });



    /* The page shows from when and until when the node is valid. */
    it('_FT037_getValidityText_showsTheValidityPeriod', () =>{
        const{page} = showNode(node, visitor);

        page.node = {...node, validFrom:'2020-01-01', validTo: '2025-12-31'};
        expect(page.getValidityText()).toBe('2020-01-01 - 2025-12-31');

        page.node = {...node, validFrom: '2020-01-01', validTo: null};
        expect(page.getValidityText()).toBe('från 2020-01-01');

        page.node = {...node, validFrom: null, validTo: '2025-12-31'};
        expect(page.getValidityText()).toBe('till 2025-12-31');

        page.node = {...node, validFrom: null, validTo: null};
        expect(page.getValidityText()).toBe('Saknas');
    });



    /* Every kind of value is shown as text that is easy to read. */
    it('_FT038_getValueText_showsEveryKindOfValue', () =>{
        const{page}= showNode(node, visitor);
        expect(page.getValueText({...emptyValue, valueText: 'Bevaras'})).toBe('Bevaras');
        expect(page.getValueText({...emptyValue,valueNumber: 12})).toBe('12');
        expect(page.getValueText({...emptyValue, valueDate: '2024-05-01T00:00:00'})).toBe('2024-05-01');
        expect(page.getValueText({...emptyValue,valueBoolean: true})).toBe('Ja');
        expect(page.getValueText({...emptyValue, valueBoolean: false})).toBe('Nej');

    });



});
