import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { DocumentBucket, StoredDocument } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { ShortDatePipe } from '../../shared/ui/pipes';
import { sha256Hex } from '../policies/policies.service';

const LIMITS: Record<DocumentBucket, { mb: number; types: string[] }> = {
  'policy-documents': { mb: 15, types: ['application/pdf', 'image/jpeg', 'image/png'] },
  'bills-and-receipts': { mb: 10, types: ['application/pdf', 'image/jpeg', 'image/png'] },
  'bank-statements': { mb: 20, types: ['application/pdf', 'text/csv'] },
  'personal-documents': { mb: 15, types: ['application/pdf', 'image/jpeg', 'image/png'] },
};

const LABELS: Record<DocumentBucket, string> = {
  'policy-documents': 'Policies',
  'bills-and-receipts': 'Bills & receipts',
  'bank-statements': 'Bank statements',
  'personal-documents': 'Personal',
};

/** Private document vault. Files go to private Supabase Storage buckets; viewing uses 60-second signed links. */
@Component({
  selector: 'nx-documents',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Documents" fallback="/tabs/profile" />
      <main class="nx-page">
        <div class="nx-segment">
          @for (b of buckets; track b) { <button type="button" [class.active]="bucket() === b" (click)="bucket.set(b)">{{ labels[b] }}</button> }
        </div>
        <label class="nx-card upload" for="doc-file">
          <ion-icon name="cloud-upload-outline"></ion-icon>
          <span><b>{{ uploading() ? 'Uploading…' : 'Upload to ' + labels[bucket()] }}</b><span class="nx-muted">{{ hint() }}</span></span>
          <input id="doc-file" type="file" hidden [attr.accept]="limits[bucket()].types.join(',')" (change)="upload($event)" [disabled]="uploading()" />
        </label>
        <div class="nx-list">
          @for (d of docsIn(); track d.id) {
            <button class="nx-row" type="button" (click)="open(d)">
              <span class="nx-tile" [class]="'nx-tile ' + (d.mime_type === 'application/pdf' ? 'red' : 'blue')"><ion-icon [name]="d.mime_type === 'application/pdf' ? 'document-text-outline' : 'image-outline'"></ion-icon></span>
              <span class="body"><span class="title">{{ d.file_name }}</span><span class="sub">{{ size(d.size_bytes) }} · {{ d.created_at | shortDate }}</span></span>
              <ion-icon name="open-outline" class="nx-muted"></ion-icon>
            </button>
          } @empty {
            <nx-empty-state icon="folder-open-outline" title="No documents here" text="Keep policy schedules, receipts and statements safe in one private place." />
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .upload { display: flex; gap: 14px; align-items: center; cursor: pointer; border: 1.5px dashed color-mix(in srgb, var(--nx-primary) 45%, transparent); box-shadow: none; }
    .upload ion-icon { font-size: 30px; color: var(--nx-primary); }
    .upload span { display: flex; flex-direction: column; font-size: 14px; }
    .upload .nx-muted { font-size: 12px; }
  `,
})
export class DocumentsPage implements OnInit {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  readonly buckets = Object.keys(LABELS) as DocumentBucket[];
  readonly labels = LABELS;
  readonly limits = LIMITS;
  readonly bucket = signal<DocumentBucket>('policy-documents');
  readonly uploading = signal(false);

  ngOnInit(): void {
    void this.store.documents.load();
  }

  docsIn(): StoredDocument[] {
    return this.store.documents.items().filter((d) => d.bucket === this.bucket());
  }

  hint(): string {
    const l = LIMITS[this.bucket()];
    return `${l.types.map((t) => t.split('/')[1].toUpperCase()).join(', ')} up to ${l.mb} MB`;
  }

  size(bytes: number): string {
    return bytes > 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
  }

  async upload(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const uid = this.auth.userId();
    if (!file || !uid) return;
    const b = this.bucket();
    const l = LIMITS[b];
    if (!l.types.includes(file.type)) return void this.toast.show(`This folder accepts ${this.hint()}.`, 'error');
    if (file.size > l.mb * 1_048_576) return void this.toast.show(`Files must be ${l.mb} MB or smaller.`, 'error');
    this.uploading.set(true);
    try {
      const sha = await sha256Hex(file);
      if (this.store.documents.items().some((d) => d.sha256 === sha)) {
        await this.toast.show('You already uploaded this file.', 'info');
        return;
      }
      const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') : 'bin';
      const path = `${uid}/${crypto.randomUUID()}.${ext}`;
      await this.gateway.upload(b, path, file, file.type);
      await this.store.documents.add({ bucket: b, storage_path: path, file_name: file.name.slice(0, 120), mime_type: file.type, size_bytes: file.size, sha256: sha, doc_type: b, extraction_status: 'none' });
      await this.toast.show('Uploaded', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.uploading.set(false);
    }
  }

  async open(d: StoredDocument): Promise<void> {
    try {
      const url = await this.gateway.signedUrl(d.bucket, d.storage_path);
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
