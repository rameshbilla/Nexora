import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { normalizePhone } from '../../core/auth/identifier';
import { parseMembers } from '../../shared/domain/chit-group';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { ChitScreen } from './chit-ui';

/** Adds many members at once from a pasted list or a CSV file. */
@Component({
  selector: 'nx-chit-import',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <nx-back-header title="Import members" [fallback]="'/chit-groups/' + id() + '?tab=members'" />
      <main class="nx-page">
        <section class="nx-card stack">
          <p class="hint">One member on each line: name, mobile, email. Or a CSV with headings such as Name, Mobile, Email, Address, Member number, Member ID, Nominee, Relation, Notes.</p>
          <div class="nx-field"><label for="i-text">Members</label><textarea id="i-text" rows="8" placeholder="Name, mobile number" [value]="text()" (input)="text.set(val($event))"></textarea></div>
          <label class="nx-btn sm outline"><ion-icon name="document-outline"></ion-icon> Choose a CSV file<input type="file" hidden accept=".csv,text/csv,text/plain" (change)="file($event)" /></label>
        </section>
        @if (text().trim()) {
          @if (parsed().error; as e) { <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ e }}</span></div> }
          @else {
            <div class="nx-section-head"><h2>{{ parsed().rows.length }} to add, {{ free() }} seats free</h2></div>
            <div class="nx-list">@for (r of parsed().rows; track $index) { <div class="nx-row"><span class="body"><span class="title">{{ r['full_name'] }}</span><span class="sub">{{ r['mobile'] || 'No mobile number' }}</span></span></div> }</div>
          }
        }
        @if (error(); as e) { <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ e }} Nobody was added.</span></div> }
        <button class="nx-btn" type="button" (click)="save()" [disabled]="busy() || !!parsed().error">{{ busy() ? 'Adding…' : 'Add all' }}</button>
      </main>
    </ion-content>
  `,
})
export class ChitImportPage extends ChitScreen {
  readonly id = input('');
  readonly text = signal('');
  readonly parsed = computed(() => parseMembers(this.text()));
  readonly free = computed(() => { const g = this.svc.group(this.id()); return g ? g.members_count - g.members.length : 0; });

  async file(ev: Event): Promise<void> {
    const el = ev.target as HTMLInputElement;
    const f = el.files?.[0];
    el.value = '';
    if (!f) return;
    if (f.size > 500_000) return this.error.set('That file is too large for a member list.');
    this.text.set((await f.text()).replace(/^\uFEFF/, ''));
  }

  async save(): Promise<void> {
    const rows = this.parsed().rows.map((r) => ({ ...r, mobile: r['mobile'] ? (normalizePhone(r['mobile']) ?? r['mobile']) : '' }));
    if (await this.act(() => this.svc.importMembers(this.id(), rows), `${rows.length} members added`)) await this.back(`/chit-groups/${this.id()}?tab=members`);
  }
}
