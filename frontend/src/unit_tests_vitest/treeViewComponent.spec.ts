/*
 Unit tests for the tree view component (layout/tree-view/tree-view.ts).

 The HTTP requests are handled by Angular's HttpTestingController.
 No real backend requests are made.

 Test Naming Convention: _FTnnn_<function>_<description>

 IMPORTANT: Test IDs are permanent.
 Never renumber or reuse an existing FT ID.
 New tests for this task start at FT207.
*/

import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
    HttpTestingController,
    provideHttpClientTesting
} from '@angular/common/http/testing';
import { NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';

import { TreeView, TreeNode } from '../app/layout/tree-view/tree-view';


//// The Setup ////

const testTree: TreeNode[] = [
    {
        id: 1,
        parentId: null,
        nodeTypeId: 1,
        title: 'Leda verksamhet',
        referenceCode: '1',
        isPublished: true,
        nodeType: { id: 1, name: 'Verksamhetsområde' },
        values: [],
        children: [
            {
                id: 2,
                parentId: 1,
                nodeTypeId: 2,
                title: 'Styra verksamhet',
                referenceCode: '1.1',
                isPublished: true,
                nodeType: { id: 2, name: 'Processgrupp' },
                values: [],
                children: [],
            },
        ],
    },
];


let httpController: HttpTestingController | undefined;


async function createTreeView(initialUrl = '/') {
    const routerEvents = new Subject<unknown>();

    const fakeRouter = {
        url: initialUrl,
        events: routerEvents.asObservable(),
    };

    await TestBed.configureTestingModule({
        imports: [TreeView],
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: Router, useValue: fakeRouter },
        ],
    }).compileComponents();

    const fixture = TestBed.createComponent(TreeView);

    // TreeView requires a structureId before initialization.
    fixture.componentRef.setInput('structureId', 7);
    fixture.detectChanges();

    const page = fixture.componentInstance;
    const http = TestBed.inject(HttpTestingController);

    httpController = http;

    const request = http.expectOne('/api/tree/structures/7');

    return {
        page,
        fixture,
        request,
        routerEvents,
    };
}


//// The Tests ////

describe('TreeView', () => {

    beforeEach(() => {
        httpController = undefined;
    });

    afterEach(() => {
        httpController?.verify();
        vi.restoreAllMocks();
    });


    /* The component requests the tree belonging to the selected structure. */
    it('_FT207_fetchTree_requestsSelectedStructure', async () => {
        const { page, request } = await createTreeView();

        expect(request.request.method).toBe('GET');
        expect(page.isLoading()).toBe(true);

        request.flush(testTree);

        expect(page.nodes()).toEqual(testTree);
        expect(page.isLoading()).toBe(false);
    });


    /* Root nodes are expanded automatically after the tree has loaded. */
    it('_FT208_fetchTree_expandsRootNodesAfterLoading', async () => {
        const { page, request } = await createTreeView();

        request.flush(testTree);

        expect(page.expandedIds().has(1)).toBe(true);

        expect(page.flatNodes().map(node => node.id)).toEqual([
            1,
            2,
        ]);
    });


    /* A failed HTTP request sets the error state and stops loading. */
    it('_FT209_fetchTree_handlesRequestError', async () => {
        const { page, request } = await createTreeView();

        const consoleSpy = vi.spyOn(console, 'error')
            .mockImplementation(() => {});

        request.flush(
            { message: 'Server error' },
            { status: 500, statusText: 'Server Error' }
        );

        expect(page.hasError()).toBe(true);
        expect(page.isLoading()).toBe(false);
        expect(page.nodes()).toEqual([]);
        expect(consoleSpy).toHaveBeenCalled();
    });


    /* An expanded node can be collapsed. */
    it('_FT210_toggle_collapsesExpandedNode', async () => {
        const { page, request } = await createTreeView();

        request.flush(testTree);

        expect(page.flatNodes().length).toBe(2);

        page.toggle(1);

        expect(page.expandedIds().has(1)).toBe(false);
        expect(page.flatNodes().length).toBe(1);
    });


    /* A collapsed node can be expanded again. */
    it('_FT211_toggle_expandsCollapsedNode', async () => {
        const { page, request } = await createTreeView();

        request.flush(testTree);

        page.toggle(1);

        expect(page.flatNodes().length).toBe(1);

        page.toggle(1);

        expect(page.expandedIds().has(1)).toBe(true);
        expect(page.flatNodes().length).toBe(2);
    });


    /* Selecting a node updates the selected ID and emits the selected node. */
    it('_FT212_selectNode_updatesSelectionAndEmitsEvent', async () => {
        const { page, request } = await createTreeView();

        request.flush(testTree);

        const selectedNode = vi.fn();

        page.nodeSelected.subscribe(selectedNode);

        const childNode = page.flatNodes()[1];

        page.selectNode(childNode);

        expect(page.selectedId()).toBe(2);
        expect(selectedNode).toHaveBeenCalledWith(childNode);
    });


    /* The label combines the reference code and the node title. */
    it('_FT213_getLabel_combinesReferenceCodeAndTitle', async () => {
        const { page, request } = await createTreeView();

        request.flush(testTree);

        const node = page.flatNodes()[0];

        expect(page.getLabel(node)).toBe('1 Leda verksamhet');
    });


    /* A fallback label is returned when the node has no title. */
    it('_FT214_getLabel_usesFallbackWhenTitleIsMissing', async () => {
        const { page, request } = await createTreeView();

        request.flush(testTree);

        const node = {
            ...page.flatNodes()[0],
            title: '',
        };

        expect(page.getLabel(node)).toBe('1 Namnlös nod (1)');
    });


    /* The icon depends on the node's hierarchy level. */
    it('_FT215_getIcon_returnsCorrectIconForNodeLevel', async () => {
        const { page, request } = await createTreeView();

        request.flush(testTree);

        const node = page.flatNodes()[0];

        expect(page.getIcon({ ...node, level: 0 }))
            .toBe('/landmark.png');

        expect(page.getIcon({ ...node, level: 1 }))
            .toBe('/warehouse.png');

        expect(page.getIcon({ ...node, level: 2 }))
            .toBe('/shelving-unit.png');

        expect(page.getIcon({ ...node, level: 3 }))
            .toBe('/file-text.png');
    });


    /* Navigating to a node selects it and expands its parent path. */
    it('_FT216_navigationEnd_selectsNodeAndExpandsParentPath', async () => {
        const { page, request, routerEvents } = await createTreeView();

        request.flush(testTree);

        // Collapse the root node before navigating.
        page.toggle(1);

        expect(page.flatNodes().length).toBe(1);

        // Simulate navigation to child node 2.
        const url = '/structures/7/nodes/2';

        routerEvents.next(
            new NavigationEnd(1, url, url)
        );

        expect(page.selectedId()).toBe(2);
        expect(page.expandedIds().has(1)).toBe(true);

        // The child node should now be visible.
        expect(page.flatNodes().map(node => node.id)).toEqual([1, 2]);
    });


    /* The component restores the selected node from the initial URL. */
    it('_FT217_constructor_restoresSelectedNodeFromCurrentUrl', async () => {
        const { page, request } = await createTreeView(
            '/structures/7/nodes/2'
        );

        // The selected ID is restored during construction.
        expect(page.selectedId()).toBe(2);

        request.flush(testTree);

        // The parent path is expanded after the tree has loaded.
        expect(page.selectedId()).toBe(2);
        expect(page.expandedIds().has(1)).toBe(true);

        expect(page.flatNodes().map(node => node.id)).toEqual([1, 2]);
    });

});