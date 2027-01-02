import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ArchiveCreatorOption, ImportArchiveService, ImportResponse, PreviewResult } from '../../core/services/import-archive';
import { NotificationPopup } from '../../components/notification-popup/notification-popup';

@Component({
  imports: [CommonModule, FormsModule, RouterLink, NotificationPopup],
  standalone: true,
  selector: 'app-import-archive',
  styleUrl: './import-archive.scss',
  templateUrl: './import-archive.html',
})
export class ImportArchiveComponent implements OnInit {
  private importService = inject(ImportArchiveService);

  selectedFile: File | null = null;
  isDragging = false;
  isUploading = signal<boolean>(false);
  errorMessage = signal<string | null>(null);

  previewResult = signal<PreviewResult | null>(null);

  archiveCreators = signal<ArchiveCreatorOption[]>([]);
  archiveCreatorsFailed = signal<boolean>(false);
  /** null = nothing chosen yet. */
  selectedArchiveCreator = signal<number | null>(null);

  /** An RA-EAD file names its own arkivbildare, and a Förvaring never has one. */
  canChooseArchiveCreator = computed(() => {
    const preview = this.previewResult();
    return !!preview && !preview.archive && preview.trees.some((t) => t.structureType !== 'forvaring');
  });
  /** The user must choose, so that a structure is never left without arkivbildare. */
  missingArchiveCreator = computed(() =>
    this.canChooseArchiveCreator() && this.selectedArchiveCreator() === null);

  showWarnings = signal<boolean>(false);

  importResult = signal<ImportResponse | null>(null);

  notificationType = signal<'success' | 'error'>('success');
  notificationMessage = signal<string | null>(null);
  private notifyTimer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.loadArchiveCreators();
  }

  loadArchiveCreators(): void {
    this.archiveCreatorsFailed.set(false);
    this.importService.getArchiveCreators().subscribe({
      next: (creators) => this.archiveCreators.set(creators),
      error: () => this.archiveCreatorsFailed.set(true),
    });
  }

  /** Two arkivbildare may share a name under different parents, so the parent is shown too. */
  archiveCreatorLabel(creator: ArchiveCreatorOption): string {
    const parent = this.archiveCreators().find((c) => c.id === creator.parentId);
    return parent ? `${creator.name} (${parent.name})` : creator.name;
  }

  private notifySuccess(message: string): void {
    this.notificationType.set('success');
    this.notificationMessage.set(message);
    this.scheduleDismiss();
  }

  private notifyError(message: string): void {
    this.notificationType.set('error');
    this.notificationMessage.set(message);
    this.errorMessage.set(message);
    this.scheduleDismiss();
  }

  private scheduleDismiss(): void {
    clearTimeout(this.notifyTimer);
    this.notifyTimer = setTimeout(() => this.notificationMessage.set(null), 4000);
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging = true;
  }

  onDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging = false;
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging = false;

    if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
      this.handleFile(event.dataTransfer.files[0]);
    }
  }

  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.handleFile(input.files[0]);
    }
  }

  onPreview() {
    if (this.selectedFile) {
      this.handleFile(this.selectedFile);
    }
  }

  handleFile(file: File) {
    if (!/\.(xml|ead|ead3)$/i.test(file.name)) {
      this.notifyError('Endast .xml, .ead eller .ead3-filer är tillåtna.');
      return;
    }

    this.selectedFile = file;
    this.errorMessage.set(null);
    this.importResult.set(null);
    this.previewResult.set(null);
    this.selectedArchiveCreator.set(null);

    this.isUploading.set(true);
    this.importService.previewEadFile(file).subscribe({
      next: (preview) => {
        this.isUploading.set(false);
        if (!preview.valid) {
          const reasons = preview.errors.map((e) => e.message).join(' ');
          this.notifyError(reasons || 'Förhandsgranskning misslyckades. Kontrollera filen och försök igen.');
          this.previewResult.set(null);
        } else {
          this.previewResult.set(preview);
        }
      },
      error: (err) => {
        this.isUploading.set(false);
        this.notifyError(err.error?.error || 'Kunde inte läsa filen.');
      }
    });
  }

  onConfirmImport() {
    if (!this.selectedFile || this.missingArchiveCreator()) return;

    const archiveCreatorId = this.canChooseArchiveCreator() ? this.selectedArchiveCreator() : null;

    this.isUploading.set(true);
    this.errorMessage.set(null);
    this.importResult.set(null);

    this.importService.uploadEadFile(this.selectedFile, archiveCreatorId).subscribe({
      next: (response) => {
        this.isUploading.set(false);
        this.importResult.set(response);
        this.selectedFile = null;
        this.previewResult.set(null);
        this.notifySuccess('Importen lyckades.');
      },
      error: (err) => {
        this.isUploading.set(false);
        if (err.status === 409) {
          this.notifyError(err.error?.error || 'Filen har redan importerats.');
        } else if (err.status === 400) {
          this.notifyError(err.error?.error || 'Ogiltig fil.');
        } else if (err.status === 403) {
          this.notifyError('Du har inte behörighet att importera filen.');
        } else {
          this.notifyError('Ett oväntat fel inträffade. Försök igen senare.');
        }
      },
    });
  }

  toggleWarnings() {
    this.showWarnings.set(!this.showWarnings());
  }
}