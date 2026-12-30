import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

// Data sent to the backend when creating an archive creator
export interface CreateArchiveCreatorRequest {
  name: string;
  parentId?: number | null;
  startYear?: number | null;
  endYear?: number | null;
  organisationskod?: string;
}

// Expected response from the backend after creating an archive creator
export interface CreateArchiveCreatorResponse {
  success: boolean;
  data: {
    id: number;
    general: {
      name: string;
      creatorType: string;
      isPublished: boolean;
      isUnderWork: boolean;
      startYear: number | null;
      endYear: number | null;
    };
  };
  message: string;
}

@Injectable({
  providedIn: 'root'
})
export class ArchiveCreatorService {
  private http = inject(HttpClient);

// Send a request to create a new archive creator
  create(data: CreateArchiveCreatorRequest): Observable<CreateArchiveCreatorResponse> {
    return this.http.post<CreateArchiveCreatorResponse>(
      '/api/archive-creators/create',
      data
    );
  }
}
