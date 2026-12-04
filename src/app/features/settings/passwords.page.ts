import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { copySensitive } from '../../core/security/card-vault.service';
import { PasswordEntry, PasswordVaultService } from '../../core/security/password-vault.service';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';

/** How long a revealed password stays on screen. */
const SHOW_MS = 30_000;

/** Saved logins: list, search, reveal / copy (fingerprint), edit and delete. */
@Component({
  selector: 'nx-passwords',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Passwords" fallback="/tabs/profile">
        <a class="nx-icon-btn" routerLink="/settings/passwords/backup" aria-label="Backup and restore"><ion-icon name="cloud-download-outline"></ion-icon></a>
        <a class="nx-icon-btn" routerLink="/settings/passwords/import" aria-label="Import passwords"><ion-icon name="cloud-upload-outline"></ion-icon></a>
        <a class="nx-icon-btn" routerLink="/settings/passwords/new" aria-label="Add password"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        @if (svc.entries().length) {
          <a class="nx-banner warn bk" routerLink="/settings/passwords/backup"><ion-icon name="cloud-download-outline"></ion-icon><span>Saved only on this phone. <b>Save an encrypted backup</b> so you never lose them.</span></a>
          <div class="search">
            <ion-icon name="search-outline" aria-hidden="true"></ion-icon>
            <input type="search" placeholder="Search {{ svc.entries().length }} logins" [value]="q()" (input)="q.set($any($event.target).value)" aria-label="Search passwords" />
          </div>
        }
        @for (e of list(); track e.id) {
          <section class="nx-card row">
            <div class="main">
              <b>{{ e.title }}</b>
              @if (e.username) {
                <button type="button" class="user" (click)="copyUser(e)" aria-label="Copy login ID">{{ e.username }} <ion-icon name="copy-outline"></ion-icon></button>
              }
              <span class="pw" [class.shown]="shown()[e.id] !== undefined">{{ shown()[e.id] ?? '••••••••' }}</span>
            </div>
            <div class="acts">
              <button type="button" class="nx-icon-btn" (click)="toggle(e)" [attr.aria-label]="shown()[e.id] !== undefined ? 'Hide password' : 'Show password'"><ion-icon [name]="shown()[e.id] !== undefined ? 'eye-off-outline' : 'eye-outline'"></ion-icon></button>
              <button type="button" class="nx-icon-btn" (click)="copy(e)" aria-label="Copy password"><ion-icon name="key-outline"></ion-icon></button>
              <a class="nx-icon-btn" [routerLink]="['/settings/passwords', e.id, 'edit']" aria-label="Edit"><ion-icon name="create-outline"></ion-icon></a>
              <button type="button" class="nx-icon-btn" [class.danger]="confirmId() === e.id" (click)="remove(e)" [attr.aria-label]="confirmId() === e.id ? 'Tap again to delete' : 'Delete'"><ion-icon name="trash-outline"></ion-icon></button>
            </div>
            @if (confirmId() === e.id) { <span class="confirm">Tap the bin again to delete {{ e.title }}.</span> }
          </section>
        } @empty {
          @if (q()) {
            <p class="nx-muted">No logins match "{{ q() }}".</p>
          } @else {
            <nx-empty-state icon="key-outline" title="No passwords yet" text="Save your logins here. They are encrypted on this phone, never uploaded, and need your fingerprint to view.">
              <a class="nx-btn sm" routerLink="/settings/passwords/new">Add password</a>
              <a class="nx-btn sm outline" routerLink="/settings/passwords/import">Import a list</a>
            </nx-empty-state>
          }
        }
        <p class="nx-muted note"><ion-icon name="lock-closed-outline"></ion-icon> Encrypted on this phone only (Android Keystore). Never sent to Nexora's servers or the AI service. Not backed up: signing out or uninstalling deletes them. Ask the assistant "Gmail password" to find one quickly.</p>
      </main>
    </ion-content>
  `,
  styles: `
    .bk { text-decoration: none; color: var(--nx-ink); margin-bottom: 12px; }
    .search { display: flex; align-items: center; gap: 8px; background: var(--nx-surface); border: 1.5px solid var(--nx-line); border-radius: 999px; padding: 0 14px; margin-bottom: 12px; }
    .search input { flex: 1; border: 0; background: none; color: var(--nx-ink); padding: 11px 0; font: 400 14.5px var(--nx-font-body); outline: none; min-width: 0; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; padding: 12px 12px 12px 16px; }
    .main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .main b { font: 600 15px var(--nx-font-display); }
    .user { background: none; border: 0; padding: 0; color: var(--nx-muted); font: 400 13px var(--nx-font-body); text-align: left; overflow-wrap: anywhere; cursor: pointer; display: flex; gap: 4px; align-items: center; }
    .pw { font: 500 14px ui-monospace, monospace; color: var(--nx-muted); letter-spacing: .08em; overflow-wrap: anywhere; }
    .pw.shown { color: var(--nx-ink); letter-spacing: normal; }
    .acts { display: flex; gap: 2px; }
    .danger { color: var(--nx-danger); }
    .confirm { width: 100%; font-size: 12px; color: var(--nx-danger); }
    .note { display: flex; gap: 6px; font-size: 12px; margin-top: 16px; }
    .note ion-icon { flex: none; margin-top: 2px; }
  `,
})
export class PasswordsPage implements OnInit, OnDestroy {
  readonly svc = inject(PasswordVaultService);
  private readonly toast = inject(ToastService);
  readonly q = signal('');
  readonly shown = signal<Record<string, string>>({});
  readonly confirmId = signal<string | null>(null);
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  readonly list = computed(() => {
    const q = this.q().trim().toLowerCase();
    const all = this.svc.entries();
    return q ? all.filter((e) => `${e.title} ${e.username}`.toLowerCase().includes(q)) : all;
  });

  ngOnInit(): void {
    void this.svc.load();
  }

  ngOnDestroy(): void {
    this.timers.forEach((t) => clearTimeout(t));
  }

  async toggle(e: PasswordEntry): Promise<void> {
    if (this.shown()[e.id] !== undefined) return this.hide(e.id);
    const s = await this.svc.reveal(e.id, `Show ${e.title} password`);
    if (!s) return void this.toast.show('Verification needed to show passwords.', 'error');
    this.shown.update((m) => ({ ...m, [e.id]: s.password || '(no password saved)' }));
    this.timers.set(e.id, setTimeout(() => this.hide(e.id), SHOW_MS));
  }

  async copy(e: PasswordEntry): Promise<void> {
    const s = await this.svc.reveal(e.id, `Copy ${e.title} password`);
    if (!s) return void this.toast.show('Verification needed to copy passwords.', 'error');
    if (!s.password) return void this.toast.show('No password saved for this login.', 'info');
    await copySensitive(s.password);
    await this.toast.show('Password copied. The clipboard clears in 30 seconds.', 'success');
  }

  async copyUser(e: PasswordEntry): Promise<void> {
    await navigator.clipboard.writeText(e.username);
    await this.toast.show('Login ID copied.', 'success');
  }

  async remove(e: PasswordEntry): Promise<void> {
    if (this.confirmId() !== e.id) return this.confirmId.set(e.id);
    this.confirmId.set(null);
    this.hide(e.id);
    await this.svc.remove(e.id);
    await this.toast.show(`${e.title} deleted.`, 'success');
  }

  private hide(id: string): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.shown.update((m) => {
      const { [id]: _, ...rest } = m;
      return rest;
    });
  }
}
