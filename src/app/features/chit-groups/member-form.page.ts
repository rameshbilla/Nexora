import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { normalizePhone, normalizeUsername } from '../../core/auth/identifier';
import { suggestUsername } from '../../shared/domain/customer-invite';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { CustomersService } from '../customers/customers.service';
import { ChitScreen } from './chit-ui';

const EMPTY = { full_name: '', mobile: '', email: '', address: '', member_no: '', member_code: '', joined_on: '', nominee_name: '', nominee_relation: '', nominee_mobile: '', notes: '', username: '' };

@Component({
  selector: 'nx-chit-member-form',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <nx-back-header [title]="mid() ? 'Edit member' : 'Add member'" [fallback]="'/chit-groups/' + id() + '?tab=members'" />
      <main class="nx-page">
        @let v = f();
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          <div class="nx-field"><label for="m-name">Full name</label><input id="m-name" maxlength="80" autocomplete="off" [value]="v.full_name" (input)="put('full_name', $event)" /></div>
          <div class="nx-field"><label for="m-mob">Mobile number</label><input id="m-mob" type="tel" inputmode="tel" maxlength="20" autocomplete="off" [value]="v.mobile" (input)="put('mobile', $event)" /></div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="m-no">Member number</label><input id="m-no" type="number" min="1" inputmode="numeric" placeholder="Next free" [disabled]="started()" [value]="v.member_no" (input)="put('member_no', $event)" /></div>
            <div class="nx-field"><label for="m-code">Member ID</label><input id="m-code" maxlength="20" placeholder="Automatic" autocomplete="off" [value]="v.member_code" (input)="put('member_code', $event)" /></div>
            <div class="nx-field"><label for="m-join">Joined on</label><input id="m-join" type="date" [disabled]="started()" [value]="v.joined_on" (input)="put('joined_on', $event)" /></div>
            <div class="nx-field"><label for="m-mail">Email (optional)</label><input id="m-mail" type="email" maxlength="160" autocomplete="off" [value]="v.email" (input)="put('email', $event)" /></div>
          </div>
          <div class="nx-field"><label for="m-addr">Address (optional)</label><textarea id="m-addr" rows="2" maxlength="400" [value]="v.address" (input)="put('address', $event)"></textarea></div>
          <section class="nx-card stack"><h2>Nominee</h2>
            <div class="nx-field"><label for="m-nom">Name</label><input id="m-nom" maxlength="80" [value]="v.nominee_name" (input)="put('nominee_name', $event)" /></div>
            <div class="nx-grid-2"><div class="nx-field"><label for="m-rel">Relation</label><input id="m-rel" maxlength="40" [value]="v.nominee_relation" (input)="put('nominee_relation', $event)" /></div>
              <div class="nx-field"><label for="m-nmob">Mobile</label><input id="m-nmob" type="tel" maxlength="20" [value]="v.nominee_mobile" (input)="put('nominee_mobile', $event)" /></div></div>
          </section>
          <div class="nx-field"><label for="m-note">Notes for yourself (optional)</label><textarea id="m-note" rows="2" maxlength="1000" [value]="v.notes" (input)="put('notes', $event)"></textarea></div>
          @if (!mid()) {
            <section class="nx-card stack"><h2>Create customer login?</h2>
              <div class="nx-segment" role="radiogroup" aria-label="Create customer login">
                <button type="button" role="radio" [class.active]="!login()" [attr.aria-checked]="!login()" (click)="login.set(false)">No</button>
                <button type="button" role="radio" [class.active]="login()" [attr.aria-checked]="login()" (click)="login.set(true)">Yes</button>
              </div>
              @if (login()) {
                @if (known(); as k) { <p class="hint">{{ k.full_name }} already has this mobile number. The group is added to their login ({{ k.username }}), so they keep one account.</p> }
                @else {
                  <div class="nx-field"><label for="m-user">Username</label><input id="m-user" maxlength="30" autocapitalize="none" autocomplete="off" spellcheck="false" [value]="v.username || suggested()" (input)="put('username', $event)" /></div>
                  <p class="hint">You then send a one-time link. The member chooses their own password. You never see it.</p>
                }
              }
            </section>
          }
          @if (error(); as e) { <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ e }}</span></div> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : mid() ? 'Save changes' : 'Add member' }}</button>
        </form>
      </main>
    </ion-content>
  `,
})
export class ChitMemberFormPage extends ChitScreen {
  private readonly customers = inject(CustomersService);
  readonly id = input('');
  readonly mid = input<string>();
  readonly f = signal({ ...EMPTY, joined_on: this.today });
  readonly login = signal(false);
  readonly group = computed(() => this.svc.group(this.id()));
  readonly started = computed(() => !!this.group() && this.group()!.status !== 'draft');
  readonly known = computed(() => { const m = normalizePhone(this.f().mobile); return m ? this.customers.customers().find((c) => c.mobile === m && c.status !== 'deactivated') : undefined; });
  readonly suggested = computed(() => { const n = this.f().full_name.trim(); return n ? suggestUsername(n, new Set(this.customers.customers().map((c) => c.username))) : ''; });
  private filled = false;
  /** Set once the member exists, so trying the login again does not add them twice. */
  private saved = '';

  constructor() {
    super();
    void this.customers.load();
    effect(() => {
      const m = this.mid() ? this.group()?.members.find((x) => x.id === this.mid()) : undefined;
      if (!m || this.filled) return;
      this.filled = true;
      untracked(() => this.f.set({ ...EMPTY, full_name: m.full_name, mobile: m.mobile, email: m.email, address: m.address, member_no: String(m.member_no), member_code: m.member_code, joined_on: m.joined_on, nominee_name: m.nominee_name, nominee_relation: m.nominee_relation, nominee_mobile: m.nominee_mobile, notes: m.notes }));
    });
  }

  put(k: keyof typeof EMPTY, ev: Event): void {
    this.f.update((v) => ({ ...v, [k]: this.val(ev) }));
  }

  async save(): Promise<void> {
    const { username, ...v } = this.f();
    const mobile = v.mobile.trim() ? normalizePhone(v.mobile) : '';
    const user = normalizeUsername(username || this.suggested());
    if (!v.full_name.trim()) return this.error.set('Enter the member’s name.');
    if (mobile === null) return this.error.set('Enter a valid mobile number.');
    if (this.login() && !mobile) return this.error.set('A login needs the member’s mobile number.');
    if (this.login() && !this.known() && !user) return this.error.set('The username needs 3 to 30 letters, numbers, dots or underscores.');
    const id = this.mid() ?? this.saved;
    const ok = await this.act(async () => {
      this.saved = await this.svc.saveMember({ ...v, mobile, ...(id ? { id } : { group_id: this.id() }) });
      if (this.login()) await this.svc.createLogin(this.saved, user ?? '');
    }, this.mid() ? 'Member saved' : 'Member added');
    if (!ok) return;
    if (this.mid() || !this.login()) await this.back(`/chit-groups/${this.id()}?tab=members`);
    else await this.nav.navigateForward(['/chit-groups', this.id(), 'members', this.saved], { replaceUrl: true });
  }
}
