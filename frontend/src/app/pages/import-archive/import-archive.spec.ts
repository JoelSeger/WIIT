import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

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

@Injectable({ providedIn: 'root' })
export class ImportArchiveService {
  private http = inject(HttpClient);
  private apiUrl = '/api/import/ead';
  private previewUrl = '/api/import/ead/preview';

  // 1. Preview of Import-result
  previewEadFile(file: File, structureType?: string): Observable<PreviewResult> {
    const formData = new FormData();
    formData.append('file', file);
    
    return this.http.post<PreviewResult>(this.previewUrl, formData);
  }

  // 2. Import of EAD-file
  uploadEadFile(file: File, archiveId?: string): Observable<ImportResponse> {
    const formData = new FormData();
    formData.append('file', file);
    if (archiveId) {
      formData.append('archiveId', archiveId);
    }

    return this.http.post<ImportResponse>(this.apiUrl, formData);
  }
}