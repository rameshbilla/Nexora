import { ChangeDetectionStrategy, Component, computed, inject, Injectable, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { StoredDocument } from '../../shared/models/domain';
import { ThumbComponent } from '../../shared/ui/thumb.component';
import { FinanceFilesService } from '../money/shared/finance-files.service';

/** The first image attached to each event (by upload time). */
@Injectable({ providedIn: 'root' })
export class EventThumbsService {
  private readonly files = inject(FinanceFilesService);

  firstImage(eventId: string): StoredDocument | null {
    return this.files.firstImage('calendar_event', eventId);
  }
}

/** An event's tile: its first photo when it has one, otherwise the category icon. */
@Component({
  selector: 'nx-event-thumb',
  imports: [IonIcon, ThumbComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nx-thumb [src]="src()"><span [class]="'nx-tile ' + color()"><ion-icon [name]="icon()"></ion-icon></span></nx-thumb>
  `,
  styles: `:host { display: contents; }`,
})
export class EventThumbComponent {
  private readonly thumbs = inject(EventThumbsService);
  readonly eventId = input.required<string>();
  readonly icon = input.required<string>();
  readonly color = input.required<string>();
  readonly src = computed(() => {
    const doc = this.thumbs.firstImage(this.eventId());
    return doc ? { doc } : null;
  });
}
