/*
 Unit tests for the export page (pages/export-archive/export-archive.ts).
 The user chooses a structure and downloads it as a file.
 The backend is replaced by a small fake, and no file is saved for real.

 Test Naming Convention: _FTnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing FT id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests_vitest
    (check the highest FT id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the FTnnn part stays.
*/

import { HttpClient, HttpHeaders } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ExportArchive } from '../app/pages/export-archive/export-archive';


/* The setup */

const fakeHttp = {get: vi.fn()};
const structure = {id: 5, name: 'Informationshanteringsplan'};

function createExportPage() {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
        providers:[
            ExportArchive,
            {provide: HttpClient, useValue: fakeHttp},
        ],
    });
    return TestBed.inject(ExportArchive);
}


/* The tests */

describe('ExportArchive', () =>{
    afterEach(() => {
        vi.restoreAllMocks();
    });


    /* When the page opens, it gets the structures that the user can choose from. */
    it('_FT023_ngOnInit_getsTheStructuresToChooseFrom', () =>{
        const page = createExportPage();

        fakeHttp.get.mockReturnValue(of({data:[structure]}));
        page.ngOnInit();
        expect(fakeHttp.get).toHaveBeenCalledWith('/api/structures/summaries');
        expect(page.structures()).toEqual([structure]);


    });



    /* When the structures can not be loaded, the page says so. */
    it('_FT024_ngOnInit_showsMessageWhenStructuresCanNotBeLoaded', () =>{
        const page = createExportPage();
        fakeHttp.get.mockReturnValue(throwError(() =>({status: 500})));
        page.ngOnInit();

        expect(page.showNotification()).toBe(true);
        expect(page.notificationType()).toBe('error');
        expect(page.notificationMessage()).toBe('Kunde inte hämta arkivförteckningarna.');
    });




    /* Without a chosen structure nothing is exported, and the page asks for one. */
    it('_FT025_exportArchive_asksForAStructureFirst', () =>{
        const page = createExportPage();
        page.exportArchive();

        expect(fakeHttp.get).not.toHaveBeenCalled();
        expect(page.notificationMessage()).toBe('Välj en struktur att exportera.');

    });



    /* The file is downloaded with the name from the backend, and the page says that it worked. */
    it('_FT026_exportArchive_downloadsTheFile', () =>{

      const page = createExportPage();
        page.selectedStructureId.set(5);

        /* A fake download link, so that nothing is saved on the computer. */
        const link = document.createElement('a');
        link.click = vi.fn();
        vi.spyOn(document, 'createElement').mockReturnValue(link);
        URL.createObjectURL =vi.fn().mockReturnValue('blob:file');
        URL.revokeObjectURL = vi.fn();

        const headers = new HttpHeaders({'Content-Disposition': 'attachment; filename="plan.ead3.xml"'});
        fakeHttp.get.mockReturnValue(of({body: new Blob(['<ead/>']), headers: headers}));
        page.exportArchive();

        expect(fakeHttp.get.mock.calls[0][0]).toBe('/api/structures/5/export/ead3');
        expect(link.download).toBe('plan.ead3.xml');
        expect(link.click).toHaveBeenCalledTimes(1);
        expect(page.notificationType()).toBe('success');
        expect(page.notificationMessage()).toBe('Arkivinformationen har exporterats!');

    });



    /* When the export fails, the page says so. */
    it('_FT027_exportArchive_showsMessageWhenTheExportFails', () =>{
        const page = createExportPage();
        page.selectedStructureId.set(5);
        fakeHttp.get.mockReturnValue(throwError(() =>({status: 500})));
        page.exportArchive();

        expect(page.notificationType()).toBe('error');
        expect(page.notificationMessage()).toBe('Exporten misslyckades.');

    });


});
