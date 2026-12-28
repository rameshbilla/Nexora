import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { IonContent } from '@ionic/angular';
import { fromIsoDate, monthLabel } from '../../shared/domain/dates';
import { daysAway } from '../../shared/domain/events';
import { todayIso } from '../../shared/domain/day-math';
import { Holiday, HOLIDAY_LABEL, HOLIDAY_YEARS, holidaysBetween, holidaysOf } from '../../shared/domain/holidays';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

const DAY = new Intl.DateTimeFormat('en-IN', { weekday: 'long' });

/** Every Indian holiday of a year, by month. */
@Component({
  selector: 'nx-holidays',
  imports: [IonContent, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Indian holidays" fallback="/tabs/calendar" />
      <main class="nx-page">
        <div class="nx-segment" role="tablist" aria-label="Year">
          @for (y of years; track y) { <button type="button" role="tab" [class.active]="year() === y" [attr.aria-selected]="year() === y" (click)="year.set(y)">{{ y }}</button> }
        </div>
        <label class="opt"><input type="checkbox" role="switch" [checked]="optional()" (change)="optional.set($any($event.target).checked)" /> Show optional holidays</label>
        @if (next(); as n) { <div class="nx-banner info"><span>Next: <b>{{ n.name }}</b>, {{ away(n.date).toLowerCase() }}</span></div> }
        @for (m of months(); track m.label) {
          <section class="nx-card"><h2>{{ m.label }}</h2>
            @for (h of m.items; track h.date + h.name) {
              <div class="h" [class.past]="h.date < today">
                <b class="d" [class.pub]="h.kind === 'public'">{{ h.date.slice(8) }}</b>
                <span class="body"><span>{{ h.name }}</span><small>{{ weekday(h) }}</small></span>
                <span class="nx-pill" [class.bad]="h.kind === 'public'" [class.warn]="h.kind === 'optional'">{{ h.kind === 'public' ? 'Public' : 'Optional' }}</span>
              </div>
            }
          </section>
        }
        <p class="note">From the Central Government list for Delhi offices. {{ labels.public }}s close government offices; employees can choose from the optional ones. States and banks may differ, and Eid, Muharram and Milad-un-Nabi can move by a day with the moon.</p>
      </main>
    </ion-content>
  `,
  styles: `
    .opt { display: flex; gap: 8px; align-items: center; font-size: 13.5px; color: var(--nx-muted); } .opt input { width: 36px; height: 20px; accent-color: var(--nx-primary); }
    h2 { font: 600 15px var(--nx-font-display); margin: 0 0 4px; }
    .h { display: flex; gap: 12px; align-items: center; padding: 9px 0; } .h + .h { border-top: 1px solid var(--nx-line); }
    .past { opacity: .6; }
    .d { width: 38px; height: 38px; flex: none; border-radius: 12px; display: grid; place-items: center; background: var(--nx-warning-soft); color: var(--nx-warning); font-variant-numeric: tabular-nums; }
    .d.pub { background: var(--nx-danger-soft); color: var(--nx-danger); }
    .body { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 14px; } small { font-size: 12px; color: var(--nx-muted); }
    .note { margin: 0; font-size: 12px; color: var(--nx-muted); }
  `,
})
export class HolidaysPage {
  readonly today = todayIso();
  readonly years = HOLIDAY_YEARS;
  readonly labels = HOLIDAY_LABEL;
  readonly year = signal(Math.min(Math.max(Number(this.today.slice(0, 4)), HOLIDAY_YEARS[0]), HOLIDAY_YEARS[HOLIDAY_YEARS.length - 1]));
  readonly optional = signal(true);
  readonly months = computed(() => {
    const out: { label: string; items: Holiday[] }[] = [];
    for (const h of holidaysOf(this.year())) {
      if (h.kind === 'optional' && !this.optional()) continue;
      const label = monthLabel(fromIsoDate(h.date));
      if (out[out.length - 1]?.label !== label) out.push({ label, items: [] });
      out[out.length - 1].items.push(h);
    }
    return out;
  });
  readonly next = computed(() => holidaysBetween(this.today, `${Number(this.today.slice(0, 4)) + 1}-12-31`).find((h) => this.optional() || h.kind === 'public') ?? null);

  weekday(h: Holiday): string {
    return DAY.format(fromIsoDate(h.date));
  }

  away(d: string): string {
    return daysAway(d, this.today);
  }
}
