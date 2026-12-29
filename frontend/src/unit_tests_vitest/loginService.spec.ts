/*
 Unit tests for the login service (core/services/login.service.ts).
 The service asks the backend who is logged in and remembers the answer.
 The backend, the router and the tree are replaced by small fakes, so nothing is sent for real.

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
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { LoginService } from '../app/core/services/login.service';
import { TreeRefreshService } from '../app/core/services/tree-refresh.service';



////The Setup!!!///
const fakeHttp = {get: vi.fn(), post: vi.fn()};
const fakeRouter = {navigate: vi.fn()};
const fakeTree = {refresh: vi.fn()};

/* A user that is used in the tests. */
const anna = {id: 7, username: 'anna', displayName: 'Anna', email: 'anna@mau.se', roles: ['editor']};

/* Builds a new login service that uses the fakes. Nobody is logged in from the start. */
function createLoginService() {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
        providers:[
            LoginService,
            {provide: HttpClient, useValue: fakeHttp},
            {provide: Router, useValue: fakeRouter},
            {provide: TreeRefreshService, useValue: fakeTree},
        ],
    });
    return TestBed.inject(LoginService);
}

////The Tests////

describe('LoginService', () =>{


    /* When the app starts, the backend tells who's logged in. */
    it('_FT008_checkSession_remembersWhoIsLoggedIn', () =>{
        const service = createLoginService();

        fakeHttp.get.mockReturnValue(of({success: true, data: anna}));
        service.checkSession();
        expect(fakeHttp.get).toHaveBeenCalledWith('/api/auth/me');
        expect(service.currentUser()).toEqual(anna);
        expect(service.isLoggedIn()).toBe(true);
    });



    /* When the backend says that nobody is logged in, the old user is forgotten. */
    it('_FT009_checkSession_forgetsTheUserWhenNobodyIsLoggedIn', () =>{
        const service = createLoginService();
        service.currentUser.set(anna);

        fakeHttp.get.mockReturnValue(of({success: true, data: null}));
        service.checkSession();
        expect(service.isLoggedIn()).toBe(false);
    });



    /* After a login the user is remembered, and the tree is updated. */
    it('_FT010_login_remembersTheUser', () =>{
        const service = createLoginService();

        fakeHttp.post.mockReturnValue(of({success: true, data: anna}));
        service.login('anna@mau.se', 'secret').subscribe();
        expect(service.currentUser()).toEqual(anna);
        expect(fakeTree.refresh).toHaveBeenCalledTimes(1);
    });



    /* After a logout the user is forgotten, the tree is updated and the start page is shown. */
    it('_FT011_logoutAndRedirect_forgetsTheUserAndGoesToStartPage', () =>{
        const service = createLoginService();
        service.currentUser.set(anna);

        fakeHttp.post.mockReturnValue(of({success: true}));
        service.logoutAndRedirect();

        expect(fakeHttp.post).toHaveBeenCalledWith('/api/auth/logout', {});
        expect(service.isLoggedIn()).toBe(false);
        expect(fakeTree.refresh).toHaveBeenCalledTimes(1);
        expect(fakeRouter.navigate).toHaveBeenCalledWith(['/']);
    });



    /* Admins and editors see the tools for changing things. */
    it('_FT012_isAdmin_isTrueForAdminAndEditor', () =>{
        const service = createLoginService();

        service.currentUser.set({...anna, roles: ['admin']});
        expect(service.isAdmin()).toBe(true);
        service.currentUser.set({...anna, roles: ['editor']});
        expect(service.isAdmin()).toBe(true);
    });



    /* Users without a role, and visitors who are not logged in, do not see the tools. */
    it('_FT013_isAdmin_isFalseWithoutARole', () =>{
        const service = createLoginService();
        expect(service.isAdmin()).toBe(false);
        service.currentUser.set({...anna, roles: []});
        expect(service.isAdmin()).toBe(false);
    });



});
