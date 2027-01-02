import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { monthName, REQUEST_NOTICE } from '../../shared/domain/chit-group';
import { todayIso } from '../../shared/domain/day-math';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { LongDatePipe } from '../../shared/ui/pipes';
import { FinSheetComponent } from '../money/shared/fin-ui';
import { PortalService } from './portal.service';

/** Asks for a coming month. The server checks everything again; nothing is allotted here. */
@Component({
  selector: 'nx-portal-chit-request',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, LongDatePipe, FinSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <nx-back-header title="Request lifting" [fallback]="'/portal/chits/' + id()" />
      <main class="nx-page">
        @if (v(); as x) {
          <form class="nx-form" (submit)="$event.preventDefault(); check()" novalidate>
            <section class="nx-card"><dl class="nx-kv wide"><dt>Name</dt><dd>{{ x.chit.member.full_name }}</dd><dt>Member ID</dt><dd>{{ x.chit.member.member_code }}</dd><dt>Chit group</dt><dd>{{ x.chit.group.name }} ({{ x.chit.group.code }})</dd></dl></section>
            <fieldset class="months"><legend>Month you want</legend>
              @for (c of months(); track c.id) {
                <label [class.off]="c.block" [class.on]="picked() === c.id"><input type="radio" name="month" [value]="c.id" [disabled]="!!c.block" [checked]="picked() === c.id" (change)="pick(c.id)" /><span class="grow"><b>{{ month(c.month) }}</b><small>{{ c.block ?? 'Lifting date ' + (c.auction_date | longDate) }}</small></span></label>
              } @empty { <p class="hint">No months are left in this group.</p> }
            </fieldset>
            @if (second().length) { <div class="nx-field"><label for="lr-alt">Preferred month if that one is not possible (optional)</label><select id="lr-alt" (change)="alt.set($any($event.target).value)"><option value="" [selected]="!alt()">None</option>@for (c of second(); track c.id) { <option [value]="c.id" [selected]="c.id === alt()">{{ month(c.month) }}</option> }</select></div> }
            <div class="nx-field"><label for="lr-why">Reason for the request</label><textarea id="lr-why" rows="3" maxlength="500" [value]="reason()" (input)="reason.set($any($event.target).value)"></textarea></div>
            <div class="nx-field"><label for="lr-rem">Remarks (optional)</label><textarea id="lr-rem" rows="2" maxlength="500" [value]="remarks()" (input)="remarks.set($any($event.target).value)"></textarea></div>
            <details class="nx-card"><summary>Terms and conditions</summary><p class="ct-terms">{{ x.chit.group.terms }}</p></details>
            <label class="check"><input type="checkbox" [checked]="accepted()" (change)="accepted.set($any($event.target).checked)" /> I accept the terms and conditions of this chit group.</label>
            <div class="nx-banner info"><ion-icon name="information-circle-outline"></ion-icon><span>{{ notice }}</span></div>
            @if (error(); as e) { <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ e }}</span></div> }
            <button class="nx-btn" type="submit" [disabled]="busy() || !x.open.length">Submit request</button>
          </form>
        } @else if (svc.error()) { <nx-error-state [message]="svc.error()!"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @else if (!svc.loaded()) { <nx-skeleton-list /> } @else { <nx-empty-state icon="people-outline" title="Chit group not found" text="It is not linked to your account." /> }
      </main>
    </ion-content>
    @if (confirming(); as chosen) {
      <nx-fin-sheet title="Submit this request?" (closed)="confirming.set('')"><p class="t">You are asking to lift in <b>{{ chosen }}</b>.</p><p class="t">{{ notice }}</p>
        <div class="nx-grid-2"><button class="nx-btn outline" type="button" (click)="confirming.set('')">Go back</button><button class="nx-btn tall" type="button" [disabled]="busy()" (click)="send()">{{ busy() ? 'Sending…' : 'Submit' }}</button></div></nx-fin-sheet>
    }
  `,
  styles: `
    .months { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; } legend { font-size: 13px; color: var(--nx-muted); padding: 0 0 6px; }
    .months label { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 14px; border: 1.5px solid var(--nx-line); background: var(--nx-surface); cursor: pointer; } .months label.on { border-color: var(--nx-primary); } .months label.off { opacity: .68; cursor: not-allowed; }
    .months input { width: 20px; height: 20px; accent-color: var(--nx-primary); flex: none; } .months small { display: block; font-size: 12.5px; color: var(--nx-muted); } summary { cursor: pointer; font-weight: 600; } details p { margin-top: 10px; } .t { margin: 0; font-size: 14px; line-height: 1.5; } .tall { height: 48px; }
  `,
})
export class PortalChitRequestPage {
  readonly svc = inject(PortalService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);
  readonly id = input('');
  /** Chosen in the schedule. */
  readonly preset = input<string | undefined>(undefined, { alias: 'month' });
  readonly notice = REQUEST_NOTICE;
  readonly month = monthName;
  readonly reason = signal('');
  readonly remarks = signal('');
  readonly alt = signal('');
  readonly accepted = signal(false);
  readonly confirming = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  readonly v = computed(() => this.svc.chit(this.id()));
  readonly picked = linkedSignal(() => this.v()?.open.find((c) => c.id === this.preset())?.id ?? '');
  /** From this month on; months that cannot be asked for stay visible with the reason. */
  readonly months = computed(() => (this.v()?.chit.cycles ?? []).filter((c) => c.month.slice(0, 7) >= todayIso().slice(0, 7)));
  readonly second = computed(() => (this.picked() ? (this.v()?.open ?? []).filter((c) => c.id !== this.picked()) : []));
  readonly name = computed(() => { const c = this.months().find((x) => x.id === this.picked()); return c ? monthName(c.month) : ''; });

  constructor() {
    void this.svc.ensure();
  }
  pick(id: string): void {
    this.picked.set(id);
    if (this.alt() === id) this.alt.set('');
  }
  check(): void {
    const bad = !this.picked() ? 'Choose the month you want.' : this.reason().trim().length < 3 ? 'Write the reason for your request.' : !this.accepted() ? 'Accept the terms and conditions first.' : null;
    this.error.set(bad);
    if (!bad) this.confirming.set(this.name());
  }
  async send(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.requestLifting({ group: this.id(), cycle: this.picked(), alt: this.alt() || null, reason: this.reason().trim(), remarks: this.remarks().trim(), accepted: this.accepted() });
      await this.toast.show('Request submitted', 'success');
      await this.nav.navigateForward('/portal/chit-requests', { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not send the request. Please try again.');
      void this.svc.load();
    } finally {
      this.confirming.set('');
      this.busy.set(false);
    }
  }
}
