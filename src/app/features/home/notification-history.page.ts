import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { byDay, splitNotifications } from '../../shared/domain/notification-split';
import { AppNotification } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { SwipeDeleteDirective } from '../../shared/ui/swipe-delete.directive';

const TIME = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Notifications read more than a day ago (Profile → Notifications). Kept until the user deletes them. */
@Component({
  selector: 'nx-notification-history',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, SwipeDeleteDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Notification history" fallback="/settings/notifications">
        @if (items().length) { <button class="nx-icon-btn" type="button" (click)="confirmAll.set(true)" aria-label="Delete all"><ion-icon name="trash-outline"></ion-icon></button> }
      </nx-back-header>
      <main class="nx-page">
        <p class="nx-muted intro">Notifications you read more than a day ago. They stay here until you delete them. Swipe one left to delete it.</p>
        @if (confirmAll()) {
          <div class="nx-card warnbox" role="alertdialog" aria-label="Confirm delete all">
            <p>Delete all {{ items().length }} old notifications?</p>
            <div class="nx-grid-2">
              <button class="nx-btn danger" type="button" (click)="removeAll()">Delete all</button>
              <button class="nx-btn outline" type="button" (click)="confirmAll.set(false)">Cancel</button>
            </div>
          </div>
        }
        @for (g of groups(); track g.label) {
          <section [attr.aria-label]="g.label">
            <h2 class="day">{{ g.label }}</h2>
            <div class="nx-list">
              @for (n of g.items; track n.id) {
                <div class="itemrow" nxSwipeDelete (swipeDelete)="remove(n)">
                  <button class="nx-row" type="button" (click)="open(n)">
                    <span class="nx-tile violet"><ion-icon name="notifications-outline"></ion-icon></span>
                    <span class="body"><span class="title">{{ n.title }}</span><span class="sub">{{ n.body }}</span></span>
                    <span class="nx-muted when">{{ time(n.sent_at) }}</span>
                  </button>
                  <button class="del" type="button" (click)="remove(n)" [attr.aria-label]="'Delete ' + n.title"><ion-icon name="close"></ion-icon></button>
                </div>
              }
            </div>
          </section>
        } @empty {
          <nx-empty-state icon="time-outline" title="No old notifications" text="Notifications you read more than a day ago appear here." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .intro { font-size: 12.5px; margin: 0; }
    .day { font: 600 13px var(--nx-font-display); color: var(--nx-muted); margin: 4px 2px 8px; text-transform: uppercase; letter-spacing: .04em; }
    .itemrow { position: relative; }
    .itemrow .nx-row { width: 100%; padding-right: 40px; text-align: left; }
    .when { font-size: 12px; white-space: nowrap; }
    .del { position: absolute; top: 8px; right: 6px; width: 28px; height: 28px; border-radius: 50%; border: 0; background: var(--nx-surface-2); color: var(--nx-muted); display: grid; place-items: center; }
    .warnbox p { margin: 0 0 12px; }
  `,
})
export class NotificationHistoryPage implements OnInit {
  private readonly store = inject(DataStore);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  readonly confirmAll = signal(false);
  readonly items = computed(() => splitNotifications(this.store.notifications.items()).history);
  readonly groups = computed(() => byDay(this.items()));

  ngOnInit(): void {
    void this.store.notifications.load();
  }

  time(iso: string): string {
    return TIME.format(new Date(iso));
  }

  async open(n: AppNotification): Promise<void> {
    await this.router.navigateByUrl(n.link || `/notifications/${n.id}`);
  }

  async remove(n: AppNotification): Promise<void> {
    try {
      await this.store.notifications.remove(n.id);
      await this.toast.show('Notification deleted', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async removeAll(): Promise<void> {
    const list = this.items();
    this.confirmAll.set(false);
    try {
      for (const n of list) await this.store.notifications.remove(n.id);
      await this.toast.show(`${list.length} notifications deleted`, 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
