import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { VaultCategory } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { VaultService } from '../vault.service';

const FOLDER_ICONS = ['folder-outline', 'briefcase-outline', 'medkit-outline', 'home-outline', 'school-outline', 'car-outline', 'heart-outline', 'airplane-outline', 'cash-outline', 'star-outline'];

/** Custom folders, tags, file checks and how the vault stores things. */
@Component({
  selector: 'nx-vault-settings',
  imports: [IonContent, IonIcon, FormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Vault settings" fallback="/vault" />
      <main class="nx-page">
        <section>
          <h2 class="nx-section-title">Your folders</h2>
          <div class="nx-card">
            @for (c of svc.categories(); track c.id) {
              <div class="line">
                <ion-icon [name]="c.icon || 'folder-outline'"></ion-icon>
                @if (editing() === c.id) {
                  <input [(ngModel)]="editName" maxlength="40" aria-label="Folder name" (keyup.enter)="rename(c)" />
                  <button class="nx-icon-btn" type="button" (click)="rename(c)" aria-label="Save name"><ion-icon name="checkmark"></ion-icon></button>
                } @else {
                  <span class="grow">{{ c.name }}</span>
                  <button class="nx-icon-btn" type="button" (click)="startEdit(c)" aria-label="Rename folder"><ion-icon name="create-outline"></ion-icon></button>
                  @if (confirmId() === c.id) {
                    <button class="nx-icon-btn danger" type="button" (click)="deleteFolder(c)" aria-label="Confirm delete folder"><ion-icon name="checkmark"></ion-icon></button>
                    <button class="nx-icon-btn" type="button" (click)="confirmId.set(null)" aria-label="Cancel"><ion-icon name="close"></ion-icon></button>
                  } @else {
                    <button class="nx-icon-btn" type="button" (click)="confirmId.set(c.id)" aria-label="Delete folder"><ion-icon name="trash-outline"></ion-icon></button>
                  }
                }
              </div>
            } @empty {
              <p class="nx-muted">No folders yet. Folders group documents that don't fit the built-in categories.</p>
            }
            <div class="add">
              <label class="nx-muted small" for="vf-name">New folder: pick an icon, then type a name</label>
              <div class="icons" role="radiogroup" aria-label="Folder icon">
                @for (i of icons; track i) {
                  <button type="button" role="radio" [attr.aria-checked]="newIcon() === i" [class.on]="newIcon() === i" (click)="newIcon.set(i)" [attr.aria-label]="i.replace('-outline', '').replace('-', ' ')"><ion-icon [name]="i"></ion-icon></button>
                }
              </div>
              <div class="row"><input id="vf-name" [(ngModel)]="newName" maxlength="40" placeholder="New folder name" aria-label="New folder name" (keyup.enter)="addFolder()" /><button class="nx-btn" type="button" (click)="addFolder()" [disabled]="!newName.trim()">Add</button></div>
            </div>
            @if (confirmId()) { <p class="nx-muted small">Deleting a folder keeps its documents; they move back to their category.</p> }
          </div>
        </section>

        <section>
          <h2 class="nx-section-title">Tags</h2>
          <div class="nx-card">
            <div class="chips">
              @for (t of svc.tags(); track t.id) {
                <span class="chip">{{ t.name }}<button type="button" (click)="deleteTag(t.id)" [attr.aria-label]="'Delete tag ' + t.name"><ion-icon name="close"></ion-icon></button></span>
              } @empty { <p class="nx-muted">Tags are added from a document's edit screen.</p> }
            </div>
          </div>
        </section>

        @if (svc.native) {
          <section>
            <h2 class="nx-section-title">Files on this phone</h2>
            <div class="nx-card">
              <p class="nx-muted small">Checks that every file linked on this phone can still be opened. Nothing is read or uploaded.</p>
              <button class="nx-btn outline" type="button" (click)="checkAll()" [disabled]="checking()"><ion-icon name="refresh-outline"></ion-icon> {{ checking() ? 'Checking…' : 'Check all files' }}</button>
              @if (checked() !== null) { <p class="small">{{ checked() === 0 ? 'All files are reachable.' : checked() + ' file(s) need attention. Open the document to relink.' }}</p> }
            </div>
          </section>
        }

        <section>
          <h2 class="nx-section-title">How your files are kept</h2>
          <div class="nx-card info">
            <p><ion-icon name="lock-closed-outline"></ion-icon> Nexora never uploads, copies, moves, changes or deletes your files. It stores only a document's details and where the file lives.</p>
            <p><ion-icon name="phone-portrait-outline"></ion-icon> Files on this phone are opened through Android with the access you granted. The file's location stays on this phone only, so other devices will show "on another device".</p>
            <p><ion-icon name="cloud-outline"></ion-icon> Google Drive, OneDrive and Dropbox files are opened through their link or the provider's app. Nexora keeps no sign-in tokens.</p>
            <p><ion-icon name="id-card-outline"></ion-icon> For ID numbers only the last 4 characters are saved. Notifications show only the document type.</p>
            <p><ion-icon name="trash-outline"></ion-icon> Deleting a document in Nexora removes only the record. Your original file stays where it is.</p>
          </div>
        </section>
      </main>
    </ion-content>
  `,
  styles: `
    .line { display: flex; align-items: center; gap: 10px; padding: 6px 0; border-bottom: 1px solid var(--nx-line); }
    .line > ion-icon { font-size: 20px; color: var(--nx-primary); }
    .grow { flex: 1; }
    .danger { color: var(--nx-danger); }
    .add { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
    .icons { display: flex; flex-wrap: wrap; gap: 6px; }
    .icons button { width: 36px; height: 36px; border-radius: 10px; border: 1.5px solid var(--nx-line); background: none; color: var(--nx-muted); font-size: 18px; display: grid; place-items: center; cursor: pointer; }
    .icons button.on { border-color: var(--nx-primary); color: var(--nx-primary); }
    .row { display: flex; gap: 8px; align-items: center; }
    .row input, .line input { flex: 1; min-width: 0; width: 100%; font: 400 15px var(--nx-font-body); color: var(--nx-ink); background: var(--nx-surface); border: 1.5px solid var(--nx-line); border-radius: 14px; padding: 11px 14px; outline: none; }
    .row input:focus, .line input:focus { border-color: var(--nx-primary); }
    .line input { padding: 8px 12px; }
    .row .nx-btn { width: auto; flex: none; height: 46px; padding: 0 20px; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { display: inline-flex; align-items: center; gap: 4px; padding: 4px 6px 4px 10px; border-radius: 999px; background: var(--nx-surface-2, var(--nx-line)); font-size: 13px; }
    .chip button { background: none; border: 0; display: grid; place-items: center; color: var(--nx-muted); cursor: pointer; padding: 2px; }
    .small { font-size: 12.5px; }
    .info p { display: flex; gap: 10px; align-items: flex-start; font-size: 13px; margin: 0 0 10px; }
    .info p:last-child { margin: 0; }
    .info ion-icon { flex: none; font-size: 18px; color: var(--nx-primary); margin-top: 1px; }
  `,
})
export class VaultSettingsPage implements OnInit {
  readonly svc = inject(VaultService);
  private readonly toast = inject(ToastService);
  readonly icons = FOLDER_ICONS;
  readonly newIcon = signal(FOLDER_ICONS[0]);
  readonly editing = signal<string | null>(null);
  readonly confirmId = signal<string | null>(null);
  readonly checking = signal(false);
  readonly checked = signal<number | null>(null);
  newName = '';
  editName = '';

  ngOnInit(): void {
    void this.svc.load();
  }

  async addFolder(): Promise<void> {
    const name = this.newName.trim();
    if (!name) return;
    if (this.svc.categories().some((c) => c.name.toLowerCase() === name.toLowerCase())) return void this.toast.show('A folder with this name exists.', 'error');
    await this.run(() => this.svc.addCategory(name, this.newIcon()), 'Folder added');
    this.newName = '';
  }

  startEdit(c: VaultCategory): void {
    this.editName = c.name;
    this.editing.set(c.id);
  }

  async rename(c: VaultCategory): Promise<void> {
    if (this.editName.trim() && this.editName.trim() !== c.name) await this.run(() => this.svc.renameCategory(c.id, this.editName), 'Renamed');
    this.editing.set(null);
  }

  async deleteFolder(c: VaultCategory): Promise<void> {
    await this.run(() => this.svc.deleteCategory(c.id), 'Folder deleted');
    this.confirmId.set(null);
  }

  deleteTag(id: string): Promise<void> {
    return this.run(() => this.svc.deleteTag(id), 'Tag deleted');
  }

  async checkAll(): Promise<void> {
    this.checking.set(true);
    try {
      this.checked.set(await this.svc.verifyAll(true));
    } finally {
      this.checking.set(false);
    }
  }

  private async run(fn: () => Promise<unknown>, done: string): Promise<void> {
    try {
      await fn();
      await this.toast.show(done, 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
