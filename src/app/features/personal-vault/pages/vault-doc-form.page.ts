import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { toIsoDate } from '../../../shared/domain/dates';
import { CATEGORY_KEYS, docTypeMeta, last4Of, maskedNumber, PROVIDERS, VAULT_CATEGORIES, VAULT_REMINDER_DAYS } from '../../../shared/domain/personal-vault';
import { normalizeReminderDays } from '../../../shared/domain/warranty';
import { VaultCategoryKey } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { errorText } from '../../../shared/validators/validators';
import { PickedSource, SourcePickerComponent } from '../components/source-picker.component';
import { FileLocationComponent } from '../components/file-location.component';
import { DocInput, VaultService } from '../vault.service';

const RENEWALS: Array<[number, string]> = [[6, 'Every 6 months'], [11, 'Every 11 months'], [12, 'Every year'], [24, 'Every 2 years'], [36, 'Every 3 years'], [60, 'Every 5 years'], [120, 'Every 10 years'], [180, 'Every 15 years'], [240, 'Every 20 years']];

@Component({
  selector: 'nx-vault-doc-form',
  imports: [IonContent, IonIcon, ReactiveFormsModule, RouterLink, BackHeaderComponent, SourcePickerComponent, FileLocationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Edit document' : 'Add document'" [fallback]="id() ? '/vault/doc/' + id() : '/vault'" />
      <main class="nx-page">
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <fieldset class="group">
            <legend>Document</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="d-cat">Category</label>
                <select id="d-cat" formControlName="category" (change)="categoryChanged()">@for (k of keys; track k) { <option [value]="k">{{ cats[k].label }}</option> }</select></div>
              <div class="nx-field"><label for="d-type">Type</label>
                <select id="d-type" formControlName="doc_type" (change)="typeChanged()">@for (t of types(); track t[0]) { <option [value]="t[0]">{{ t[1].label }}</option> }</select></div>
            </div>
            <div class="nx-field"><label for="d-title">Title</label>
              <input id="d-title" formControlName="title" maxlength="100" [placeholder]="titleHint()" />
              @if (err('title', 'Title'); as m) { <span class="err">{{ m }}</span> }</div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="d-person">Belongs to</label>
                <select id="d-person" formControlName="person_id"><option value="">Not set</option>@for (p of svc.persons(); track p.id) { <option [value]="p.id">{{ p.display_name }}</option> }</select>
                <a class="mini" routerLink="/vault/people/new">+ Add family member</a></div>
              @if (entityType(); as et) {
                <div class="nx-field"><label for="d-ent">{{ entityLabel() }}</label>
                  <select id="d-ent" formControlName="entity_id"><option value="">None</option>@for (e of svc.entitiesOf(et); track e.id) { <option [value]="e.id">{{ e.title }}</option> }</select>
                  <a class="mini" [routerLink]="['/vault/group/new']" [queryParams]="{ type: et }">+ Add {{ entityLabel().toLowerCase() }}</a></div>
              } @else {
                <div class="nx-field"><label for="d-folder">Folder</label>
                  <select id="d-folder" formControlName="custom_category_id"><option value="">None</option>@for (c of svc.categories(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select>
                  <a class="mini" routerLink="/vault/settings">+ New folder</a></div>
              }
            </div>
            @if (numbered()) {
              <div class="nx-field"><label for="d-no">Document number (optional)</label>
                <input id="d-no" formControlName="number" autocomplete="off" autocapitalize="characters" maxlength="40" [placeholder]="savedLast4() ? 'Saved as ' + masked(savedLast4()) + ' (type to replace)' : 'Only the last 4 characters are kept'" />
                <span class="nx-muted small">For your privacy Nexora keeps only the last 4: {{ preview() }}</span></div>
            }
            <div class="nx-field"><label for="d-auth">Issuing authority</label><input id="d-auth" formControlName="issuing_authority" maxlength="100" placeholder="e.g. UIDAI, RTO Hyderabad, JNTU" /></div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="d-issue">Issue date</label><input id="d-issue" type="date" formControlName="issue_date" [max]="today" /></div>
              <div class="nx-field"><label for="d-exp">Expiry date{{ expires() ? '' : ' (if any)' }}</label><input id="d-exp" type="date" formControlName="expiry_date" />
                @if (dateErr()) { <span class="err">Expiry can't be before the issue date.</span> }</div>
            </div>
            @if (form.value.expiry_date) {
              <div class="nx-field"><label for="d-ren">Renewed</label>
                <select id="d-ren" formControlName="renewal_months"><option value="">Not renewed / one time</option>@for (r of renewals; track r[0]) { <option [value]="r[0]">{{ r[1] }}</option> }</select></div>
            }
            <div class="nx-field"><label for="d-desc">Description</label><input id="d-desc" formControlName="description" maxlength="500" /></div>
            <div class="nx-field"><label for="d-notes">Notes</label><textarea id="d-notes" formControlName="notes" rows="2" maxlength="1000"></textarea></div>
            <div class="toggles">
              <label class="tg"><input type="checkbox" formControlName="is_important" /> Important</label>
              <label class="tg"><input type="checkbox" formControlName="is_favourite" /> Favourite</label>
            </div>
          </fieldset>

          <fieldset class="group">
            <legend>Tags</legend>
            <div class="chips">
              @for (t of svc.tags(); track t.id) {
                <button type="button" [class.on]="tagIds().includes(t.id)" [attr.aria-pressed]="tagIds().includes(t.id)" (click)="toggleTag(t.id)">{{ t.name }}</button>
              }
            </div>
            <div class="addrow"><input #tag type="text" maxlength="30" placeholder="New tag, e.g. Visa, Car loan" aria-label="New tag" /><button class="nx-btn sm outline" type="button" (click)="addTag(tag.value); tag.value = ''">Add</button></div>
          </fieldset>

          @if (form.value.expiry_date) {
            <fieldset class="group">
              <legend>Reminders</legend>
              <label class="tg"><input type="checkbox" role="switch" [checked]="remOn()" (change)="remOn.set($any($event.target).checked)" /> Remind me before it expires</label>
              @if (remOn()) {
                <div class="chips">
                  @for (d of dayOptions(); track d) { <button type="button" [class.on]="days().includes(d)" [attr.aria-pressed]="days().includes(d)" (click)="toggleDay(d)">{{ d === 0 ? 'On the day' : d === 1 ? '1 day' : d + ' days' }}</button> }
                </div>
                <div class="addrow"><input #cd type="number" min="0" max="366" inputmode="numeric" placeholder="Other: days before" aria-label="Custom reminder days" /><button class="nx-btn sm outline" type="button" (click)="addDay(cd.value); cd.value = ''">Add</button></div>
                <span class="nx-muted small">Notifications say only the document type (e.g. "Passport expires"), never the number.</span>
              }
            </fieldset>
          }

          @if (!id()) {
            <fieldset class="group">
              <legend>Where is the file? (optional)</legend>
              @for (p of pending(); track $index) {
                <div class="pend">
                  <ion-icon [name]="p.icon"></ion-icon><span>{{ p.name }}</span><small class="nx-muted">{{ p.where }}</small>
                  @if (p.uri) { <nx-file-location [uri]="p.uri" /> }
                  <button type="button" class="x" (click)="removePending($index)" [attr.aria-label]="'Remove ' + p.name"><ion-icon name="close"></ion-icon></button>
                </div>
              }
              <nx-source-picker (picked)="addPending($event)" />
              <span class="nx-muted small">Nexora saves only a reference. Your file is not uploaded, copied, moved or changed. You can also save just the details now and link the file later.</span>
            </fieldset>
          }

          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save document' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .group { border: 1.5px solid var(--nx-line); border-radius: 14px; padding: 12px; margin: 0; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .group legend { font-weight: 600; font-size: 13.5px; padding: 0 6px; }
    .err { color: var(--nx-danger); font-size: 12px; }
    .small { font-size: 12px; }
    .mini { font-size: 12px; color: var(--nx-primary); text-decoration: none; }
    .toggles { display: flex; gap: 18px; }
    .tg { display: inline-flex; gap: 8px; align-items: center; font-size: 14px; cursor: pointer; }
    .tg input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; }
    .chips button { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .chips button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .addrow { display: flex; gap: 8px; align-items: center; }
    .addrow input { flex: 1; min-width: 0; border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 8px 12px; font: 400 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); }
    .pend { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 13px; min-width: 0; }
    .pend > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pend ion-icon { color: var(--nx-primary); flex: none; font-size: 18px; }
    .pend small { font-size: 11px; flex: none; }
    .pend .x { border: 0; background: none; color: var(--nx-muted); cursor: pointer; display: grid; place-items: center; padding: 4px; }
  `,
})
export class VaultDocFormPage implements OnInit {
  readonly svc = inject(VaultService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly route = inject(ActivatedRoute);
  readonly id = input<string>();
  readonly today = toIsoDate(new Date());
  readonly keys = CATEGORY_KEYS;
  readonly cats = VAULT_CATEGORIES;
  readonly renewals = RENEWALS;
  readonly busy = signal(false);
  readonly savedLast4 = signal<string | null>(null);
  readonly typed = signal('');
  readonly tagIds = signal<string[]>([]);
  readonly remOn = signal(true);
  readonly days = signal<number[]>([...VAULT_REMINDER_DAYS]);
  readonly dayOptions = computed(() => normalizeReminderDays([...VAULT_REMINDER_DAYS, ...this.days()]));
  readonly pending = signal<Array<{ source: PickedSource; name: string; where: string; icon: string; uri?: string }>>([]);
  private readonly cat = signal<VaultCategoryKey>('identity');
  private readonly type = signal<string>('aadhaar');

  readonly form = inject(NonNullableFormBuilder).group({
    category: ['identity' as VaultCategoryKey],
    doc_type: ['aadhaar'],
    title: ['', [Validators.required, Validators.maxLength(100)]],
    person_id: [''],
    entity_id: [''],
    custom_category_id: [''],
    number: [''],
    issuing_authority: [''],
    issue_date: [''],
    expiry_date: [''],
    renewal_months: [''],
    description: [''],
    notes: [''],
    is_important: [false],
    is_favourite: [false],
  });

  readonly types = computed(() => Object.entries(VAULT_CATEGORIES[this.cat()].types));
  readonly meta = computed(() => docTypeMeta(this.cat(), this.type()));
  readonly numbered = computed(() => !!this.meta().numbered);
  readonly expires = computed(() => !!this.meta().expires);
  readonly entityType = computed(() => VAULT_CATEGORIES[this.cat()].entity ?? null);
  readonly entityLabel = computed(() => ({ property: 'Property', vehicle: 'Vehicle', qualification: 'Qualification', other: 'Group' })[this.entityType() ?? 'other']);
  readonly titleHint = computed(() => this.meta().label);
  readonly preview = computed(() => {
    const l = last4Of(this.typed());
    return l ? maskedNumber(l) : this.savedLast4() ? maskedNumber(this.savedLast4()) : '•••• ____';
  });

  constructor() {
    this.form.controls.number.valueChanges.subscribe((v) => this.typed.set(v));
  }

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    const id = this.id();
    if (!id) {
      const q = this.route.snapshot.queryParamMap;
      const cat = (q.get('category') ?? 'identity') as VaultCategoryKey;
      if (cat in VAULT_CATEGORIES) this.form.controls.category.setValue(cat);
      this.categoryChanged();
      this.form.patchValue({ entity_id: q.get('entity') ?? '', person_id: q.get('person') ?? this.svc.self()?.id ?? '', custom_category_id: q.get('folder') ?? '' });
      return;
    }
    const d = this.svc.doc(id);
    if (!d) {
      await this.toast.show('Document not found.', 'error');
      await this.nav.navigateBack('/vault');
      return;
    }
    this.cat.set(d.category);
    this.type.set(d.doc_type);
    this.savedLast4.set(d.number_last4);
    this.form.patchValue({
      category: d.category,
      doc_type: d.doc_type,
      title: d.title,
      person_id: d.person_id ?? '',
      entity_id: d.entity_id ?? '',
      custom_category_id: d.custom_category_id ?? '',
      issuing_authority: d.issuing_authority,
      issue_date: d.issue_date ?? '',
      expiry_date: d.expiry_date ?? '',
      renewal_months: d.renewal_months ? String(d.renewal_months) : '',
      description: d.description,
      notes: d.notes,
      is_important: d.is_important,
      is_favourite: d.is_favourite,
    });
    this.tagIds.set(this.svc.tagIdsOf(id));
    this.remOn.set(d.reminders_on);
    this.days.set(normalizeReminderDays(d.reminder_days));
  }

  err(name: keyof typeof this.form.controls, label: string) {
    return errorText(this.form.controls[name], label);
  }

  masked(v: string | null) {
    return maskedNumber(v);
  }

  dateErr(): boolean {
    const v = this.form.getRawValue();
    return !!v.issue_date && !!v.expiry_date && v.expiry_date < v.issue_date;
  }

  categoryChanged(): void {
    const c = this.form.controls.category.value;
    this.cat.set(c);
    const first = Object.keys(VAULT_CATEGORIES[c].types)[0];
    this.form.patchValue({ doc_type: first, entity_id: '' });
    this.typeChanged();
  }

  typeChanged(): void {
    this.type.set(this.form.controls.doc_type.value);
    const m = this.meta();
    if (m.renewMonths && !this.form.value.renewal_months) this.form.controls.renewal_months.setValue(String(m.renewMonths));
  }

  toggleTag(id: string): void {
    this.tagIds.set(this.tagIds().includes(id) ? this.tagIds().filter((x) => x !== id) : [...this.tagIds(), id]);
  }

  async addTag(name: string): Promise<void> {
    if (!name.trim()) return;
    try {
      const t = await this.svc.tagByName(name);
      if (!this.tagIds().includes(t.id)) this.tagIds.set([...this.tagIds(), t.id]);
    } catch (e) {
      await this.toast.error(e);
    }
  }

  toggleDay(d: number): void {
    this.days.set(this.days().includes(d) ? this.days().filter((x) => x !== d) : normalizeReminderDays([...this.days(), d]));
  }

  addDay(raw: string): void {
    const d = Number(raw);
    if (!Number.isInteger(d) || d < 0 || d > 366) return void this.toast.show('Enter whole days between 0 and 366.', 'error');
    this.days.set(normalizeReminderDays([...this.days(), d]));
  }

  addPending(src: PickedSource): void {
    const add =
      src.kind === 'device'
        ? src.items.map((i) => ({ source: { kind: 'device' as const, items: [i] }, name: i.name ?? 'File', where: PROVIDERS[i.provider].label, icon: PROVIDERS[i.provider].icon, uri: i.uri }))
        : [{ source: src, name: src.label || src.link.url.replace(/^https:\/\//, '').slice(0, 60), where: PROVIDERS[src.link.provider].label, icon: PROVIDERS[src.link.provider].icon }];
    this.pending.set([...this.pending(), ...add]);
  }

  removePending(i: number): void {
    this.pending.set(this.pending().filter((_, j) => j !== i));
  }

  async save(): Promise<void> {
    if (!this.form.value.title?.trim()) this.form.controls.title.setValue(this.titleHint());
    this.form.markAllAsTouched();
    if (this.form.invalid || this.dateErr() || this.busy()) return;
    const v = this.form.getRawValue();
    const typed = last4Of(v.number);
    const row: DocInput = {
      category: v.category,
      doc_type: v.doc_type,
      custom_category_id: this.entityType() ? null : v.custom_category_id || null,
      person_id: v.person_id || null,
      entity_id: this.entityType() ? v.entity_id || null : null,
      title: v.title.trim(),
      description: v.description.trim(),
      number_last4: this.numbered() ? (typed ?? this.savedLast4()) : null,
      issuing_authority: v.issuing_authority.trim(),
      issue_date: v.issue_date || null,
      expiry_date: v.expiry_date || null,
      renewal_months: v.expiry_date && v.renewal_months ? Number(v.renewal_months) : null,
      notes: v.notes.trim(),
      is_favourite: v.is_favourite,
      is_important: v.is_important,
      reminders_on: this.remOn(),
      reminder_days: normalizeReminderDays(this.days()),
      last_accessed_at: this.id() ? (this.svc.doc(this.id()!)?.last_accessed_at ?? null) : null,
    };
    this.busy.set(true);
    try {
      const saved = await this.svc.saveDocument(this.id() ?? null, row);
      await this.svc.setTags(saved.id, this.tagIds());
      let failed = 0;
      for (const p of this.pending()) {
        try {
          if (p.source.kind === 'device') await this.svc.addDeviceSources(saved.id, p.source.items);
          else await this.svc.addLinkSource(saved.id, p.source.link, p.source.label);
        } catch {
          failed++;
        }
      }
      // The typed number is not kept anywhere after saving.
      this.form.controls.number.setValue('');
      await this.toast.show(failed ? `Saved, but ${failed} file reference${failed === 1 ? '' : 's'} could not be added.` : this.id() ? 'Document updated' : 'Document saved', failed ? 'info' : 'success');
      await (this.id() ? this.nav.navigateBack(['/vault/doc', saved.id]) : this.nav.navigateForward(['/vault/doc', saved.id], { replaceUrl: true }));
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
