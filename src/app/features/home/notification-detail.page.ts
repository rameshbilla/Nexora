import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';

const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The full text of a notification that has no screen of its own (e.g. a message from the admin). */
@Component({
  selector: 'nx-notification-detail',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Notification" fallback="/notifications" />
      <main class="nx-page">
        @if (note(); as n) {
          <article class="nx-card msg">
            <span class="head"><ion-icon name="notifications-outline"></ion-icon><h1>{{ n.title }}</h1></span>
            <span class="nx-muted when">{{ fmt(n.sent_at) }}</span>
            @if (n.body) { <p>{{ n.body }}</p> }
          </article>
        } @else {
          <nx-empty-state icon="notifications-off-outline" title="Notification not found" text="It may have been removed." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .msg { display: grid; gap: 8px; }
    .head { display: flex; gap: 10px; align-items: center; }
    .head ion-icon { font-size: 22px; color: var(--nx-primary); flex: none; }
    h1 { font: 700 17px var(--nx-font-display); margin: 0; }
    .when { font-size: 12px; }
    p { margin: 4px 0 0; white-space: pre-wrap; line-height: 1.5; }
  `,
})
export class NotificationDetailPage implements OnInit {
  private readonly store = inject(DataStore);
  readonly id = input.required<string>();
  readonly note = computed(() => this.store.notifications.items().find((n) => n.id === this.id()) ?? null);

  async ngOnInit(): Promise<void> {
    await this.store.notifications.load().catch(() => undefined);
    const n = this.note();
    if (n && !n.read_at) await this.store.notifications.patch(n.id, { read_at: new Date().toISOString() }).catch(() => undefined);
  }

  fmt(iso: string): string {
    return when.format(new Date(iso));
  }
}
