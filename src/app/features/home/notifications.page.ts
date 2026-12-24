import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { splitNotifications } from '../../shared/domain/notification-split';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { AppNotification } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { ShortDatePipe } from '../../shared/ui/pipes';

@Component({
  selector: 'nx-notifications',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Notifications" fallback="/tabs/home">
        @if (unread() > 0) { <button class="nx-btn sm ghost" type="button" (click)="readAll()">Mark all read</button> }
      </nx-back-header>
      <main class="nx-page">
        <div class="nx-list">
          @for (n of items(); track n.id) {
            <button class="nx-row" type="button" (click)="open(n)" [class.unread]="!n.read_at">
              <span class="nx-tile violet"><ion-icon name="notifications-outline"></ion-icon></span>
              <span class="body"><span class="title">{{ n.title }}</span><span class="sub">{{ n.body }}</span></span>
              <span class="nx-muted when">{{ n.sent_at | shortDate }}</span>
            </button>
          } @empty {
            <nx-empty-state icon="notifications-off-outline" title="You're all caught up" text="New reminders and alerts appear here. Ones you read more than a day ago move to Profile → Notifications." />
          }
        </div>
        @if (historyCount() > 0) {
          <a class="nx-card older" routerLink="/notifications/history">
            <span class="nx-tile blue"><ion-icon name="time-outline"></ion-icon></span>
            <span class="body"><b>Older notifications</b><span class="nx-muted">{{ historyCount() }} read more than a day ago · kept until you delete them</span></span>
            <ion-icon name="chevron-forward"></ion-icon>
          </a>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .when { font-size: 12px; }
    .unread .title { color: var(--nx-primary); }
    .unread { box-shadow: inset 3px 0 0 var(--nx-primary), var(--nx-shadow-card); }
    .older { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; }
    .older .body { flex: 1; display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .older .nx-muted { font-size: 12px; }
  `,
})
export class NotificationsPage implements OnInit {
  readonly store = inject(DataStore);
  private readonly router = inject(Router);
  private readonly split = computed(() => splitNotifications(this.store.notifications.items()));
  /** Unread, and read in the last day. Latest first. */
  readonly items = computed(() => this.split().recent);
  readonly historyCount = computed(() => this.split().history.length);
  readonly unread = computed(() => this.items().filter((n) => !n.read_at).length);

  async readAll(): Promise<void> {
    const at = new Date().toISOString();
    for (const n of this.items()) if (!n.read_at) await this.store.notifications.patch(n.id, { read_at: at }).catch(() => undefined);
  }

  ngOnInit(): void {
    void this.store.notifications.load();
  }

  async open(n: AppNotification): Promise<void> {
    if (!n.read_at) await this.store.notifications.patch(n.id, { read_at: new Date().toISOString() }).catch(() => undefined);
    // Messages without a screen of their own (e.g. from the admin) open in full.
    await this.router.navigateByUrl(n.link || `/notifications/${n.id}`);
  }
}
