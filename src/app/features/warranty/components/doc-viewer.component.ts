import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { IonIcon } from '@ionic/angular';
import { StoredDocument } from '../../../shared/models/domain';

/**
 * Full-screen preview of a private file through a short-lived signed link: images inline,
 * PDFs in the browser's built-in viewer. The link expires after 60 seconds.
 */
@Component({
  selector: 'nx-doc-viewer',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ov" role="dialog" aria-modal="true" [attr.aria-label]="'Preview of ' + doc().file_name" (keydown.escape)="closed.emit()">
      <header>
        <span class="nm">{{ doc().file_name }}</span>
        <button class="nx-icon-btn" type="button" (click)="download.emit()" aria-label="Download"><ion-icon name="download-outline"></ion-icon></button>
        <button class="nx-icon-btn" type="button" (click)="closed.emit()" aria-label="Close preview"><ion-icon name="close"></ion-icon></button>
      </header>
      <div class="body">
        @if (isPdf()) {
          <iframe [src]="safe()" title="PDF preview"></iframe>
        } @else {
          <img [src]="url()" [alt]="doc().file_name" />
        }
      </div>
    </div>
  `,
  styles: `
    .ov { position: fixed; inset: 0; z-index: 1000; background: rgba(12, 10, 30, .92); display: flex; flex-direction: column; padding-top: env(safe-area-inset-top, 0px); }
    header { display: flex; align-items: center; gap: 8px; padding: 10px 12px; color: #fff; }
    header .nm { flex: 1; min-width: 0; font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    header .nx-icon-btn { background: rgba(255,255,255,.12); color: #fff; }
    .body { flex: 1; min-height: 0; display: grid; place-items: center; padding: 0 12px 12px; }
    img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 10px; background: #fff; }
    iframe { width: 100%; height: 100%; border: 0; border-radius: 10px; background: #fff; }
  `,
})
export class DocViewerComponent {
  private readonly sanitizer = inject(DomSanitizer);
  readonly doc = input.required<StoredDocument>();
  readonly url = input.required<string>();
  readonly closed = output<void>();
  readonly download = output<void>();
  readonly isPdf = computed(() => this.doc().mime_type === 'application/pdf');
  // Only Supabase signed URLs (or in-memory blob URLs in development) reach here.
  readonly safe = computed(() => this.sanitizer.bypassSecurityTrustResourceUrl(this.url()));
}
