import { ChangeDetectionStrategy, Component, inject, input, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { PasswordVaultService } from '../../core/security/password-vault.service';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

/** Add (`/settings/passwords/new`) or edit (`/settings/passwords/:id/edit`) one login. */
@Component({
  selector: 'nx-password-form',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Edit password' : 'Add password'" fallback="/settings/passwords" />
      <main class="nx-page">
        @if (locked()) {
          <section class="nx-card nx-form">
            <p class="nx-muted">Verify with your fingerprint or screen lock to edit this login.</p>
            <button class="nx-btn" type="button" (click)="unlockAndLoad()"><ion-icon name="finger-print"></ion-icon> Unlock</button>
          </section>
        } @else {
          <form class="nx-card nx-form" (submit)="$event.preventDefault(); save()" novalidate>
            <div class="nx-field"><label for="pf-title">Name</label>
              <input id="pf-title" [value]="title()" (input)="title.set($any($event.target).value)" placeholder="Gmail, Income Tax, GitHub…" maxlength="80" autocomplete="off" />
              @if (tried() && !title().trim()) { <span class="err">Enter a name.</span> }</div>
            <div class="nx-field"><label for="pf-user">Login ID / e-mail / phone</label>
              <input id="pf-user" [value]="username()" (input)="username.set($any($event.target).value)" maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false" /></div>
            <div class="nx-field"><label for="pf-pw">Password</label>
              <div class="pw">
                <input id="pf-pw" [type]="show() ? 'text' : 'password'" [value]="password()" (input)="password.set($any($event.target).value)" maxlength="500" autocomplete="off" autocapitalize="off" spellcheck="false" />
                <button type="button" class="nx-icon-btn" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide password' : 'Show password'"><ion-icon [name]="show() ? 'eye-off-outline' : 'eye-outline'"></ion-icon></button>
              </div></div>
            <div class="nx-field"><label for="pf-notes">Notes (optional)</label>
              <textarea id="pf-notes" rows="3" [value]="notes()" (input)="notes.set($any($event.target).value)" maxlength="1000" placeholder="Security question, PIN hint, URL…"></textarea></div>
            <p class="nx-muted small"><ion-icon name="lock-closed-outline"></ion-icon> Encrypted on this phone only. Never uploaded.</p>
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save password' }}</button>
          </form>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .pw { display: flex; gap: 6px; align-items: center; }
    .pw input { flex: 1; min-width: 0; }
    .err { color: var(--nx-danger); font-size: 12px; }
    .small { font-size: 12px; margin: 0; display: flex; gap: 6px; align-items: center; }
    textarea { resize: vertical; }
  `,
})
export class PasswordFormPage implements OnInit {
  private readonly svc = inject(PasswordVaultService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  /** Present when editing. */
  readonly id = input<string>();

  readonly title = signal('');
  readonly username = signal('');
  readonly password = signal('');
  readonly notes = signal('');
  readonly show = signal(false);
  readonly tried = signal(false);
  readonly busy = signal(false);
  readonly locked = signal(false);

  async ngOnInit(): Promise<void> {
    if (this.id()) await this.unlockAndLoad();
  }

  async unlockAndLoad(): Promise<void> {
    const id = this.id()!;
    const entry = (await this.svc.load()).find((e) => e.id === id);
    if (!entry) {
      await this.toast.show('Login not found.', 'error');
      await this.nav.navigateBack('/settings/passwords');
      return;
    }
    const s = await this.svc.reveal(id, `Edit ${entry.title}`);
    if (!s) return this.locked.set(true);
    this.locked.set(false);
    this.title.set(entry.title);
    this.username.set(entry.username);
    this.password.set(s.password);
    this.notes.set(s.notes);
  }

  async save(): Promise<void> {
    this.tried.set(true);
    if (!this.title().trim() || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.save({ title: this.title(), username: this.username(), password: this.password(), notes: this.notes() }, this.id());
      await this.toast.show(this.id() ? 'Saved.' : 'Password saved.', 'success');
      await this.nav.navigateBack('/settings/passwords');
    } catch (e) {
      await this.toast.show(e instanceof Error ? e.message : 'Could not save.', 'error');
    } finally {
      this.busy.set(false);
    }
  }
}
