import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { addDays, fromIsoDate, toIsoDate } from '../../../shared/domain/dates';
import { parseRupees } from '../../../shared/domain/money';
import { DEFAULT_REMINDER_DAYS, durationLabel, leftLabel, normalizeReminderDays, STATUS_LABEL, WARRANTY_CATEGORIES, WARRANTY_TYPES } from '../../../shared/domain/warranty';
import { ClaimStatus, WarrantyClaim, WarrantyCoverage } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../../shared/ui/pipes';
import { rupeeAmount } from '../../../shared/validators/validators';
import { WarrantyDocsComponent } from '../components/warranty-docs.component';
import { WarrantyService } from '../warranty.service';

type Tab = 'details' | 'docs' | 'service' | 'claims' | 'reminders';

const CLAIM_STATUS: Record<ClaimStatus, string> = { open: 'Open', in_progress: 'In progress', approved: 'Approved', rejected: 'Rejected', closed: 'Closed' };
const COVER_TYPES: Record<WarrantyCoverage['cover_type'], string> = { extended: 'Extended warranty', amc: 'AMC', protection: 'Protection plan', other: 'Other cover' };

@Component({
  selector: 'nx-warranty-detail',
  imports: [IonContent, IonIcon, RouterLink, ReactiveFormsModule, BackHeaderComponent, EmptyStateComponent, InrPipe, LongDatePipe, WarrantyDocsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="v()?.product?.name ?? 'Product'" fallback="/warranties">
        @if (v()) { <a class="nx-icon-btn" [routerLink]="['/warranties', id(), 'edit']" aria-label="Edit product"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (v(); as v) {
          <section class="nx-card hero" [class]="'nx-card hero ' + v.status">
            <div class="top">
              <span [class]="'nx-tile ' + cat().color"><ion-icon [name]="cat().icon"></ion-icon></span>
              <span class="who"><b>{{ v.product.name }}</b><small>{{ subtitle() }}</small></span>
              <span class="nx-pill" [class.ok]="v.status === 'active'" [class.warn]="v.status === 'expiring'" [class.bad]="v.status === 'expired'">{{ statusLabel[v.status] }}</span>
            </div>
            @if (v.end) {
              <div class="end"><span>{{ v.status === 'expired' ? 'Cover ended' : 'Covered until' }} <b>{{ v.end | longDate }}</b></span><span class="left">{{ left() }}</span></div>
              @if (progress() !== null) {
                <div class="bar" role="progressbar" [attr.aria-valuenow]="progress()" aria-valuemin="0" aria-valuemax="100" aria-label="Warranty time used"><i [style.width.%]="progress()"></i></div>
              }
            } @else {
              <p class="nx-muted small">No end date yet. <a [routerLink]="['/warranties', id(), 'edit']">Add the warranty dates</a> to get reminders.</p>
            }
          </section>

          <div class="nx-segment tabs" role="tablist" aria-label="Product sections">
            @for (t of tabs; track t[0]) {
              <button type="button" role="tab" [class.active]="tab() === t[0]" [attr.aria-selected]="tab() === t[0]" (click)="tab.set(t[0])">{{ t[1] }}{{ count(t[0]) }}</button>
            }
          </div>

          @switch (tab()) {
            @case ('details') {
              <section class="nx-card">
                <dl class="nx-kv">
                  <dt>Category</dt><dd>{{ cat().label }}</dd>
                  @if (v.product.vehicle_number) { <dt>Vehicle number</dt><dd class="mono">{{ v.product.vehicle_number }}</dd> }
                  @if (v.product.serial_number) { <dt>{{ v.product.category === 'vehicle' ? 'Chassis / engine no.' : 'Serial / IMEI' }}</dt><dd class="mono">{{ v.product.serial_number }}</dd> }
                  @if (v.product.purchase_date) { <dt>Bought on</dt><dd>{{ v.product.purchase_date | longDate }}</dd> }
                  @if (v.product.purchase_price !== null) { <dt>Price</dt><dd>{{ v.product.purchase_price | inr }}</dd> }
                  @if (v.product.seller_name) { <dt>Seller</dt><dd>{{ v.product.seller_name }}</dd> }
                  @if (v.product.seller_contact) { <dt>Seller contact</dt><dd>{{ v.product.seller_contact }}</dd> }
                  @if (v.product.invoice_number) { <dt>Invoice no.</dt><dd class="mono">{{ v.product.invoice_number }}</dd> }
                  <dt>Warranty</dt><dd>{{ types[v.product.warranty_type] }}</dd>
                  @if (v.product.warranty_provider) { <dt>Provided by</dt><dd>{{ v.product.warranty_provider }}</dd> }
                  @if (v.product.warranty_start) { <dt>Starts</dt><dd>{{ v.product.warranty_start | longDate }}</dd> }
                  @if (v.product.warranty_months) { <dt>Duration</dt><dd>{{ duration(v.product.warranty_months) }}</dd> }
                  @if (v.product.warranty_expiry) { <dt>Ends</dt><dd>{{ v.product.warranty_expiry | longDate }}</dd> }
                </dl>
                @if (v.product.coverage) { <h3>What's covered</h3><p class="txt">{{ v.product.coverage }}</p> }
                @if (v.product.notes) { <h3>Notes</h3><p class="txt">{{ v.product.notes }}</p> }
              </section>

              @if (v.product.support_phone || v.product.support_email || v.product.support_url) {
                <div class="nx-section-head"><h2>Support</h2></div>
                <div class="support">
                  @if (v.product.support_phone) { <a class="nx-btn sm outline" [href]="'tel:' + v.product.support_phone"><ion-icon name="call-outline"></ion-icon> {{ v.product.support_phone }}</a> }
                  @if (v.product.support_email) { <a class="nx-btn sm outline" [href]="'mailto:' + v.product.support_email"><ion-icon name="mail-outline"></ion-icon> Email</a> }
                  @if (v.product.support_url) { <a class="nx-btn sm outline" [href]="webUrl(v.product.support_url)" target="_blank" rel="noopener noreferrer"><ion-icon name="open-outline"></ion-icon> Website</a> }
                </div>
              }

              <div class="nx-section-head"><h2>Extended warranty &amp; AMC</h2>
                <button class="link" type="button" (click)="addingCover.set(!addingCover())">{{ addingCover() ? 'Cancel' : '+ Add' }}</button></div>
              @if (addingCover()) {
                <form class="nx-card nx-form" [formGroup]="coverForm" (ngSubmit)="addCover()" novalidate>
                  <div class="nx-grid-2">
                    <div class="nx-field"><label for="c-prov">Provider</label><input id="c-prov" formControlName="provider" maxlength="100" /></div>
                    <div class="nx-field"><label for="c-type">Type</label><select id="c-type" formControlName="cover_type">@for (c of coverTypes; track c[0]) { <option [value]="c[0]">{{ c[1] }}</option> }</select></div>
                  </div>
                  <div class="nx-grid-2">
                    <div class="nx-field"><label for="c-start">Starts</label><input id="c-start" type="date" formControlName="start_date" /></div>
                    <div class="nx-field"><label for="c-end">Ends</label><input id="c-end" type="date" formControlName="expiry_date" /></div>
                  </div>
                  <div class="nx-grid-2">
                    <div class="nx-field"><label for="c-no">Plan / certificate no.</label><input id="c-no" formControlName="plan_number" maxlength="60" /></div>
                    <div class="nx-field"><label for="c-cost">Cost (₹)</label><input id="c-cost" formControlName="cost" inputmode="decimal" /></div>
                  </div>
                  @if (coverErr()) { <span class="err">{{ coverErr() }}</span> }
                  <button class="nx-btn" type="submit" [disabled]="busy()">Add cover</button>
                </form>
              }
              <div class="nx-list">
                @for (c of covers(); track c.id) {
                  <div class="nx-row">
                    <span class="nx-tile violet"><ion-icon name="shield-checkmark-outline"></ion-icon></span>
                    <span class="body"><span class="title">{{ c.provider }} · {{ coverLabel[c.cover_type] }}</span>
                      <span class="sub">{{ c.start_date | longDate }} – {{ c.expiry_date | longDate }}@if (c.cost !== null) { · {{ c.cost | inr }} }</span></span>
                    <button class="icon-x" type="button" (click)="removeCover(c)" [attr.aria-label]="'Delete ' + c.provider + ' cover'"><ion-icon name="trash-outline"></ion-icon></button>
                  </div>
                } @empty {
                  <p class="nx-muted small">Bought an extended warranty or AMC? Add it so the reminder follows the latest end date.</p>
                }
              </div>

              @if (confirmDelete()) {
                <div class="nx-card" role="alertdialog"><p>Delete this product, its warranty files, service history and claims? This can't be undone.</p>
                  <div class="nx-grid-2"><button class="nx-btn danger" type="button" (click)="remove()" [disabled]="busy()">{{ busy() ? 'Deleting…' : 'Delete' }}</button><button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button></div></div>
              } @else {
                <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete product</button>
              }
            }

            @case ('docs') {
              <nx-warranty-docs [productId]="id()" />
            }

            @case ('service') {
              <form class="nx-card nx-form" [formGroup]="serviceForm" (ngSubmit)="addService()" novalidate>
                <div class="nx-grid-2">
                  <div class="nx-field"><label for="s-date">Service date</label><input id="s-date" type="date" formControlName="service_date" [max]="today" /></div>
                  <div class="nx-field"><label for="s-cost">Cost (₹)</label><input id="s-cost" formControlName="cost" inputmode="decimal" placeholder="0" /></div>
                </div>
                <div class="nx-field"><label for="s-desc">What was done</label><input id="s-desc" formControlName="description" maxlength="500" placeholder="e.g. Compressor replaced" /></div>
                <div class="nx-field"><label for="s-ctr">Service centre</label><input id="s-ctr" formControlName="service_center" maxlength="100" /></div>
                <label class="tg"><input type="checkbox" formControlName="under_warranty" /> Done under warranty</label>
                <button class="nx-btn" type="submit" [disabled]="busy()">Add service record</button>
              </form>
              <div class="nx-list">
                @for (s of services(); track s.id) {
                  <div class="nx-row">
                    <span class="nx-tile teal"><ion-icon name="construct-outline"></ion-icon></span>
                    <span class="body"><span class="title">{{ s.description }}</span>
                      <span class="sub">{{ s.service_date | longDate }}{{ s.service_center ? ' · ' + s.service_center : '' }} · {{ s.under_warranty ? 'Under warranty' : 'Paid' }}</span></span>
                    <span class="trail">@if (s.cost) { <b>{{ s.cost | inr }}</b> }</span>
                    <button class="icon-x" type="button" (click)="removeService(s.id)" [attr.aria-label]="'Delete service on ' + s.service_date"><ion-icon name="trash-outline"></ion-icon></button>
                  </div>
                } @empty {
                  <nx-empty-state icon="construct-outline" title="No service history" text="Record repairs and visits. Attach service receipts in Documents." />
                }
              </div>
            }

            @case ('claims') {
              <form class="nx-card nx-form" [formGroup]="claimForm" (ngSubmit)="addClaim()" novalidate>
                <div class="nx-grid-2">
                  <div class="nx-field"><label for="k-date">Claim date</label><input id="k-date" type="date" formControlName="claim_date" [max]="today" /></div>
                  <div class="nx-field"><label for="k-no">Complaint / claim no.</label><input id="k-no" formControlName="claim_number" maxlength="60" /></div>
                </div>
                <div class="nx-field"><label for="k-issue">Problem</label><input id="k-issue" formControlName="issue" maxlength="500" placeholder="e.g. Screen flickers" /></div>
                @if (v.status === 'expired') { <p class="nx-banner warn small"><ion-icon name="alert-circle-outline"></ion-icon> The warranty has ended; the provider may refuse the claim.</p> }
                <button class="nx-btn" type="submit" [disabled]="busy()">Add claim</button>
              </form>
              <div class="nx-list">
                @for (k of claims(); track k.id) {
                  <div class="nx-card claim">
                    <div class="kh"><b>{{ k.issue }}</b>
                      <select [value]="k.status" (change)="setClaimStatus(k, $any($event.target).value)" [attr.aria-label]="'Status of claim ' + (k.claim_number || k.issue)">
                        @for (s of claimStatuses; track s[0]) { <option [value]="s[0]">{{ s[1] }}</option> }
                      </select></div>
                    <small class="nx-muted">{{ k.claim_date | longDate }}{{ k.claim_number ? ' · No. ' + k.claim_number : '' }}{{ k.resolved_on ? ' · Resolved ' + (k.resolved_on | longDate) : '' }}</small>
                    <button class="link danger" type="button" (click)="removeClaim(k.id)">Delete</button>
                  </div>
                } @empty {
                  <nx-empty-state icon="clipboard-outline" title="No claims" text="Track complaints raised with the brand or seller and their status." />
                }
              </div>
            }

            @case ('reminders') {
              <section class="nx-card rem">
                <label class="tg"><input type="checkbox" role="switch" [checked]="remOn()" (change)="remOn.set($any($event.target).checked)" /> Remind me before the cover ends</label>
                @if (remOn()) {
                  <div class="days" role="group" aria-label="Days before expiry">
                    @for (d of dayOptions(); track d) {
                      <button type="button" [class.on]="remDays().includes(d)" [attr.aria-pressed]="remDays().includes(d)" (click)="toggleDay(d)">{{ dayLabel(d) }}</button>
                    }
                  </div>
                  <div class="addday"><input type="number" min="0" max="366" inputmode="numeric" placeholder="Other: days before" #custom aria-label="Custom days before expiry" />
                    <button class="nx-btn sm outline" type="button" (click)="addDay(custom.value); custom.value = ''">Add</button></div>
                  @if (schedule().length) {
                    <h3>Coming reminders</h3>
                    <ul class="sched">@for (s of schedule(); track s.date) { <li><span>{{ s.date | longDate }}</span><small>{{ dayLabel(s.days) }}{{ s.days ? ' before' : '' }}</small></li> }</ul>
                  } @else if (v.end) {
                    <p class="nx-muted small">No more reminders: all chosen dates have passed.</p>
                  }
                }
                <p class="nx-muted small">Reminders are phone notifications at 9 AM. Each date is scheduled once, so you never get the same reminder twice.</p>
                <button class="nx-btn" type="button" (click)="saveReminders()" [disabled]="busy() || !remindersChanged()">Save reminders</button>
              </section>
            }
          }
        } @else if (!loaded()) {
          <div class="nx-skel" style="height:140px"></div>
        } @else {
          <nx-empty-state icon="shield-half-outline" title="Product not found" text="It may have been deleted." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .hero { display: flex; flex-direction: column; gap: 10px; border-left: 4px solid var(--nx-success); }
    .hero.expiring { border-left-color: var(--nx-warning); } .hero.expired { border-left-color: var(--nx-danger); } .hero.none { border-left-color: var(--nx-line); }
    .top { display: flex; gap: 12px; align-items: center; }
    .who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .who b { font-size: 16px; }
    .who small { color: var(--nx-muted); font-size: 12.5px; }
    .end { display: flex; justify-content: space-between; gap: 8px; font-size: 13.5px; flex-wrap: wrap; }
    .end .left { color: var(--nx-muted); }
    .bar { height: 6px; border-radius: 6px; background: var(--nx-surface-2); overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--nx-primary); border-radius: 6px; }
    .hero.expiring .bar i { background: var(--nx-warning); } .hero.expired .bar i { background: var(--nx-danger); }
    .tabs { overflow-x: auto; scrollbar-width: none; }
    .tabs button { white-space: nowrap; }
    .small { font-size: 12.5px; }
    .mono { font-family: ui-monospace, monospace; font-size: 13px; word-break: break-all; }
    h3 { font-size: 13px; margin: 14px 0 4px; color: var(--nx-muted); }
    .txt { margin: 0; font-size: 14px; white-space: pre-line; }
    .support { display: flex; flex-wrap: wrap; gap: 8px; }
    .link { background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .link.danger { color: var(--nx-danger); align-self: flex-start; }
    .icon-x { border: 0; background: none; color: var(--nx-muted); cursor: pointer; padding: 6px; display: grid; place-items: center; font-size: 17px; }
    .err { color: var(--nx-danger); font-size: 12.5px; }
    .tg { display: inline-flex; gap: 8px; align-items: center; font-size: 14px; cursor: pointer; }
    .tg input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .rem { display: flex; flex-direction: column; gap: 12px; }
    .rem .tg input { width: 36px; height: 20px; }
    .days { display: flex; flex-wrap: wrap; gap: 8px; }
    .days button { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .days button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .addday { display: flex; gap: 8px; align-items: center; }
    .addday input { flex: 1; min-width: 0; border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 8px 12px; font: 400 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); }
    .sched { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .sched li { display: flex; justify-content: space-between; font-size: 13.5px; }
    .sched small { color: var(--nx-muted); }
    .claim { display: flex; flex-direction: column; gap: 4px; }
    .kh { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
    .kh select { border: 1px solid var(--nx-line); border-radius: 10px; padding: 4px 8px; font-size: 12.5px; background: var(--nx-surface); color: var(--nx-ink); }
  `,
})
export class WarrantyDetailPage implements OnInit {
  private readonly svc = inject(WarrantyService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly fb = inject(NonNullableFormBuilder);
  readonly id = input.required<string>();
  readonly today = toIsoDate(new Date());
  readonly statusLabel = STATUS_LABEL;
  readonly types = WARRANTY_TYPES;
  readonly coverTypes = Object.entries(COVER_TYPES) as Array<[WarrantyCoverage['cover_type'], string]>;
  readonly coverLabel = COVER_TYPES;
  readonly claimStatuses = Object.entries(CLAIM_STATUS) as Array<[ClaimStatus, string]>;
  readonly tabs: Array<[Tab, string]> = [['details', 'Details'], ['docs', 'Documents'], ['service', 'Service'], ['claims', 'Claims'], ['reminders', 'Reminders']];
  readonly tab = signal<Tab>('details');
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);
  readonly addingCover = signal(false);
  readonly coverErr = signal('');

  readonly v = computed(() => this.svc.view(this.id()));
  readonly cat = computed(() => WARRANTY_CATEGORIES[this.v()?.product.category ?? 'other'] ?? WARRANTY_CATEGORIES.other);
  readonly subtitle = computed(() => {
    const p = this.v()?.product;
    return [p?.brand, p?.model_number].filter((x) => !!x).join(' · ') || this.cat().label;
  });
  readonly covers = computed(() => this.svc.coveragesFor(this.id()));
  readonly services = computed(() => this.svc.servicesFor(this.id()));
  readonly claims = computed(() => this.svc.claimsFor(this.id()));
  readonly docCount = computed(() => this.svc.documentsFor(this.id()).length);
  readonly left = computed(() => leftLabel(this.v()?.end ?? null));
  /** Share of the cover period already used (start → end), for the bar. */
  readonly progress = computed(() => {
    const v = this.v();
    const start = v?.product.warranty_start ?? v?.product.purchase_date;
    if (!v?.end || !start) return null;
    const total = fromIsoDate(v.end).getTime() - fromIsoDate(start).getTime();
    if (total <= 0) return null;
    return Math.max(0, Math.min(100, Math.round(((Date.now() - fromIsoDate(start).getTime()) / total) * 100)));
  });

  // Reminders tab
  readonly remOn = signal(true);
  readonly remDays = signal<number[]>([...DEFAULT_REMINDER_DAYS]);
  readonly dayOptions = computed(() => normalizeReminderDays([...DEFAULT_REMINDER_DAYS, ...this.remDays()]));
  readonly remindersChanged = computed(() => {
    const p = this.v()?.product;
    return !!p && (p.reminders_on !== this.remOn() || normalizeReminderDays(p.reminder_days).join() !== normalizeReminderDays(this.remDays()).join());
  });
  readonly schedule = computed(() => {
    const end = this.v()?.end;
    if (!end) return [];
    return normalizeReminderDays(this.remDays())
      .map((days) => ({ days, date: toIsoDate(addDays(fromIsoDate(end), -days)) }))
      .filter((s) => s.date >= this.today);
  });

  readonly coverForm = this.fb.group({
    provider: ['', [Validators.required, Validators.maxLength(100)]],
    cover_type: ['extended' as WarrantyCoverage['cover_type']],
    plan_number: [''],
    start_date: ['', Validators.required],
    expiry_date: ['', Validators.required],
    cost: ['', rupeeAmount],
  });
  readonly serviceForm = this.fb.group({
    service_date: [this.today, Validators.required],
    description: ['', [Validators.required, Validators.maxLength(500)]],
    service_center: [''],
    cost: ['', rupeeAmount],
    under_warranty: [true],
  });
  readonly claimForm = this.fb.group({
    claim_date: [this.today, Validators.required],
    issue: ['', [Validators.required, Validators.maxLength(500)]],
    claim_number: [''],
  });

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    this.loaded.set(true);
    this.resetReminders();
  }

  async ionViewWillEnter(): Promise<void> {
    if (!this.loaded()) return;
    await this.svc.load(true);
    this.resetReminders();
  }

  private resetReminders(): void {
    const p = this.v()?.product;
    if (!p) return;
    this.remOn.set(p.reminders_on);
    this.remDays.set(normalizeReminderDays(p.reminder_days));
  }

  count(t: Tab): string {
    const n = t === 'docs' ? this.docCount() : t === 'service' ? this.services().length : t === 'claims' ? this.claims().length : 0;
    return n ? ` (${n})` : '';
  }

  duration(m: number): string {
    return durationLabel(m);
  }

  dayLabel(d: number): string {
    return d === 0 ? 'On the day' : d === 1 ? '1 day' : `${d} days`;
  }

  webUrl(u: string): string {
    return /^https?:\/\//i.test(u) ? u : `https://${u}`;
  }

  private async run(fn: () => Promise<unknown>, done: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      await fn();
      await this.toast.show(done, 'success');
      return true;
    } catch (e) {
      await this.toast.error(e);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    if (await this.run(() => this.svc.deleteProduct(this.id()), 'Product deleted')) await this.nav.navigateBack('/warranties');
  }

  async addCover(): Promise<void> {
    this.coverForm.markAllAsTouched();
    const c = this.coverForm.getRawValue();
    this.coverErr.set(this.coverForm.invalid ? 'Add the provider, start and end dates.' : c.expiry_date < c.start_date ? 'The end date must be after the start date.' : '');
    if (this.coverErr()) return;
    const ok = await this.run(
      () => this.svc.addCoverage({ product_id: this.id(), provider: c.provider.trim(), cover_type: c.cover_type, plan_number: c.plan_number.trim(), start_date: c.start_date, expiry_date: c.expiry_date, cost: c.cost.trim() ? parseRupees(c.cost) : null, coverage: '' }),
      'Cover added',
    );
    if (ok) {
      this.coverForm.reset();
      this.addingCover.set(false);
    }
  }

  removeCover(c: WarrantyCoverage) {
    return this.run(() => this.svc.deleteCoverage(c.id), 'Cover removed');
  }

  async addService(): Promise<void> {
    this.serviceForm.markAllAsTouched();
    if (this.serviceForm.invalid) return void this.toast.show('Add the date and what was done.', 'error');
    const s = this.serviceForm.getRawValue();
    const ok = await this.run(
      () => this.svc.addService({ product_id: this.id(), service_date: s.service_date, description: s.description.trim(), service_center: s.service_center.trim(), cost: parseRupees(s.cost) ?? 0, under_warranty: s.under_warranty }),
      'Service record added',
    );
    if (ok) this.serviceForm.reset({ service_date: this.today, description: '', service_center: '', cost: '', under_warranty: true });
  }

  removeService(id: string) {
    return this.run(() => this.svc.deleteService(id), 'Service record deleted');
  }

  async addClaim(): Promise<void> {
    this.claimForm.markAllAsTouched();
    if (this.claimForm.invalid) return void this.toast.show('Add the date and the problem.', 'error');
    const k = this.claimForm.getRawValue();
    const ok = await this.run(
      () => this.svc.addClaim({ product_id: this.id(), claim_date: k.claim_date, issue: k.issue.trim(), claim_number: k.claim_number.trim(), status: 'open', resolution: '', resolved_on: null }),
      'Claim added',
    );
    if (ok) this.claimForm.reset({ claim_date: this.today, issue: '', claim_number: '' });
  }

  setClaimStatus(k: WarrantyClaim, status: ClaimStatus) {
    const done = status === 'approved' || status === 'rejected' || status === 'closed';
    const resolved = done ? (k.resolved_on ?? (this.today >= k.claim_date ? this.today : k.claim_date)) : null;
    return this.run(() => this.svc.updateClaim(k.id, { status, resolved_on: resolved }), `Claim marked ${CLAIM_STATUS[status].toLowerCase()}`);
  }

  removeClaim(id: string) {
    return this.run(() => this.svc.deleteClaim(id), 'Claim deleted');
  }

  toggleDay(d: number): void {
    this.remDays.set(this.remDays().includes(d) ? this.remDays().filter((x) => x !== d) : normalizeReminderDays([...this.remDays(), d]));
  }

  addDay(raw: string): void {
    const d = Number(raw);
    if (!Number.isInteger(d) || d < 0 || d > 366) return void this.toast.show('Enter whole days between 0 and 366.', 'error');
    this.remDays.set(normalizeReminderDays([...this.remDays(), d]));
  }

  saveReminders() {
    return this.run(() => this.svc.updateProduct(this.id(), { reminders_on: this.remOn(), reminder_days: normalizeReminderDays(this.remDays()) }), 'Reminders saved');
  }
}
