import { Component, EventEmitter, Output, inject, ChangeDetectorRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ArchiveCreatorService } from '../../services/archive-creator.service';

@Component({
  imports: [FormsModule],
  selector: 'app-create-archive-creator',
  styleUrl: './create-archive-creator.scss',
  templateUrl: './create-archive-creator.html',
})

export class CreateArchiveCreator {

// Form fields
name = '';
startYear: number | null = null;

// Modal and save state
showCancelConfirmation = false;

private archiveCreatorService = inject(ArchiveCreatorService);
private cdr = inject(ChangeDetectorRef);

isSaving = false;
saveError = '';
saveSuccess = false;

// Notify the menu when the modal closes or a creator is created
@Output() closeModal = new EventEmitter<void>();
@Output() archiveCreatorCreated = new EventEmitter<void>();

// Show confirmation if the user tries to close with unsaved changes
cancel(): void {

    if (this.saveSuccess) {
    this.closeModal.emit();
    return;
  }

    if (this.name.trim() || this.startYear !== null) {
    this.showCancelConfirmation = true;
  } else {
    this.closeModal.emit();
  }
}

confirmCancel(): void {
  this.showCancelConfirmation = false;
  this.closeModal.emit();
}

continueEditing(): void {
  this.showCancelConfirmation = false;
}

// Reset the form to allow creating another archive creator
resetForm(): void {
  this.name = '';
  this.startYear = null;
  this.saveSuccess = false;
  this.saveError = '';
  this.isSaving = false;
  this.showCancelConfirmation = false;
}

// Validate input and send the create request to the backend
createArchiveCreator(): void {
  const name = this.name.trim();

  if (!name || name.length > 500 || this.isSaving || this.saveSuccess) {
    return;
  }

  if (
    this.startYear !== null &&
    (!Number.isInteger(this.startYear) ||
      this.startYear < 1 ||
      this.startYear > 9999)
  ) {
    this.saveError = 'Ange ett giltigt startår mellan 1 och 9999.';
    return;
  }

  this.isSaving = true;
  this.saveError = '';

  this.archiveCreatorService.create({
    name: name,
    startYear: this.startYear
  }).subscribe({
    next: (response) => {
      this.isSaving = false;

      if (response.success) {
        this.saveSuccess = true;
        this.archiveCreatorCreated.emit();
      } else {
        this.saveError = 'Arkivbildaren kunde inte skapas.';
      }

      this.cdr.detectChanges();
    },
    error: (error: HttpErrorResponse) => {
      this.isSaving = false;

      if (error.status === 409) {
        this.saveError = 'En arkivbildare med samma namn finns redan.';
      } else if (error.status === 401 || error.status === 403) {
        this.saveError = 'Du saknar behörighet att skapa en arkivbildare.';
      } else if (error.status === 400) {
        this.saveError = 'Kontrollera att uppgifterna är giltiga.';
      } else {
        this.saveError = 'Något gick fel. Försök igen.';
      }
      this.cdr.detectChanges();
    }
  });
}

}