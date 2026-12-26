import { HttpClient, HttpParams } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable } from "rxjs";
import { requestChangeLog } from "../models/changelog";

@Injectable({
  providedIn: 'root'
})
export class ChangeLogService {
  private http = inject(HttpClient);
  private readonly baseURL = "/api/changelog/"

  getChangelogs(page: number = 1): Observable<requestChangeLog> {
    let params = new HttpParams().set('page', page);
    return this.http.get<requestChangeLog>(this.baseURL, { params });
  }
}
