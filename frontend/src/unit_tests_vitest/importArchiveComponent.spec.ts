/*
 Unit tests for the import page (pages/import-archive/import-archive.ts).
 The user chooses a file, sees a preview of it and then confirms the import.
 The import service is replaced by a small fake, so no file is sent for real.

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
import { of, throwError } from 'rxjs';
import { ImportArchiveService } from '../app/core/services/import-archive';
import { ImportArchiveComponent } from '../app/pages/import-archive/import-archive';



////The Setup!!!///

const fakeImportService = {previewEadFile: vi.fn(), uploadEadFile: vi.fn()};

const file = new File(['<ead/>'], 'arkiv.xml');
const goodPreview = {valid: true, metadata: {}, archive: {}, trees: [], nodeCount: 3, errors: [], warnings: []};
const importAnswer = {structures: [{id: 1, name: 'Arkiv', nodeCount: 3}], relationCount: 0, warnings: []};

function createImportPage() {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
        providers:[
            ImportArchiveComponent,
            {provide: ImportArchiveService, useValue: fakeImportService},
        ],
    });

    return TestBed.inject(ImportArchiveComponent);
}

////The Tests////

describe('ImportArchiveComponent', () =>{


    /* A file that is not an EAD file is refused, and it is not sent to the backend. */
    it('_FT014_handleFile_refusesWrongFileType', () =>{

      const page = createImportPage();
        page.handleFile(new File(['hej'], 'bild.png'));
        expect(fakeImportService.previewEadFile).not.toHaveBeenCalled();
        expect(page.errorMessage()).toBe('Endast .xml, .ead eller .ead3-filer är tillåtna.');
    });



    /* When the file is good, the page shows a preview of it. */
    it('_FT015_handleFile_showsPreviewOfAGoodFile', () =>{
        const page = createImportPage();

        fakeImportService.previewEadFile.mockReturnValue(of(goodPreview));
        page.handleFile(file);
        expect(fakeImportService.previewEadFile).toHaveBeenCalledWith(file);
        expect(page.previewResult()).toEqual(goodPreview);
        expect(page.isUploading()).toBe(false);
    });



    /* When something is wrong in the file, the page tells what it is and shows no preview. */
    it('_FT016_handleFile_showsWhatIsWrongInTheFile', () =>{
        const page = createImportPage();
        const badPreview = {...goodPreview, valid: false, errors: [{message: 'Titel saknas.'}]};

        fakeImportService.previewEadFile.mockReturnValue(of(badPreview));
        page.handleFile(file);
        expect(page.errorMessage()).toBe('Titel saknas.');
        expect(page.previewResult()).toBeNull();
    });



    /* When no file is chosen, nothing is imported. */
    it('_FT017_onConfirmImport_doesNothingWithoutAFile', () =>{
        const page = createImportPage();
        page.onConfirmImport();
        expect(fakeImportService.uploadEadFile).not.toHaveBeenCalled();

    });



    /* After a successful import the page shows the result and is ready for a new file. */
    it('_FT018_onConfirmImport_showsThatTheImportWorked', () =>{

      const page = createImportPage();
        page.selectedFile = file;

        fakeImportService.uploadEadFile.mockReturnValue(of(importAnswer));
        page.onConfirmImport();
        expect(page.importResult()).toEqual(importAnswer);
        expect(page.notificationMessage()).toBe('Importen lyckades.');
        expect(page.selectedFile).toBeNull();
    });



    /* When the file has already been imported (error 409), the page says so and can be used again. */
    it('_FT019_onConfirmImport_showsMessageWhenFileIsAlreadyImported', () =>{
        const page = createImportPage();
        page.selectedFile = file;

        fakeImportService.uploadEadFile.mockReturnValue(throwError(() =>({status: 409})));
        page.onConfirmImport();
        expect(page.errorMessage()).toBe('Filen har redan importerats.');
        expect(page.importResult()).toBeNull();
        expect(page.isUploading()).toBe(false);

    });



    /* When the user is not allowed to import (error 403), the page says so. */
    it('_FT020_onConfirmImport_showsMessageWhenUserIsNotAllowed', () =>{
        const page = createImportPage();
        page.selectedFile = file;

        fakeImportService.uploadEadFile.mockReturnValue(throwError(() =>({status: 403})));
        page.onConfirmImport();
        expect(page.errorMessage()).toBe('Du har inte behörighet att importera filen.');
    });


});
