import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { newestFirst } from '../../shared/domain/dates';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { AppNotification } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { ShortDatePipe } from '../../shared/ui/pipes';

@Component({
  selector: 'nx-notifications',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Notifications" fallback="/tabs/home" />
      <main class="nx-page">
        <div class="nx-list">
          @for (n of items(); track n.id) {
            <button class="nx-row" type="button" (click)="open(n)" [class.unread]="!n.read_at">
              <span class="nx-tile violet"><ion-icon name="notifications-outline"></ion-icon></span>
              <span class="body"><span class="title">{{ n.title }}</span><span class="sub">{{ n.body }}</span></span>
              <span class="nx-muted when">{{ n.sent_at | shortDate }}</span>
            </button>
          } @empty {
            <nx-empty-state icon="notifications-off-outline" title="No notifications" text="Reminders and alerts appear here." />
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `.when { font-size: 12px; } .unread .title { color: var(--nx-primary); }`,
})
export class NotificationsPage implements OnInit {
  readonly store = inject(DataStore);
  private readonly router = inject(Router);
  /** Latest first by when it was sent. */
  readonly items = computed(() => newestFirst(this.store.notifications.items(), (n) => n.sent_at));

  ngOnInit(): void {
    void this.store.notifications.load();
  }

  async open(n: AppNotification): Promise<void> {
    if (!n.read_at) await this.store.notifications.patch(n.id, { read_at: new Date().toISOString() }).catch(() => undefined);
    // Messages without a screen of their own (e.g. from the admin) open in full.
    await this.router.navigateByUrl(n.link || `/notifications/${n.id}`);
  }
}
