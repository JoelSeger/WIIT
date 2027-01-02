/*
 Unit tests for the import service (core/services/import-archive.ts).
 The service sends the chosen file to the backend, first for a preview and then for the import.
 The backend is replaced by a small fake, so no file is sent for real.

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
import { ImportArchiveService } from '../app/core/services/import-archive';


/* The setup */

const fakeHttp ={post: vi.fn()};
const file = new File(['<ead/>'], 'arkiv.xml');
function createImportService() {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
        providers:[
            ImportArchiveService,
            {provide: HttpClient, useValue: fakeHttp},
        ],
    });
    return TestBed.inject(ImportArchiveService);
}


/* The tests */

describe('ImportArchiveService', () =>{

    /* The preview sends the file to the preview address, so nothing is imported yet. */
    it('_FT021_previewEadFile_sendsTheFileToThePreview', () =>{
        const service = createImportService();
        service.previewEadFile(file);

        const [address, form] = fakeHttp.post.mock.calls[0];
        expect(address).toBe('/api/import/ead/preview');
        expect(form.get('file').name).toBe('arkiv.xml');

    });



    /* The import sends the file to the import address. */
    it('_FT022_uploadEadFile_sendsTheFileToTheImport', () =>{
        const service = createImportService();
        service.uploadEadFile(file);

        const [address, form] = fakeHttp.post.mock.calls[0];
        expect(address).toBe('/api/import/ead');
        expect(form.get('file').name).toBe('arkiv.xml');

    });



    /*
     The archive creator that the user chose is sent together with the file (F12.1).
     The backend only finds it under the name archiveCreatorId.
    */
    it('_FT048_uploadEadFile_sendsTheChosenArchiveCreator', () =>{
        const service = createImportService();
        const chosenCreator: any =2;
        service.uploadEadFile(file, chosenCreator);

        const form =fakeHttp.post.mock.calls[0][1];
        expect(form.get('archiveCreatorId')).toBe('2');

    });


});
