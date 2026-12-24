import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, OnInit, signal } from '@angular/core';
import { IonIcon, IonLabel, IonTabBar, IonTabButton, IonTabs } from '@ionic/angular';
import { SessionBootstrapService } from '../../core/startup/session-bootstrap.service';
import { MessagesService } from '../messages/messages.service';

const TABS = ['home', 'messages', 'finance', 'calendar', 'profile'];
/** Component selector of each tab's page. */
const PAGE: Record<string, string> = { home: 'home', messages: 'messages', finance: 'transactions', calendar: 'calendar', profile: 'profile' };

@Component({
  selector: 'nx-tabs',
  imports: [IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-tabs (ionTabsDidChange)="changed($event.tab)">
      <ion-tab-bar slot="bottom" class="nx-float-bar" [style.--i]="index()">
        <span class="pill" aria-hidden="true"></span>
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
    /* A floating bar; a pill slides under the selected tab and its icon gives a little bounce. */
    ion-tab-bar.nx-float-bar {
      --background: transparent;
      position: relative;
      margin: 0 12px calc(10px + env(safe-area-inset-bottom, 0px));
      padding: 6px;
      height: 64px;
      border-radius: 24px;
      background: color-mix(in srgb, var(--nx-surface) 88%, transparent);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      box-shadow: 0 10px 30px rgba(var(--nx-primary-rgb), .16), 0 1px 0 rgba(255,255,255,.4) inset;
      border: 1px solid color-mix(in srgb, var(--nx-line) 70%, transparent);
    }
    .pill {
      position: absolute;
      top: 6px;
      bottom: 6px;
      left: 6px;
      width: calc((100% - 12px) / 5);
      border-radius: 18px;
      background: var(--nx-primary-soft);
      box-shadow: 0 4px 14px rgba(var(--nx-primary-rgb), .18);
      transform: translateX(calc(var(--i, 0) * 100%));
      transition: transform .42s cubic-bezier(.34, 1.4, .64, 1);
      pointer-events: none;
    }
    ion-tab-button { position: relative; z-index: 1; --background: transparent; --ripple-color: transparent; border-radius: 18px; }
    ion-tab-button.tab-selected ion-icon { animation: nx-bounce .45s cubic-bezier(.34, 1.56, .64, 1); }
    ion-tab-button.tab-selected ion-label { font-weight: 600; }
    .tab-dot { position: absolute; top: 8px; left: calc(50% + 8px); width: 8px; height: 8px; border-radius: 50%; background: var(--nx-danger); box-shadow: 0 0 0 2px var(--nx-surface); }
    @media (prefers-reduced-motion: reduce) { .pill { transition: none; } }
  `,
})
export class TabsPage implements OnInit {
  private readonly bootstrap = inject(SessionBootstrapService);
  private readonly messages = inject(MessagesService);
  readonly unread = computed(() => this.messages.unreadTotal());
  readonly index = signal(0);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Moves the pill and slides the new tab in from its side. */
  changed(tab: string): void {
    const next = Math.max(0, TABS.indexOf(tab));
    const prev = this.index();
    this.index.set(next);
    if (next === prev) return;
    requestAnimationFrame(() => {
      // The Calendar keeps its look: no slide there.
      const page = tab === 'calendar' ? null : this.host.nativeElement.querySelector<HTMLElement>(`nx-${PAGE[tab] ?? tab}`);
      if (!page) return;
      const cls = next > prev ? 'nx-tab-in-right' : 'nx-tab-in-left';
      page.classList.remove('nx-tab-in-right', 'nx-tab-in-left');
      void page.offsetWidth;
      page.classList.add(cls);
      setTimeout(() => page.classList.remove(cls), 400);
    });
  }

  ngOnInit(): void {
    void this.bootstrap.start();
    void this.messages.load();
  }
}
