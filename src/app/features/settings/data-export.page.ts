import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { AccountService } from './account.service';

@Component({
  selector: 'nx-data-export',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Data & Export" fallback="/tabs/profile" />
      <main class="nx-page">
        <section class="nx-card">
          <h2>Download your data</h2>
          <p class="nx-muted">A ZIP file with your transactions, bills, policies, loans, subscriptions, reminders and uploaded documents (JSON and CSV). The download link works for 24 hours. You can request one export per day.</p>
          <button class="nx-btn" type="button" (click)="exportData()" [disabled]="busy()"><ion-icon name="download-outline"></ion-icon> {{ busy() ? 'Preparing…' : 'Request export' }}</button>
          @if (link()) { <a class="nx-btn outline dl" [href]="link()!" target="_blank" rel="noopener">Open download</a> }
          @if (note()) { <p class="nx-muted small">{{ note() }}</p> }
        </section>
        <section class="nx-card">
          <h2>Delete your account</h2>
          <p class="nx-muted">Permanently removes your account and all data from Nexora's servers.</p>
          <a class="nx-btn danger" routerLink="/settings/delete">Delete account</a>
        </section>
      </main>
    </ion-content>
  `,
  styles: `
    h2 { font-family: var(--nx-font-display); font-size: 16px; margin: 0 0 6px; }
    p { margin: 0 0 14px; font-size: 13.5px; }
    .dl { margin-top: 10px; }
    .small { font-size: 12px; margin: 10px 0 0; }
  `,
})
export class DataExportPage {
  private readonly svc = inject(AccountService);
  private readonly toast = inject(ToastService);
  readonly busy = signal(false);
  readonly link = signal<string | null>(null);
  readonly note = signal<string | null>(null);

  async exportData(): Promise<void> {
    this.busy.set(true);
    try {
      const res = await this.svc.requestExport();
      this.link.set(res.url);
      this.note.set(res.message ?? null);
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
