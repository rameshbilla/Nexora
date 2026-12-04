import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { deliverFile } from '../../core/native/file-export';
import { PasswordVaultService } from '../../core/security/password-vault.service';
import { ToastService } from '../../core/ui/toast.service';
import { decryptBackup, encryptBackup, MIN_BACKUP_PASSWORD } from '../../shared/domain/vault-backup';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

/** Encrypted backup of the password vault: save a file protected by a backup password, or restore one. */
@Component({
  selector: 'nx-password-backup',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Backup & restore" fallback="/settings/passwords" />
      <main class="nx-page">
        <p class="nx-banner info"><ion-icon name="information-circle-outline"></ion-icon><span>Passwords live only on this phone. Save a backup file (Google Drive, e-mail to yourself, a pen drive) so a lost phone or reinstall does not lose them.</span></p>

        <section class="nx-card nx-form">
          <h2><ion-icon name="cloud-download-outline"></ion-icon> Save a backup</h2>
          <p class="nx-muted small">The file is encrypted with the backup password you choose now. <b>Without it the file cannot be opened, not even by Nexora.</b> Write it down somewhere safe.</p>
          <div class="nx-field"><label for="bk-pw">Backup password</label>
            <input id="bk-pw" type="password" [value]="pw()" (input)="pw.set($any($event.target).value)" autocomplete="new-password" /></div>
          <div class="nx-field"><label for="bk-pw2">Repeat backup password</label>
            <input id="bk-pw2" type="password" [value]="pw2()" (input)="pw2.set($any($event.target).value)" autocomplete="new-password" />
            @if (pw2() && pw() !== pw2()) { <span class="err">Passwords do not match.</span> }
            @else if (pw() && pw().length < min) { <span class="err">At least {{ min }} characters.</span> }</div>
          <button class="nx-btn" type="button" (click)="save()" [disabled]="busy() || pw().length < min || pw() !== pw2()"><ion-icon name="lock-closed-outline"></ion-icon> {{ busy() === 'save' ? 'Encrypting…' : 'Save backup file' }}</button>
        </section>

        <section class="nx-card nx-form">
          <h2><ion-icon name="cloud-upload-outline"></ion-icon> Restore from a backup</h2>
          <p class="nx-muted small">Logins already saved here (same name and login ID) are skipped.</p>
          <div class="nx-field"><label for="bk-file">Backup file (.nxvault)</label>
            <input id="bk-file" type="file" accept=".nxvault,application/json,application/octet-stream,*/*" (change)="pick($event)" /></div>
          <div class="nx-field"><label for="bk-rpw">Backup password</label>
            <input id="bk-rpw" type="password" [value]="rpw()" (input)="rpw.set($any($event.target).value)" autocomplete="off" /></div>
          <button class="nx-btn outline" type="button" (click)="restore()" [disabled]="busy() || !fileText() || !rpw()">{{ busy() === 'restore' ? 'Decrypting…' : 'Restore passwords' }}</button>
        </section>
      </main>
    </ion-content>
  `,
  styles: `
    h2 { font: 600 15px var(--nx-font-display); margin: 0; display: flex; gap: 6px; align-items: center; }
    .small { font-size: 12.5px; margin: 0; }
    .err { color: var(--nx-danger); font-size: 12px; }
    .nx-banner { margin-bottom: 12px; }
    section { margin-bottom: 14px; }
  `,
})
export class PasswordBackupPage {
  private readonly vault = inject(PasswordVaultService);
  private readonly toast = inject(ToastService);
  readonly min = MIN_BACKUP_PASSWORD;
  readonly pw = signal('');
  readonly pw2 = signal('');
  readonly rpw = signal('');
  readonly fileText = signal('');
  readonly busy = signal<'save' | 'restore' | null>(null);

  async save(): Promise<void> {
    this.busy.set('save');
    try {
      const all = await this.vault.exportAll();
      if (!all) return void (await this.toast.show('Verification needed to back up passwords.', 'error'));
      if (!all.length) return void (await this.toast.show('No passwords saved yet.', 'info'));
      const text = await encryptBackup(all, this.pw());
      const day = new Date().toISOString().slice(0, 10);
      await deliverFile(new Blob([text], { type: 'application/octet-stream' }), `nexora-passwords-${day}.nxvault`, 'application/octet-stream');
      this.pw.set('');
      this.pw2.set('');
      await this.toast.show(`${all.length} logins backed up. Keep the file and the backup password safe.`, 'success');
    } catch (e) {
      await this.toast.show(e instanceof Error ? e.message : 'Could not create the backup.', 'error');
    } finally {
      this.busy.set(null);
    }
  }

  async pick(ev: Event): Promise<void> {
    const f = (ev.target as HTMLInputElement).files?.[0];
    this.fileText.set(f ? await f.text() : '');
  }

  async restore(): Promise<void> {
    this.busy.set('restore');
    try {
      const logins = await decryptBackup(this.fileText(), this.rpw());
      const have = new Set((await this.vault.load()).map((e) => `${e.title}\u0000${e.username}`.toLowerCase()));
      const fresh = logins.filter((l) => !have.has(`${l.title.trim()}\u0000${l.username.trim()}`.toLowerCase()));
      const n = fresh.length ? await this.vault.saveMany(fresh) : 0;
      this.rpw.set('');
      await this.toast.show(`${n} logins restored${logins.length - n ? `, ${logins.length - n} already here` : ''}.`, 'success');
    } catch (e) {
      await this.toast.show(e instanceof Error ? e.message : 'Could not restore.', 'error');
    } finally {
      this.busy.set(null);
    }
  }
}
