import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { PasswordVaultService } from '../../core/security/password-vault.service';
import { ToastService } from '../../core/ui/toast.service';
import { parseLogins } from '../../shared/domain/password-import';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

/** Paste a list of logins (from a spreadsheet or notes), check the preview, save them all. */
@Component({
  selector: 'nx-password-import',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Import passwords" fallback="/settings/passwords" />
      <main class="nx-page">
        <section class="nx-card nx-form">
          <p class="nx-muted small">Paste one login per line: <b>Name · Login ID · Password</b>, separated by tabs (copied from a spreadsheet), "|" or two spaces. A header row is skipped. Nothing leaves this phone.</p>
          <textarea rows="8" [value]="text()" (input)="text.set($any($event.target).value)" placeholder="Gmail&#9;&#9;me@gmail.com&#9;mypassword" aria-label="Logins to import" autocapitalize="off" spellcheck="false"></textarea>
        </section>

        @if (rows().length) {
          <div class="head">
            <h2>{{ rows().length }} login{{ rows().length === 1 ? '' : 's' }} found</h2>
            <button type="button" class="link" (click)="show.set(!show())">{{ show() ? 'Hide' : 'Show' }} passwords</button>
          </div>
          <ul class="nx-card list">
            @for (r of rows(); track $index) {
              <li>
                <b>{{ r.title }}</b>
                <span class="nx-muted">{{ r.username || '—' }}</span>
                <span class="pw" [class.none]="!r.password">{{ r.password ? (show() ? r.password : '••••••') : 'no password' }}</span>
              </li>
            }
          </ul>
          <button class="nx-btn" type="button" (click)="save()" [disabled]="busy()"><ion-icon name="lock-closed-outline"></ion-icon> {{ busy() ? 'Saving…' : 'Save ' + rows().length + ' to vault' }}</button>
          <p class="nx-muted small">After saving, delete the original list from your notes, chats and e-mail.</p>
        }
      </main>
    </ion-content>
  `,
  styles: `
    textarea { width: 100%; font: 400 13px ui-monospace, monospace; resize: vertical; }
    .small { font-size: 12px; margin: 8px 0; }
    .head { display: flex; justify-content: space-between; align-items: center; margin: 16px 0 8px; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .link { background: none; border: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .list { list-style: none; margin: 0 0 14px; padding: 4px 14px; }
    .list li { display: grid; grid-template-columns: 1fr; padding: 8px 0; border-bottom: 1px solid var(--nx-line); font-size: 13px; overflow-wrap: anywhere; }
    .list li:last-child { border-bottom: 0; }
    .pw { font-family: ui-monospace, monospace; }
    .pw.none { color: var(--nx-warning, var(--nx-muted)); font-family: inherit; font-style: italic; }
  `,
})
export class PasswordImportPage {
  private readonly svc = inject(PasswordVaultService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly text = signal('');
  readonly show = signal(false);
  readonly busy = signal(false);
  readonly rows = computed(() => parseLogins(this.text()));

  async save(): Promise<void> {
    if (this.busy() || !this.rows().length) return;
    this.busy.set(true);
    try {
      const n = await this.svc.saveMany(this.rows().map((r) => ({ ...r, notes: '' })));
      this.text.set('');
      await this.toast.show(`${n} login${n === 1 ? '' : 's'} saved to the vault.`, 'success');
      await this.nav.navigateBack('/settings/passwords');
    } catch (e) {
      await this.toast.show(e instanceof Error ? e.message : 'Could not save.', 'error');
    } finally {
      this.busy.set(false);
    }
  }
}
