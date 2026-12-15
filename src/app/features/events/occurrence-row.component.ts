import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EventThumbComponent } from './event-thumb.component';
import { todayIso } from '../../shared/domain/day-math';
import { daysAway, Occurrence, STATUS_LABEL } from '../../shared/domain/events';
import { ShortDatePipe } from '../../shared/ui/pipes';

/** One event occurrence in a list (opens that occurrence). */
@Component({
  selector: 'nx-occ-row',
  imports: [RouterLink, ShortDatePipe, EventThumbComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let o = occ();
    <a class="nx-row" [routerLink]="['/events', o.event.id]" [queryParams]="{ on: o.original }">
      <nx-event-thumb [eventId]="o.event.id" [icon]="o.info.icon" [color]="o.info.color" />
      <span class="body">
        <span class="title">{{ o.title }}</span>
        <span class="sub">{{ o.date | shortDate }}{{ showYear() ? ' ' + o.date.slice(0, 4) : '' }} · {{ when() }}{{ o.badge ? ' · ' + o.badge : '' }}{{ o.startTime ? ' · ' + o.startTime : '' }}</span>
        @if (o.location) { <span class="sub">{{ o.location }}</span> }
      </span>
      <span class="trail"><span class="nx-pill" [class.ok]="o.status === 'completed'" [class.bad]="o.status === 'missed'" [class.warn]="o.status === 'cancelled'" [class.info]="o.status === 'upcoming'">{{ label[o.status] }}</span></span>
    </a>
  `,
})
export class OccurrenceRowComponent {
  readonly occ = input.required<Occurrence>();
  readonly showYear = input(false);
  readonly label = STATUS_LABEL;
  readonly when = computed(() => daysAway(this.occ().date, todayIso()));
}
