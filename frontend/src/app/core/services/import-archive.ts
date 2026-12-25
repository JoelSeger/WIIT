import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export interface EadIssue { message: string; }

export interface PreviewResult {
  valid: boolean;
  metadata: any;
  archive: any;
  trees: Array<{ name: string; structureType: string; nodeCount: number; }>;
  nodeCount: number;
  errors: EadIssue[];
  warnings: EadIssue[];
}

export interface ImportResponse {
  structures: { id: number; name: string; nodeCount: number; }[];
  relationCount: number;
  warnings: string[];
}

/** An arkivbildare to choose from, as listed by GET /api/archive-creators/list. */
export interface ArchiveCreatorOption {
  id: number;
  name: string;
  parentId: number | null;
}

@Injectable({ providedIn: 'root' })
export class ImportArchiveService {
  private http = inject(HttpClient);
  private apiUrl = '/api/import/ead';
  private previewUrl = '/api/import/ead/preview';
  private archiveCreatorsUrl = '/api/archive-creators/list';

  // The arkivbildare an imported structure can be linked to
  getArchiveCreators(): Observable<ArchiveCreatorOption[]> {
    return this.http
      .get<{ success: boolean; data: ArchiveCreatorOption[] }>(this.archiveCreatorsUrl)
      .pipe(map((res) => res.data));
  }

  // Preview of Import-result
  previewEadFile(file: File): Observable<PreviewResult> {
    const formData = new FormData();
    formData.append('file', file);
    
    return this.http.post<PreviewResult>(this.previewUrl, formData);
  }

  // Import of EAD-file
  uploadEadFile(file: File, archiveCreatorId?: number | null): Observable<ImportResponse> {
    const formData = new FormData();
    formData.append('file', file);
    if (archiveCreatorId) {
      formData.append('archiveCreatorId', String(archiveCreatorId));
    }

    return this.http.post<ImportResponse>(this.apiUrl, formData);
  }
}