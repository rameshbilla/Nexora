import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { Contacts, contactsAvailable, DeviceContact } from '../../../core/native/contacts';
import { ToastService } from '../../../core/ui/toast.service';
import { TripRole } from '../../../shared/models/trips';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { TripStore } from '../state/trip.store';
import { tripErrorMessage } from '../ui/errors';

type Mode = 'manual' | 'contacts';

@Component({
  selector: 'nx-member-form',
  imports: [IonContent, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="mid() ? 'Edit member' : 'Add people'" [fallback]="'/trips/' + id() + '/members'" />
      <main class="nx-page">
        @if (!mid() && canContacts) {
          <div class="nx-segment" role="tablist" aria-label="How to add">
            <button type="button" role="tab" [class.active]="mode() === 'manual'" [attr.aria-selected]="mode() === 'manual'" (click)="mode.set('manual')">Type a name</button>
            <button type="button" role="tab" [class.active]="mode() === 'contacts'" [attr.aria-selected]="mode() === 'contacts'" (click)="openContacts()">From contacts</button>
          </div>
        }

        @if (mode() === 'manual') {
          <form class="nx-card nx-form" (submit)="$event.preventDefault(); saveManual()" novalidate>
            <div class="nx-field"><label for="mf-name">Name</label><input id="mf-name" [value]="name()" (input)="name.set($any($event.target).value)" maxlength="60" autocomplete="off" />
              @if (tried() && !name().trim()) { <span class="err">Enter a name.</span> }</div>
            <div class="nx-field"><label for="mf-phone">Mobile number (optional)</label><input id="mf-phone" type="tel" [value]="phone()" (input)="phone.set($any($event.target).value)" maxlength="20" /></div>
            <div class="nx-field"><label for="mf-email">Email (optional)</label><input id="mf-email" type="email" [value]="email()" (input)="email.set($any($event.target).value)" maxlength="200" autocapitalize="off" />
              @if (email() && !emailOk()) { <span class="err">Enter a valid email.</span> }</div>

            @if (!mid() || member()?.status === 'invited') {
              <fieldset class="type"><legend>Member type</legend>
                <label><input type="radio" name="mt" [checked]="!invite()" (change)="invite.set(false)" /> <span><b>Guest</b><small class="nx-muted">Doesn't use Nexora. You record their expenses and payments.</small></span></label>
                <label><input type="radio" name="mt" [checked]="invite()" (change)="invite.set(true)" [disabled]="!!mid()" /> <span><b>Invite to Nexora</b><small class="nx-muted">They get the trip in their own app once they sign in with this email.</small></span></label>
              </fieldset>
            }
            <div class="nx-field"><label for="mf-role">Role</label>
              <select id="mf-role" (change)="role.set($any($event.target).value)">
                @if (invite() || member()?.user_id) { <option value="admin" [selected]="role() === 'admin'">Trip admin: can edit trip and members</option> }
                <option value="member" [selected]="role() === 'member'">Member: can add expenses</option>
                <option value="guest" [selected]="role() === 'guest'">Guest: included in splits, view only</option>
              </select></div>
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : mid() ? 'Save' : invite() ? 'Add and invite' : 'Add to trip' }}</button>
            @if (!mid() && added() > 0) { <button class="nx-btn ghost" type="button" (click)="done()">Done ({{ added() }} added)</button> }
          </form>
        } @else {
          <section class="nx-card contacts">
            <div class="nx-field"><input type="search" placeholder="Search contacts" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search contacts" /></div>
            @if (loadingContacts()) { <p class="nx-muted">Loading contacts…</p> }
            @if (contactsDenied()) {
              <p class="nx-muted">Contacts permission was not given. You can type names instead, or allow it in Android Settings → Apps → Nexora → Permissions.</p>
            }
            <ul class="clist">
              @for (c of shown(); track c.id) {
                <li><label><input type="checkbox" [checked]="picked().has(c.id)" (change)="togglePick(c.id)" />
                  <span><b>{{ c.name }}</b><small class="nx-muted">{{ c.phones[0] ?? c.emails[0] ?? '' }}</small></span></label></li>
              } @empty { @if (!loadingContacts() && !contactsDenied()) { <li class="nx-muted">No contacts found.</li> } }
            </ul>
            <p class="nx-muted small">Only the people you select are saved to the trip (name and one number or email). Your address book is never uploaded.</p>
            <button class="nx-btn" type="button" (click)="addPicked()" [disabled]="busy() || !picked().size">Add {{ picked().size || '' }} {{ picked().size === 1 ? 'person' : 'people' }} as guests</button>
          </section>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .type { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
    .type legend { font-size: 13px; font-weight: 500; margin-bottom: 6px; padding: 0; }
    .type label { display: flex; gap: 10px; align-items: flex-start; border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 10px; cursor: pointer; }
    .type input { margin-top: 3px; accent-color: var(--nx-primary); }
    .type span { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .type small { font-size: 12px; }
    .err { color: var(--nx-danger); font-size: 12.5px; }
    .contacts { display: flex; flex-direction: column; gap: 10px; }
    .clist { list-style: none; margin: 0; padding: 0; max-height: 52vh; overflow: auto; display: flex; flex-direction: column; }
    .clist li { border-bottom: 1px solid var(--nx-line); }
    .clist label { display: flex; gap: 12px; align-items: center; padding: 10px 2px; cursor: pointer; }
    .clist input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .clist span { display: flex; flex-direction: column; font-size: 14px; }
    .clist small { font-size: 12px; }
    .small { font-size: 12px; margin: 0; }
  `,
})
export class MemberFormPage implements OnInit {
  readonly s = inject(TripStore);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  /** Present when editing. */
  readonly mid = input<string>();
  readonly canContacts = contactsAvailable();

  readonly mode = signal<Mode>('manual');
  readonly name = signal('');
  readonly phone = signal('');
  readonly email = signal('');
  readonly invite = signal(false);
  readonly role = signal<TripRole>('guest');
  readonly tried = signal(false);
  readonly busy = signal(false);
  readonly added = signal(0);

  readonly contacts = signal<DeviceContact[]>([]);
  readonly loadingContacts = signal(false);
  readonly contactsDenied = signal(false);
  readonly query = signal('');
  readonly picked = signal<Set<string>>(new Set());

  readonly member = computed(() => (this.mid() ? this.s.member(this.mid()) : undefined));
  readonly emailOk = computed(() => !this.email() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email().trim()));
  readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return (q ? this.contacts().filter((c) => `${c.name} ${c.phones.join(' ')} ${c.emails.join(' ')}`.toLowerCase().includes(q)) : this.contacts()).slice(0, 300);
  });

  async ngOnInit(): Promise<void> {
    await this.s.open(this.id());
    const m = this.member();
    if (m) {
      this.name.set(m.display_name);
      this.phone.set(m.phone ?? '');
      this.email.set(m.email ?? '');
      this.role.set(m.role);
      this.invite.set(m.status === 'invited');
    }
  }

  async saveManual() {
    this.tried.set(true);
    if (!this.name().trim() || !this.emailOk()) return;
    if (this.invite() && !this.email().trim()) {
      await this.toast.show('Enter their email to invite them.', 'error');
      return;
    }
    this.busy.set(true);
    try {
      const role = this.invite() ? (this.role() === 'guest' ? 'member' : this.role()) : this.mid() ? this.role() : this.role() === 'admin' ? 'member' : this.role();
      await this.s.saveMember({ id: this.mid(), display_name: this.name().trim(), phone: this.phone().trim() || null, email: this.email().trim() || null, role, invite: !this.mid() && this.invite() });
      if (this.mid()) {
        await this.toast.show('Member updated', 'success');
        await this.router.navigate(['/trips', this.id(), 'members', this.mid()], { replaceUrl: true });
        return;
      }
      this.added.update((n) => n + 1);
      await this.toast.show(this.invite() ? `${this.name().trim()} added and invited` : `${this.name().trim()} added`, 'success');
      this.name.set('');
      this.phone.set('');
      this.email.set('');
      this.tried.set(false);
    } catch (e) {
      await this.toast.show(tripErrorMessage(e, 'Could not add this person.'), 'error');
    } finally {
      this.busy.set(false);
    }
  }

  async openContacts() {
    this.mode.set('contacts');
    if (this.contacts().length || this.loadingContacts()) return;
    this.loadingContacts.set(true);
    this.contactsDenied.set(false);
    try {
      let perm = (await Contacts.checkPermissions()).contacts;
      if (perm !== 'granted') perm = (await Contacts.requestPermissions()).contacts;
      if (perm !== 'granted') {
        this.contactsDenied.set(true);
        return;
      }
      this.contacts.set((await Contacts.list({ limit: 3000 })).contacts);
    } catch {
      this.contactsDenied.set(true);
    } finally {
      this.loadingContacts.set(false);
    }
  }

  togglePick(id: string) {
    this.picked.update((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }

  async addPicked() {
    this.busy.set(true);
    let ok = 0;
    try {
      for (const c of this.contacts().filter((x) => this.picked().has(x.id))) {
        await this.s.saveMember({ display_name: c.name.slice(0, 60), phone: c.phones[0] ?? null, email: c.emails[0] ?? null, role: 'guest' });
        ok++;
      }
      await this.toast.show(`${ok} ${ok === 1 ? 'person' : 'people'} added`, 'success');
      await this.router.navigate(['/trips', this.id(), 'members'], { replaceUrl: true });
    } catch (e) {
      await this.toast.show(`${ok} added. ${tripErrorMessage(e, 'Could not add the rest.')}`, 'error');
    } finally {
      this.busy.set(false);
    }
  }

  done() {
    void this.router.navigate(['/trips', this.id(), 'members'], { replaceUrl: true });
  }
}
