import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { MESSAGE_CATEGORIES } from '../../shared/domain/catalog';
import { shortDate } from '../../shared/domain/dates';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { messageHeadline } from '../../shared/domain/txn-label';
import { Message } from '../../shared/models/domain';
import { SwipeDeleteDirective } from '../../shared/ui/swipe-delete.directive';
import { ToastService } from '../../core/ui/toast.service';
import { ChannelFilter, MessagesService } from './messages.service';

@Component({
  selector: 'nx-messages',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, SwipeDeleteDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <header class="nx-header">
        <h1 class="nx-title">Messages</h1>
        <div class="actions">
          <button class="nx-icon-btn" type="button" (click)="refreshNow()" [disabled]="svc.refreshing()" aria-label="Refresh messages"><ion-icon name="refresh-outline" [class.nx-spin]="svc.refreshing()"></ion-icon></button>
          <button class="nx-icon-btn" type="button" (click)="toggleSearch()" aria-label="Search messages"><ion-icon name="search-outline"></ion-icon></button>
          <a class="nx-icon-btn" routerLink="/messages/bin" aria-label="Recycle bin"><ion-icon name="trash-bin-outline"></ion-icon></a>
          <button class="nx-icon-btn" type="button" (click)="showAccounts.set(!showAccounts())" [attr.aria-pressed]="showAccounts()" aria-label="Filter by mailbox"><ion-icon name="filter-outline"></ion-icon></button>
        </div>
      </header>

      <main class="nx-page">
        @if (searching()) {
          <div class="nx-field">
            <input id="msg-search" type="search" placeholder="Search sender, subject or text" [value]="term()" (input)="term.set($any($event.target).value)" autofocus aria-label="Search messages" />
          </div>
          <div class="nx-list">
            @for (m of results(); track m.id) {
              <div nxSwipeDelete (swipeDelete)="remove(m)">
              <a class="nx-row" [routerLink]="['/messages', m.id]" (click)="openResult()">
                <span class="nx-tile" [class]="'nx-tile ' + meta(m.category).color"><ion-icon [name]="meta(m.category).icon"></ion-icon></span>
                <span class="body"><span class="title">{{ headline(m) ?? m.subject }}</span><span class="sub">{{ m.sender }} · {{ date(m.received_at) }}</span></span>
              </a>
              </div>
            } @empty {
              @if (term().length >= 2) { <nx-empty-state icon="search-outline" title="No matches" text="Try a different word, like a bank or company name." /> }
            }
          </div>
        } @else {
          <div class="nx-segment" role="tablist" aria-label="Message source">
            @for (c of channels; track c.id) {
              <button type="button" role="tab" [class.active]="svc.channel() === c.id" [attr.aria-selected]="svc.channel() === c.id" (click)="svc.channel.set(c.id)">{{ c.label }}</button>
            }
          </div>

          @if (showAccounts()) {
            <div class="nx-chips" aria-label="Mailboxes">
              <button type="button" [class.on]="svc.account() === null" (click)="svc.account.set(null)">All inboxes</button>
              @for (a of svc.accounts(); track a.id) {
                <button type="button" [class.on]="svc.account() === a.id" (click)="svc.account.set(a.id)">{{ a.display_label }}</button>
              }
              <a class="add" routerLink="/settings/accounts">+ Connect</a>
            </div>
          }

          @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load(true)">Retry</button></nx-error-state> }

          @if (svc.loading()) {
            <nx-skeleton-list [count]="6" />
          } @else {
            <div class="nx-list">
              @if (svc.allSummary().total > 0) {
                <a class="nx-row" [routerLink]="['/messages/category', 'all']">
                  <span class="nx-tile blue"><ion-icon name="albums-outline"></ion-icon></span>
                  <span class="body"><span class="title">All messages</span><span class="sub">@if (svc.allSummary().latest; as l) {Latest: {{ l.sender }} · {{ date(l.received_at) }}, {{ clock(l.received_at) }}} @else {Newest first}</span></span>
                  @if (svc.allSummary().unread > 0) { <span class="nx-badge">{{ svc.allSummary().unread }}</span> }
                </a>
              }
              @for (c of svc.categories(); track c.slug) {
                <a class="nx-row" [routerLink]="c.slug === 'otp' ? '/messages/otp' : ['/messages/category', c.slug]">
                  <span class="nx-tile" [class]="'nx-tile ' + c.color"><ion-icon [name]="c.icon"></ion-icon></span>
                  <span class="body"><span class="title">{{ c.label }}</span><span class="sub">{{ c.slug === 'otp' ? '(Auto delete in 2 days)' : c.subtitle }}</span></span>
                  @if (c.slug === 'otp') {
                    @if (otpCount() > 0) { <span class="nx-badge">{{ otpCount() }}</span> }
                  } @else if (c.slug === 'spam') {
                    <span class="nx-badge plain">{{ c.total }}</span>
                  } @else if (c.unread > 0) {
                    <span class="nx-badge">{{ c.unread }}</span>
                  }
                </a>
              }
              @if (svc.otherSummary().total > 0) {
                <a class="nx-row" [routerLink]="['/messages/category', 'other']">
                  <span class="nx-tile teal"><ion-icon name="chatbubble-ellipses-outline"></ion-icon></span>
                  <span class="body"><span class="title">Other messages</span><span class="sub">{{ svc.otherSummary().subtitle }}</span></span>
                  @if (svc.otherSummary().unread > 0) { <span class="nx-badge plain">{{ svc.otherSummary().unread }}</span> }
                </a>
              }
              @if (!svc.categories().length && !svc.otherSummary().total) {
                <nx-empty-state icon="mail-open-outline" title="No messages yet" text="Connect an email account, or share a bank SMS to Nexora from your messages app.">
                  <a class="nx-btn sm" routerLink="/settings/accounts">Connect email</a>
                </nx-empty-state>
              }
            </div>
            <a class="nx-banner info share" routerLink="/share">
              <ion-icon name="share-social-outline"></ion-icon>
              <span>Got a bank SMS? Share it to Nexora or paste it here to add the transaction.</span>
            </a>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .nx-chips button.on { background: var(--nx-primary); color: var(--nx-primary-contrast); border-color: var(--nx-primary); }
    .nx-chips .add { flex: none; align-self: center; color: var(--nx-primary); font-size: 12.5px; font-weight: 600; text-decoration: none; padding: 6px 8px; }
    .share { text-decoration: none; color: var(--nx-ink); }
    .nx-spin { animation: nxSpin .8s linear infinite; }
    @keyframes nxSpin { to { transform: rotate(360deg); } }
  `,
})
export class MessagesPage implements OnInit {
  readonly svc = inject(MessagesService);
  private readonly toast = inject(ToastService);
  readonly channels: Array<{ id: ChannelFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'email', label: 'Email' },
    { id: 'sms', label: 'SMS' },
  ];
  readonly searching = signal(false);
  readonly showAccounts = signal(false);
  readonly term = signal('');
  readonly results = computed(() => this.svc.search(this.term()));
  readonly otpCount = computed(() => this.svc.activeOtps().length);

  ngOnInit(): void {
    void this.svc.load();
  }

  /** Swiping on the message screen moves through these search results. */
  openResult(): void {
    this.svc.setNav(this.results().map((m) => m.id), 'Search');
  }

  async refreshNow(): Promise<void> {
    const n = await this.svc.refresh();
    await this.toast.show(n ? `${n} new message${n === 1 ? '' : 's'}` : 'Messages are up to date', n ? 'success' : 'info');
  }

  toggleSearch(): void {
    this.searching.update((v) => !v);
    this.term.set('');
  }

  meta(slug: keyof typeof MESSAGE_CATEGORIES) {
    return MESSAGE_CATEGORIES[slug];
  }

  headline(m: Message) {
    return messageHeadline(m);
  }

  async remove(m: Message): Promise<void> {
    try {
      await this.svc.delete(m);
      await this.toast.withAction('Moved to Recycle bin', 'Undo', () => this.svc.restore(m).catch((e) => this.toast.error(e)));
    } catch (e) {
      await this.toast.error(e);
    }
  }

  clock(iso: string) {
    return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  }

  date(iso: string) {
    return shortDate(iso);
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.svc.refresh();
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
