import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { normalizeEmail, normalizePhone, normalizeUsername } from '../../core/auth/identifier';
import { ToastService } from '../../core/ui/toast.service';
import { suggestUsername } from '../../shared/domain/customer-invite';
import { CustomerRole } from '../../shared/domain/portal';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { LendingService } from '../lending/lending.service';
import { RentalsService } from '../rentals/rentals.service';
import { CustomersService } from './customers.service';

/** Add or edit a customer and link them to the tenant record and loans that already exist. */
@Component({
  selector: 'nx-customer-form',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Edit customer' : 'Add customer'" [fallback]="id() ? '/customers/' + id() : '/customers'" />
      <main class="nx-page">
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          <fieldset class="rn-group"><legend>This customer is a</legend>
            <div class="rn-chips wrap" role="group" aria-label="Roles">
              @for (r of roleChoices; track r.key) { <button type="button" [class.on]="roles().includes(r.key)" [attr.aria-pressed]="roles().includes(r.key)" (click)="toggleRole(r.key)">{{ r.label }}</button> }
            </div>
            @if (roles().includes('chit')) { <p class="nx-muted small">Link them to a chit group from the member's page in that group.</p> }
          </fieldset>

          @if (roles().includes('tenant')) {
            <div class="nx-field"><label for="cf-tenant">Tenant record</label>
              <select id="cf-tenant" (change)="pickTenant($any($event.target).value)">
                <option value="" [selected]="!tenantId()">Not linked yet</option>
                @for (t of tenants(); track t.id) { <option [value]="t.id" [selected]="t.id === tenantId()" [disabled]="!!t.takenBy">{{ t.label }}{{ t.takenBy ? ' (has a login: ' + t.takenBy + ')' : '' }}</option> }
              </select></div>
            @for (h of homes(); track h.id) { <p class="linked"><ion-icon name="home-outline" aria-hidden="true"></ion-icon> {{ h.text }}</p> }
            @if (tenantId() && !homes().length) { <p class="nx-muted small">This tenant is not on an agreement yet. The property and unit show here once they are.</p> }
            <a class="link" routerLink="/rentals/tenant/new">+ Add a new tenant record first</a>
          }

          @if (roles().includes('borrower')) {
            <fieldset class="rn-group"><legend>Loans you gave them</legend>
              @for (l of loans(); track l.id) {
                <label class="rn-check"><input type="checkbox" [checked]="loanIds().includes(l.id)" [disabled]="!!l.takenBy" (change)="toggleLoan(l.id)" />
                  <span>{{ l.name }} · {{ l.principal | inr }} · {{ l.start | shortDate }}@if (l.takenBy) { <small class="nx-muted"> linked to {{ l.takenBy }}</small> }</span></label>
              } @empty { <p class="hint">No money lent yet. Add the loan in Lending, then link it here.</p> }
              <a class="link" routerLink="/lending/new">+ Add a loan first</a>
            </fieldset>
          }

          <div class="nx-field"><label for="cf-name">Full name</label><input id="cf-name" maxlength="120" autocomplete="off" [value]="name()" (input)="setName($any($event.target).value)" /></div>
          <div class="nx-field"><label for="cf-mobile">Mobile number</label><input id="cf-mobile" type="tel" inputmode="tel" maxlength="20" autocomplete="off" [value]="mobile()" (input)="mobile.set($any($event.target).value)" /></div>
          <div class="nx-field"><label for="cf-email">Email (optional)</label><input id="cf-email" type="email" maxlength="160" autocomplete="off" [value]="email()" (input)="email.set($any($event.target).value)" /></div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="cf-user">Username</label><input id="cf-user" maxlength="30" autocapitalize="none" autocomplete="off" spellcheck="false" [disabled]="hasLogin()" [value]="username()" (input)="username.set($any($event.target).value); userTyped = true" /></div>
            <div class="nx-field"><label for="cf-code">Customer ID</label><input id="cf-code" maxlength="20" autocomplete="off" placeholder="Automatic" [value]="code()" (input)="code.set($any($event.target).value)" /></div>
          </div>
          @if (hasLogin()) { <p class="nx-muted small">The username cannot change once the account is active.</p> }
          <div class="nx-field"><label for="cf-notes">Notes for yourself (optional)</label><textarea id="cf-notes" rows="2" maxlength="1000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea></div>

          @if (error(); as e) { <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ e }}</span></div> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save and make the login link' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .linked { display: flex; align-items: center; gap: 8px; margin: -4px 0 0; font-size: 13.5px; }
    .linked ion-icon { color: var(--nx-primary); flex: none; }
    .small { font-size: 12.5px; margin: -4px 0 0; }
    .link { color: var(--nx-primary); font: 600 13px var(--nx-font-body); text-decoration: none; }
    textarea { resize: vertical; }
  `,
})
export class CustomerFormPage {
  private readonly svc = inject(CustomersService);
  private readonly rentals = inject(RentalsService);
  private readonly lending = inject(LendingService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);
  readonly id = input<string>();

  readonly roleChoices: { key: CustomerRole; label: string }[] = [{ key: 'tenant', label: 'Tenant' }, { key: 'borrower', label: 'Borrower' }, { key: 'chit', label: 'Chit member' }];
  readonly roles = signal<CustomerRole[]>(['tenant']);
  readonly tenantId = signal('');
  readonly loanIds = signal<string[]>([]);
  readonly name = signal('');
  readonly mobile = signal('');
  readonly email = signal('');
  readonly username = signal('');
  readonly code = signal('');
  readonly notes = signal('');
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly existing = computed(() => (this.id() ? this.svc.byId(this.id()!) : undefined));
  readonly hasLogin = computed(() => !!this.existing()?.has_login);
  protected userTyped = false;
  private filled = false;

  private readonly others = computed(() => this.svc.customers().filter((c) => c.id !== this.id() && c.status !== 'deactivated'));
  readonly tenants = computed(() => this.rentals.tenants().map((t) => ({ id: t.id, label: [t.full_name, t.mobile_number].filter(Boolean).join(' · '), takenBy: this.others().find((c) => c.tenant_id === t.id)?.full_name ?? null })));
  /** The linked tenant's property and unit, from their agreements. */
  readonly homes = computed(() => (this.tenantId() ? this.rentals.tenantHistory(this.tenantId()) : []).map((h) => ({ id: h.link.id, text: `${h.property?.property_name ?? 'Property'}, ${h.unit?.unit_code ?? 'unit'}${h.agreement?.status === 'ended' ? ' (ended)' : ''}` })));
  readonly loans = computed(() => this.lending.items().filter((i) => i.rec.kind === 'lent').map(({ rec }) => ({ id: rec.id, name: rec.person_name, principal: rec.principal, start: rec.start_date, takenBy: this.others().find((c) => c.loan_ids.includes(rec.id))?.full_name ?? null })));

  constructor() {
    void this.rentals.load();
    void this.lending.load();
    if (!this.svc.customers().length) void this.svc.load();
    effect(() => {
      const c = this.existing();
      if (!c || this.filled) return;
      this.filled = this.userTyped = true;
      this.roles.set(c.roles);
      this.tenantId.set(c.tenant_id ?? '');
      this.loanIds.set(c.loan_ids);
      this.name.set(c.full_name);
      this.mobile.set(c.mobile);
      this.email.set(c.email);
      this.username.set(c.username);
      this.code.set(c.customer_code);
      this.notes.set(c.notes);
    });
  }

  toggleRole(r: CustomerRole): void {
    this.roles.update((l) => (l.includes(r) ? l.filter((x) => x !== r) : [...l, r]));
  }

  setName(v: string): void {
    this.name.set(v);
    if (!this.userTyped) this.username.set(v.trim() ? suggestUsername(v, new Set(this.svc.customers().map((c) => c.username))) : '');
  }

  /** Details already saved for the tenant fill the empty boxes. */
  pickTenant(id: string): void {
    this.tenantId.set(id);
    const t = this.rentals.tenants().find((x) => x.id === id);
    if (!t) return;
    if (!this.name().trim()) this.setName(t.full_name);
    if (!this.mobile().trim()) this.mobile.set(t.mobile_number);
    if (!this.email().trim()) this.email.set(t.email);
  }

  toggleLoan(id: string): void {
    const on = !this.loanIds().includes(id);
    this.loanIds.update((l) => (on ? [...l, id] : l.filter((x) => x !== id)));
    const rec = this.lending.items().find((i) => i.rec.id === id)?.rec;
    if (!on || !rec) return;
    if (!this.name().trim()) this.setName(rec.person_name);
    if (!this.mobile().trim() && rec.mobile) this.mobile.set(rec.mobile);
  }

  async save(): Promise<void> {
    if (this.busy()) return;
    const mobile = normalizePhone(this.mobile());
    const username = normalizeUsername(this.username());
    const email = this.email().trim() ? normalizeEmail(this.email()) : '';
    if (!this.name().trim()) return this.error.set('Enter the customer’s name.');
    if (!mobile) return this.error.set('Enter a valid mobile number.');
    if (email === null) return this.error.set('Check the email address.');
    if (!username) return this.error.set('The username needs 3 to 30 letters, numbers, dots or underscores.');
    if (!this.roles().length) return this.error.set('Choose at least one: tenant, borrower or chit member.');
    this.error.set(null);
    this.busy.set(true);
    try {
      const roles = this.roles();
      const id = await this.svc.save({
        ...(this.id() ? { id: this.id()! } : {}), full_name: this.name().trim(), mobile, email, username, customer_code: this.code().trim(), notes: this.notes().trim(),
        roles, tenant_id: roles.includes('tenant') ? this.tenantId() || null : null, loan_ids: roles.includes('borrower') ? this.loanIds() : [],
      });
      await this.toast.show(this.id() ? 'Customer saved' : 'Customer added', 'success');
      if (this.id()) await this.nav.navigateBack(['/customers', id]);
      else await this.nav.navigateForward(['/customers', id], { replaceUrl: true, state: { invite: true } });
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not save. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
