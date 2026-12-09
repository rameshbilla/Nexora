import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { cleanDetails, ENTITY_TYPES } from '../../../shared/domain/personal-vault';
import { VaultEntityType } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { VaultService } from '../vault.service';

/** Add / edit a property, vehicle or qualification. Fields come from ENTITY_TYPES. */
@Component({
  selector: 'nx-vault-group-form',
  imports: [IonContent, FormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="(id() ? 'Edit ' : 'Add ') + meta().label.toLowerCase()" [fallback]="id() ? '/vault/group/' + id() : '/vault'" />
      <main class="nx-page">
        <form class="nx-form" (ngSubmit)="save()" novalidate>
          @if (!id()) {
            <div class="nx-field"><label for="g-type">What is it?</label>
              <select id="g-type" name="type" [ngModel]="type()" (ngModelChange)="type.set($event)">
                @for (t of types; track t[0]) { <option [value]="t[0]">{{ t[1].label }}</option> }
              </select></div>
          }
          <div class="nx-field"><label for="g-title">{{ meta().titleLabel }}</label>
            <input id="g-title" name="title" [ngModel]="title()" (ngModelChange)="title.set($event)" maxlength="100" required />
            @if (tried() && !title().trim()) { <span class="err">Enter a name.</span> }</div>
          <div class="nx-field"><label for="g-person">Belongs to</label>
            <select id="g-person" name="person" [ngModel]="personId()" (ngModelChange)="personId.set($event)"><option value="">Not set</option>@for (p of svc.persons(); track p.id) { <option [value]="p.id">{{ p.display_name }}</option> }</select></div>
          @for (f of meta().fields; track f.key) {
            <div class="nx-field"><label [for]="'g-' + f.key">{{ f.label }}</label>
              @if (f.type === 'select') {
                <select [id]="'g-' + f.key" [name]="f.key" [ngModel]="details()[f.key] ?? ''" (ngModelChange)="setField(f.key, $event)"><option value="">Not set</option>@for (o of f.options!; track o[0]) { <option [value]="o[0]">{{ o[1] }}</option> }</select>
              } @else {
                <input [id]="'g-' + f.key" [name]="f.key" [type]="f.type === 'date' ? 'date' : 'text'" [attr.inputmode]="f.type === 'number' ? 'numeric' : null" [attr.maxlength]="f.max ?? null" [placeholder]="f.placeholder ?? ''"
                  [ngModel]="details()[f.key] ?? ''" (ngModelChange)="setField(f.key, $event)" />
              }
              @if (f.expiry) { <span class="nx-muted small">You'll get reminders before this date.</span> }
            </div>
          }
          <div class="nx-field"><label for="g-notes">Notes</label><textarea id="g-notes" name="notes" rows="2" maxlength="1000" [ngModel]="notes()" (ngModelChange)="notes.set($event)"></textarea></div>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `.err { color: var(--nx-danger); font-size: 12px; } .small { font-size: 12px; }`,
})
export class VaultGroupFormPage implements OnInit {
  readonly svc = inject(VaultService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly route = inject(ActivatedRoute);
  readonly id = input<string>();
  readonly types = (Object.entries(ENTITY_TYPES) as Array<[VaultEntityType, (typeof ENTITY_TYPES)[VaultEntityType]]>).filter((t) => t[0] !== 'other');
  readonly type = signal<VaultEntityType>('vehicle');
  readonly title = signal('');
  readonly personId = signal('');
  readonly notes = signal('');
  readonly details = signal<Record<string, string>>({});
  readonly busy = signal(false);
  readonly tried = signal(false);
  readonly meta = computed(() => ENTITY_TYPES[this.type()]);

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    const id = this.id();
    if (id) {
      const g = this.svc.entityMap().get(id);
      if (!g) return void this.nav.navigateBack('/vault');
      this.type.set(g.entity_type);
      this.title.set(g.title);
      this.personId.set(g.person_id ?? '');
      this.notes.set(g.notes);
      this.details.set({ ...g.details });
      return;
    }
    const t = this.route.snapshot.queryParamMap.get('type') as VaultEntityType | null;
    if (t && t in ENTITY_TYPES) this.type.set(t);
    this.personId.set(this.svc.self()?.id ?? '');
  }

  setField(key: string, value: string): void {
    this.details.set({ ...this.details(), [key]: value });
  }

  async save(): Promise<void> {
    this.tried.set(true);
    if (!this.title().trim() || this.busy()) return;
    this.busy.set(true);
    try {
      const saved = await this.svc.saveEntity(this.id() ?? null, {
        entity_type: this.type(),
        title: this.title().trim().slice(0, 100),
        person_id: this.personId() || null,
        details: cleanDetails(this.type(), this.details()),
        notes: this.notes().trim().slice(0, 1000),
      });
      await this.toast.show('Saved', 'success');
      await (this.id() ? this.nav.navigateBack(['/vault/group', saved.id]) : this.nav.navigateForward(['/vault/group', saved.id], { replaceUrl: true }));
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
