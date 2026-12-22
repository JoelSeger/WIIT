import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class TreeRefreshService {
    version = signal(0);

    refresh(): void {
        this.version.update(v => v + 1);
    }
}