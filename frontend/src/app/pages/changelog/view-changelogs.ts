import { ChangeDetectorRef, inject } from "@angular/core";
import { ChangeLogService } from "../../services/changelog.service";
import { ActivatedRoute, Router } from "@angular/router";
import { ChangeLog } from "../../models/changelog";

export class ViewChangeLog {
  private route = inject(ActivatedRoute);
  private service = inject(ChangeLogService);
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);

  pageSize: number = 20;
  currentPage: number = 1;

  logs: ChangeLog[] = []

  ngOnInit(): void {
    this.route.queryParamMap.subscribe(params => {
      this.currentPage = Math.max(1, Number(params.get('page')) || 1);

      this.service.getChangelogs(this.currentPage).subscribe(response => {
        this.pageSize = response.returnedCount;
        this.logs = response.logs;
        this.cdr.detectChanges();
      });
    })
  }

  changePage(page: number): void {
    if (page <= 1) {
      return;
    }

    this.router.navigate(['/'], {
      queryParams: {
        page: page
      }
    });
  }
}
