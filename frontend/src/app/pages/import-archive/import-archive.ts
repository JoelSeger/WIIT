import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ImportArchiveService, ImportResponse, PreviewResult } from '../../core/services/import-archive';
import { NotificationPopup } from '../../components/notification-popup/notification-popup';
import { TreeRefreshService } from '../../core/services/tree-refresh.service';

@Component({
  imports: [CommonModule, FormsModule, RouterLink, NotificationPopup],
  standalone: true,
  selector: 'app-import-archive',
  styleUrl: './import-archive.scss',
  templateUrl: './import-archive.html',
})
export class ImportArchiveComponent {
  private importService = inject(ImportArchiveService);
  private treeRefresh = inject(TreeRefreshService);

  selectedFile: File | null = null;
  isDragging = false;
  isUploading = signal<boolean>(false);
  errorMessage = signal<string | null>(null);

  previewResult = signal<PreviewResult | null>(null);
  selectedArchive = signal<string>('2');
  showWarnings = signal<boolean>(false);

  importResult = signal<ImportResponse | null>(null);

  notificationType = signal<'success' | 'error'>('success');
  notificationMessage = signal<string | null>(null);
  private notifyTimer?: ReturnType<typeof setTimeout>;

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
    if (!this.selectedFile) return;

    this.isUploading.set(true);
    this.errorMessage.set(null);
    this.importResult.set(null);

    this.importService.uploadEadFile(this.selectedFile, this.selectedArchive()).subscribe({
      next: (response) => {
        this.isUploading.set(false);
        this.importResult.set(response);
        this.selectedFile = null;
        this.previewResult.set(null);
        this.notifySuccess('Importen lyckades.');
        this.treeRefresh.refresh(); // show the new structures in the menu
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