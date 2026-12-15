import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { chitError, defaultEndDate } from '../../shared/domain/chit';
import { todayIso } from '../../shared/domain/day-math';
import { parseRupees } from '../../shared/domain/money';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { rupeesText } from '../money/shared/fin-ui';
import { ChitsService } from './chits.service';

const int = (v: string): number | null => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);

/** Create or edit a chit. */
@Component({
  selector: 'nx-chit-form',
  imports: [IonContent, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id ? 'Edit chit' : 'New chit'" [fallback]="id ? '/chits/' + id : '/chits'" />
      <main class="nx-page">
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="nx-field"><label for="cf-name">Chit name</label><input id="cf-name" formControlName="name" maxlength="80" placeholder="e.g. Office chit" /></div>
          <div class="nx-field"><label for="cf-org">Chit company or organiser</label><input id="cf-org" formControlName="organizer" maxlength="80" /></div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="cf-value">Total chit value (₹)</label><input id="cf-value" formControlName="value" inputmode="decimal" (change)="suggestInstallment()" /></div>
            <div class="nx-field"><label for="cf-months">Number of months</label><input id="cf-months" formControlName="months" inputmode="numeric" (change)="suggestInstallment(); suggestEnd()" /></div>
            <div class="nx-field"><label for="cf-inst">Monthly instalment (₹)</label><input id="cf-inst" formControlName="installment" inputmode="decimal" /></div>
            <div class="nx-field"><label for="cf-due">Payment due day</label><input id="cf-due" formControlName="dueDay" inputmode="numeric" placeholder="1–31" (change)="suggestEnd()" /></div>
            <div class="nx-field"><label for="cf-start">Start date</label><input id="cf-start" type="date" formControlName="start" (change)="suggestEnd()" /></div>
            <div class="nx-field"><label for="cf-end">End date</label><input id="cf-end" type="date" formControlName="end" /></div>
            <div class="nx-field"><label for="cf-members">Total members</label><input id="cf-members" formControlName="members" inputmode="numeric" /></div>
            <div class="nx-field"><label for="cf-no">My member number</label><input id="cf-no" formControlName="memberNo" inputmode="numeric" /></div>
          </div>
          <fieldset class="nx-card group">
            <legend>Auction / payout</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="cf-pm">Payout month</label><input id="cf-pm" formControlName="payoutMonth" inputmode="numeric" placeholder="If you took the chit" /></div>
              <div class="nx-field"><label for="cf-pa">Payout received (₹)</label><input id="cf-pa" formControlName="payoutAmount" inputmode="decimal" /></div>
            </div>
            <div class="nx-field"><label for="cf-pd">Payout date</label><input id="cf-pd" type="date" formControlName="payoutDate" /></div>
            <div class="nx-field"><label for="cf-an">Auction details</label><input id="cf-an" formControlName="auctionNotes" maxlength="500" placeholder="e.g. Auction on the 1st Sunday" /></div>
          </fieldset>
          <fieldset class="nx-card group">
            <legend>Reminders</legend>
            <label class="check"><input type="checkbox" formControlName="remindersOn" /> Remind me before each instalment</label>
            <div class="days">
              @for (d of leadOptions; track d) {
                <label class="check"><input type="checkbox" [checked]="lead().includes(d)" (change)="toggleLead(d, $any($event.target).checked)" [disabled]="!form.controls.remindersOn.value" /> {{ d === 0 ? 'On the due date' : d + (d === 1 ? ' day' : ' days') + ' before' }}</label>
              }
            </div>
          </fieldset>
          <div class="nx-field"><label for="cf-notes">Notes</label><textarea id="cf-notes" formControlName="notes" rows="3" maxlength="2000"></textarea></div>
          @if (problem()) { <p class="err" role="alert">{{ problem() }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save chit' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .group { border: 0; display: flex; flex-direction: column; gap: 12px; margin: 0; }
    legend { font: 600 14px var(--nx-font-display); padding: 0; margin-bottom: 8px; float: left; width: 100%; }
    .days { display: flex; flex-direction: column; gap: 8px; padding-left: 4px; }
    .check { display: flex; gap: 10px; align-items: center; font-size: 14px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .err { color: var(--nx-danger); font-size: 13px; margin: 0; }
  `,
})
export class ChitFormPage implements OnInit {
  private readonly svc = inject(ChitsService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id');
  readonly leadOptions = [7, 3, 1, 0];
  readonly lead = signal<number[]>([3, 0]);
  readonly busy = signal(false);
  readonly problem = signal<string | null>(null);
  private endTouched = false;

  readonly form = inject(NonNullableFormBuilder).group({
    name: ['', Validators.required],
    organizer: [''],
    value: [''],
    months: [''],
    installment: [''],
    dueDay: [''],
    start: [todayIso()],
    end: [''],
    members: [''],
    memberNo: [''],
    payoutMonth: [''],
    payoutAmount: [''],
    payoutDate: [''],
    auctionNotes: [''],
    remindersOn: [true],
    notes: [''],
  });

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    this.form.controls.end.valueChanges.subscribe(() => (this.endTouched = true));
    if (!this.id) return;
    const c = this.svc.byId(this.id);
    if (!c) return;
    this.form.patchValue({
      name: c.name,
      organizer: c.organizer,
      value: rupeesText(c.chit_value),
      months: String(c.months),
      installment: rupeesText(c.installment),
      dueDay: String(c.due_day),
      start: c.start_date,
      end: c.end_date,
      members: String(c.members),
      memberNo: c.my_member_no ? String(c.my_member_no) : '',
      payoutMonth: c.payout_month ? String(c.payout_month) : '',
      payoutAmount: rupeesText(c.payout_amount),
      payoutDate: c.payout_date ?? '',
      auctionNotes: c.auction_notes,
      remindersOn: c.reminders_on,
      notes: c.notes,
    });
    this.lead.set([...c.remind_days]);
    this.endTouched = true;
  }

  /** Instalment = value ÷ months, when not entered yet. */
  suggestInstallment(): void {
    const v = parseRupees(this.form.controls.value.value);
    const m = int(this.form.controls.months.value);
    if (v && m && !this.form.controls.installment.value) this.form.controls.installment.setValue(rupeesText(Math.round(v / m)));
  }

  suggestEnd(): void {
    if (this.endTouched && this.form.controls.end.value) return;
    const m = int(this.form.controls.months.value);
    const day = int(this.form.controls.dueDay.value);
    const start = this.form.controls.start.value;
    if (m && day && start) {
      this.form.controls.end.setValue(defaultEndDate({ months: m, installment: 1, start_date: start, due_day: day }), { emitEvent: false });
    }
  }

  toggleLead(d: number, on: boolean): void {
    this.lead.update((l) => (on ? [...new Set([...l, d])].sort((a, b) => b - a) : l.filter((x) => x !== d)));
  }

  async save(): Promise<void> {
    if (this.busy()) return;
    const v = this.form.getRawValue();
    const months = int(v.months);
    const dueDay = int(v.dueDay);
    const draft = {
      name: v.name,
      chit_value: parseRupees(v.value),
      months,
      installment: parseRupees(v.installment),
      start_date: v.start,
      end_date: v.end || (months && dueDay ? defaultEndDate({ months, installment: 1, start_date: v.start, due_day: dueDay }) : v.start),
      due_day: dueDay,
      members: int(v.members),
      my_member_no: v.memberNo.trim() ? int(v.memberNo) : null,
      payout_month: v.payoutMonth.trim() ? int(v.payoutMonth) : null,
    };
    const problem = chitError(draft) ?? (v.payoutAmount.trim() && parseRupees(v.payoutAmount) === null ? 'Enter the payout amount like 85000.' : null);
    this.problem.set(problem);
    if (problem) return;
    this.busy.set(true);
    try {
      const row = {
        name: draft.name.trim(),
        organizer: v.organizer.trim(),
        chit_value: draft.chit_value!,
        months: draft.months!,
        installment: draft.installment!,
        start_date: draft.start_date,
        end_date: draft.end_date,
        due_day: draft.due_day!,
        members: draft.members!,
        my_member_no: draft.my_member_no,
        payout_month: draft.payout_month,
        payout_amount: v.payoutAmount.trim() ? parseRupees(v.payoutAmount) : null,
        payout_date: v.payoutDate || null,
        auction_notes: v.auctionNotes.trim(),
        notes: v.notes.trim(),
        remind_days: this.lead(),
        reminders_on: v.remindersOn,
        closed: false,
      };
      if (this.id) {
        const { closed: _, ...patch } = row;
        await this.svc.update(this.id, patch);
        await this.toast.show('Chit saved', 'success');
        await this.nav.navigateBack(['/chits', this.id]);
      } else {
        const c = await this.svc.create(row);
        await this.toast.show('Chit added', 'success');
        await this.nav.navigateForward(['/chits', c.id], { replaceUrl: true });
      }
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
