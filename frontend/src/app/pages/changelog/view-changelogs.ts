import { ChangeDetectorRef, Component, inject, OnInit, signal } from "@angular/core";
import { ChangeLogService } from "../../services/changelog.service";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { ChangeLog } from "../../models/changelog";
import { DatePipe } from "@angular/common";

@Component({
  imports: [RouterLink, DatePipe],
  selector: 'app-view-changelogs',
  styleUrl: './view-changelogs.scss',
  templateUrl: './view-changelogs.html',
  standalone: true,
})
export class ViewChangeLog implements OnInit {
  private route = inject(ActivatedRoute);
  private service = inject(ChangeLogService);
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);

  pageSize: number = 20;
  currentPage: number = 0;

  logs = signal<ChangeLog[]>([]);

  ngOnInit(): void {
    this.route.queryParamMap.subscribe(params => {
      this.currentPage = Math.max(1, Number(params.get('page')) || 1);

      this.service.getChangelogs(this.currentPage).subscribe({
        next: (response: any) => {
          this.logs.set(response.data.logs);
          this.cdr.markForCheck();
        },
        error: (err) => console.error("Fetch Failed: ", err)
      });
    })
  }

  changePage(page: number): void {
    if (page < 1) {
      return;
    }

    this.router.navigate(['/changelogs'], {
      queryParams: {
        page: page
      }
    });
  }

  changes(oldValue: string | null, newValue: string | null) {
    const parse = (value: string | null): Record<string, unknown> => {
      try {
        const data = JSON.parse(value || '{}');
        return data && typeof data === 'object' ? data : { value: data };
      } catch {
        return { value };
      }
    };
    const before = parse(oldValue);
    const after = parse(newValue);

    return Object.keys({ ...before, ...after }).map(key => ({
      key,
      before: JSON.stringify(before[key]) ?? 'none',
      after: JSON.stringify(after[key]) ?? 'none',
    }));
  }
}
