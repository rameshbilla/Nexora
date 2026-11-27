import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { IonIcon, IonLabel, IonTabBar, IonTabButton, IonTabs } from '@ionic/angular';
import { SessionBootstrapService } from '../../core/startup/session-bootstrap.service';
import { MessagesService } from '../messages/messages.service';

@Component({
  selector: 'nx-tabs',
  imports: [IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-tabs>
      <ion-tab-bar slot="bottom">
        <ion-tab-button tab="home" href="/tabs/home">
          <ion-icon name="home-outline" aria-hidden="true"></ion-icon>
          <ion-label>Home</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="messages" href="/tabs/messages">
          <ion-icon name="chatbox-ellipses-outline" aria-hidden="true"></ion-icon>
          <ion-label>Messages</ion-label>
          @if (unread() > 0) {
            <span class="tab-dot" [attr.aria-label]="unread() + ' unread'"></span>
          }
        </ion-tab-button>
        <ion-tab-button tab="finance" href="/tabs/finance">
          <ion-icon name="wallet-outline" aria-hidden="true"></ion-icon>
          <ion-label>Finance</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="calendar" href="/tabs/calendar">
          <ion-icon name="calendar-outline" aria-hidden="true"></ion-icon>
          <ion-label>Calendar</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="profile" href="/tabs/profile">
          <ion-icon name="person-circle-outline" aria-hidden="true"></ion-icon>
          <ion-label>Profile</ion-label>
        </ion-tab-button>
      </ion-tab-bar>
    </ion-tabs>
  `,
  styles: `
    ion-tab-button { position: relative; }
    .tab-dot { position: absolute; top: 8px; left: calc(50% + 8px); width: 8px; height: 8px; border-radius: 50%; background: var(--nx-danger); }
  `,
})
export class TabsPage implements OnInit {
  private readonly bootstrap = inject(SessionBootstrapService);
  private readonly messages = inject(MessagesService);
  readonly unread = computed(() => this.messages.unreadTotal());

  ngOnInit(): void {
    void this.bootstrap.start();
    void this.messages.load();
  }
}
