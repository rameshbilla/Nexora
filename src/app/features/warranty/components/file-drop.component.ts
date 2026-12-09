import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { ALLOWED_TYPES, MAX_FILE_MB } from '../../../shared/domain/warranty';

let seq = 0;

/** Pick files or drop them here. Emits the chosen files; checks are done by the caller. */
@Component({
  selector: 'nx-file-drop',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="nx-card drop" [class.over]="over()" [class.off]="disabled()" [attr.for]="inputId"
      (dragover)="onOver($event)" (dragleave)="over.set(false)" (drop)="onDrop($event)">
      <ion-icon [name]="icon()" aria-hidden="true"></ion-icon>
      <span><b>{{ busy() ? busyLabel() : label() }}</b>
        <span class="nx-muted">{{ hint() || 'PDF, JPG, PNG or WEBP, up to ' + maxMb + ' MB each. Drop files here or tap to choose.' }}</span></span>
      <input [id]="inputId" type="file" hidden [attr.accept]="accept" [multiple]="multiple()" [disabled]="disabled() || busy()" (change)="onPick($event)" />
    </label>
  `,
  styles: `
    .drop { display: flex; gap: 14px; align-items: center; cursor: pointer; border: 1.5px dashed color-mix(in srgb, var(--nx-primary) 45%, transparent); box-shadow: none; transition: background .15s, border-color .15s; }
    .drop.over { background: var(--nx-primary-soft); border-color: var(--nx-primary); }
    .drop.off { opacity: .55; cursor: not-allowed; }
    .drop ion-icon { font-size: 32px; color: var(--nx-primary); flex: none; }
    .drop span { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .drop .nx-muted { font-size: 12px; }
  `,
})
export class FileDropComponent {
  readonly label = input('Upload documents');
  readonly busyLabel = input('Uploading…');
  readonly hint = input('');
  readonly icon = input('cloud-upload-outline');
  readonly multiple = input(true);
  readonly disabled = input(false);
  readonly busy = input(false);
  readonly files = output<File[]>();
  readonly over = signal(false);
  readonly accept = ALLOWED_TYPES.join(',');
  readonly maxMb = MAX_FILE_MB;
  readonly inputId = `nx-drop-${++seq}`;

  onOver(ev: DragEvent): void {
    ev.preventDefault();
    if (!this.disabled() && !this.busy()) this.over.set(true);
  }

  onDrop(ev: DragEvent): void {
    ev.preventDefault();
    this.over.set(false);
    if (this.disabled() || this.busy()) return;
    const list = Array.from(ev.dataTransfer?.files ?? []);
    if (list.length) this.files.emit(this.multiple() ? list : list.slice(0, 1));
  }

  onPick(ev: Event): void {
    const el = ev.target as HTMLInputElement;
    const list = Array.from(el.files ?? []);
    el.value = '';
    if (list.length) this.files.emit(list);
  }
}
