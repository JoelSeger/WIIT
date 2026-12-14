import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ImportArchiveService, ImportResponse, PreviewResult } from '../../core/services/import-archive';


@Component({
  imports: [CommonModule, FormsModule, RouterLink],
  standalone: true,
  selector: 'app-import-archive',
  styleUrl: './import-archive.scss',
  templateUrl: './import-archive.html',
})
export class ImportArchiveComponent {
  private importService = inject(ImportArchiveService);

  selectedFile: File | null = null;
  isDragging = false;
  isUploading = signal<boolean>(false);
  errorMessage = signal<string | null>(null);

  // Data for previewing the import result
  previewResult = signal<PreviewResult | null>(null);
  selectedArchive = signal<string>('2');
  showWarnings = signal<boolean>(false);

  // Final import-results after user clicks "Import"
  importResult = signal<ImportResponse | null>(null);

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

    if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) this.handleFile(event.dataTransfer.files[0]);
    }

    onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) this.handleFile(input.files[0]);
    }

  onPreview() {
    if (this.selectedFile) {
      this.handleFile(this.selectedFile);
    }
  }

  handleFile(file: File) {
    if (!/\.(xml|ead|ead3)$/i.test(file.name)) {
      this.errorMessage.set('Endast .xml, .ead eller .ead3-filer är tillåtna.');
      return;
    }

    this.selectedFile = file;
    this.errorMessage.set(null);
    this.importResult.set(null);
    this.previewResult.set(null);

    // Backend-call
    this.isUploading.set(true);
    this.importService.previewEadFile(file).subscribe({
      next: (preview) => {
        this.isUploading.set(false);
        if (!preview.valid) {
          const reasons = preview.errors.map((e) => e.message).join(' ');
          this.errorMessage.set(reasons || 'Förhandsgranskning misslyckades. Kontrollera filen och försök igen.');
          this.previewResult.set(null);
        } else {
          this.previewResult.set(preview);
        }
      },
      error: (err) => {
        this.isUploading.set(false);
        this.errorMessage.set(err.error?.error || 'Kunde inte läsa filen.');
      } 
    });
  }

  // The actual import of the EAD-file after the user has clicked "Import"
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
      },
      error: (err) => {
        this.isUploading.set(false);
        if (err.status === 409) {
          this.errorMessage.set(err.error?.error || 'Filen har redan importerats.');
        } else if (err.status === 400) {
          this.errorMessage.set(err.error?.error || 'Ogiltig fil.');
        } else if (err.status === 403) {
          this.errorMessage.set('Du har inte behörighet att importera filen.');
        } else {
          this.errorMessage.set('Ett oväntat fel inträffade. Försök igen senare.');
        }
      },
    });
  }

  toggleWarnings() {
    this.showWarnings.set(!this.showWarnings());
  }
}