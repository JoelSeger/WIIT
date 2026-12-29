/*
 Unit tests for the login page (pages/login/login.ts).
 The login service and the router are replaced by small fakes, so no real login
 happens.

 Test Naming Convention: _FTnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing FT id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests_vitest
    (check the highest FT id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the FTnnn part stays.
*/

import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { LoginComponent } from '../app/pages/login/login';
import { LoginService } from '../app/core/services/login.service' ;
import { of, throwError } from 'rxjs';



////The Setup!!!///
/* The fakes only remember that they were called. */
const fakeLoginService = {login: vi.fn(), ssoLogin: vi.fn()};
const fakeRouter = {navigate: vi.fn()};

/*
 Builds a new login page that uses the fakes instead of the real login service and router.
 The status is the word after ?login= in the address. It is empty when the page is opened as usual.
*/
function createLoginPage(status = '') {
    vi.clearAllMocks();
    const fakeRoute = {snapshot: {queryParamMap: new Map([['login', status]])}};

    TestBed.configureTestingModule({
        providers:[
            LoginComponent,
            {provide: LoginService, useValue: fakeLoginService},
            {provide: Router, useValue: fakeRouter},
            {provide: ActivatedRoute, useValue: fakeRoute},
        ],
    });
    return TestBed.inject(LoginComponent);

}

////The Tests////

describe('LoginComponent', () =>{


    /* When the email or the password is missing, nothing is sent. */
    it('_FT001_onSubmit_doesNotLogInWhenFormIsEmpty', () =>{
        const page = createLoginPage();
        page.onSubmit();

        expect(fakeLoginService.login).not.toHaveBeenCalled();
    });



    /* After a successful login the user comes to the start page. */
    it('_FT002_onSubmit_goesToStartPageAfterLoggingIn', () =>{
        const page = createLoginPage();

        fakeLoginService.login.mockReturnValue(of('logged in'));
        page.email = 'ingrid@mau.se';
        page.password = 'secret';
        page.onSubmit();

        expect(fakeRouter.navigate).toHaveBeenCalledWith(['/']);
    });



    /* When the login does not work, the page shows a message. */
    it('_FT003_onSubmit_showsMessageWhenLoginFails', () =>{
        const page = createLoginPage();

        fakeLoginService.login.mockReturnValue(throwError(() =>'wrong password'));
        page.email = 'ingrid@mau.se';
        page.password = 'fel';
        page.onSubmit();

        expect(page.loginError).toBe('Felaktig e-postadress eller lösenord.');

    });



    /* The button for the MAU account starts the real login. */
    it('_FT004_loginWithMau_startsTheMauLogin', () =>{
        const page = createLoginPage();
        page.loginWithMau();

        expect(fakeLoginService.ssoLogin).toHaveBeenCalledTimes(1);
        expect(fakeLoginService.login).not.toHaveBeenCalled();
    });



    /* When the MAU login did not work, the page asks the user to try again. */
    it('_FT005_constructor_showsMessageWhenMauLoginFailed', () =>{
        const page = createLoginPage('failed');

        expect(page.loginError).toBe('Inloggningen misslyckades. Försök igen.');
    });



    /* When the account is not active, the page tells the user to contact an administrator. */
    it('_FT006_constructor_showsMessageWhenAccountIsInactive', () =>{
        const page = createLoginPage('inactive');

        expect(page.loginError).toBe('Ditt konto är avstängt i WIIT. Kontakta en administratör.');
    });



    /* When the page is opened as usual, there is no message. */
    it('_FT007_constructor_showsNoMessageWhenOpenedAsUsual', () =>{
        const page = createLoginPage();

        expect(page.loginError).toBe('');
    });


});
