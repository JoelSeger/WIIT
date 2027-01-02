/*
 Unit tests for the message box (components/notification-popup/notification-popup.ts).
 It tells the user if something worked or not, and it has a button to close it.
 The box is built for real here, so the tests can check what the user sees.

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
import { NotificationPopup } from '../app/components/notification-popup/notification-popup';


/* The setup */

/* Shows the box. html is what the user sees, and popup is the class behind it. */
function showPopup(type: string, message: string) {
    const fixture = TestBed.createComponent(NotificationPopup);
    fixture.componentRef.setInput('type', type);
    fixture.componentRef.setInput('message', message);
    fixture.detectChanges();

    return {popup: fixture.componentInstance, html: fixture.nativeElement};
}


/* The tests */

describe('NotificationPopup', () =>{
    /* When something worked, the message is shown with a check mark. */
    it('_FT044_page_showsThatSomethingWorked', () =>{
        const {html} = showPopup('success', 'Noden skapades.');
        expect(html.textContent).toContain('Noden skapades.');
        expect(html.querySelector('.notification-icon').textContent).toContain('✓');
        expect(html.querySelector('.success')).not.toBeNull();
    });



    /* When something went wrong, the message is shown with a cross. */
    it('_FT045_page_showsThatSomethingWentWrong', () =>{

      const {html} = showPopup('error', 'Exporten misslyckades.');
        expect(html.textContent).toContain('Exporten misslyckades.');
        expect(html.querySelector('.notification-icon').textContent).toContain('✕');
        expect(html.querySelector('.error')).not.toBeNull();
    });



    /* A click on the cross button tells the page to close the box. */
    it('_FT046_close_tellsThePageToCloseTheBox', () =>{
        const {popup, html} = showPopup('success', 'Noden skapades.');
        const closed =vi.fn();
        popup.closed.subscribe(closed);

        html.querySelector('button').click();
        expect(closed).toHaveBeenCalledTimes(1);

    });


});
