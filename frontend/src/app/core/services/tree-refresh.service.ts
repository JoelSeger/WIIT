import { Injectable, signal } from '@angular/core';

/** The tree in the menu is fetched again every time version changes. */
@Injectable({ providedIn: 'root' })
export class TreeRefreshService {
  readonly version = signal(0);

  refresh(): void {
    this.version.update((v) => v + 1);
  }
}
