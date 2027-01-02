import { Routes } from '@angular/router';
import { MainLayoutComponent } from './layout/main-layout/main-layout';
import { LoginComponent } from './pages/login/login';
import { Settings } from './pages/settings/settings';
import { PublicArchivalSystem } from './pages/public-archival-system/public-archival-system';
import { ArchiveStructure } from './pages/archive-structure/archive-structure';
import { StorageUnit } from './pages/storage-unit/storage-unit';
import { ExportArchive } from './pages/export-archive/export-archive';
import { SearchResults } from './pages/search-results/search-results';
import { ImportArchiveComponent } from './pages/import-archive/import-archive';
import { NodeDetailPage } from './pages/node-detail-page/node-detail-page';
import { ViewChangeLog } from './pages/changelog/view-changelogs';
import { AdminTabs } from './pages/admin-tabs/admin-tabs';

export const routes: Routes = [
    { path: 'login', component: LoginComponent },

  {
    path: '',
    component: MainLayoutComponent,
    children: [
      // Startsidan
      { path: '', redirectTo: 'public-archival-system', pathMatch: 'full' },

      // Övriga sidor
      { path: 'settings', component: Settings },
      { path: 'public-archival-system', component: PublicArchivalSystem },
      { path: 'archive-structure', component: ArchiveStructure },
      { path: 'storage-unit', component: StorageUnit },
      { path: 'export-archive', component: ExportArchive },
      { path: 'search', component: SearchResults },
      { path: 'import-archive', component: ImportArchiveComponent },
      { path: 'structures/:structureId/nodes/:nodeId', component: NodeDetailPage },
      { path: 'changelogs', component: ViewChangeLog },
      { path: 'admin/tabs', component: AdminTabs }
      ]
    },
        { path: '**', redirectTo: '' }
];
