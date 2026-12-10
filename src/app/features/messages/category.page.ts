import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { MESSAGE_CATEGORIES } from '../../shared/domain/catalog';
import { shortDate } from '../../shared/domain/dates';
import { Message, MessageCategorySlug } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { messageHeadline } from '../../shared/domain/txn-label';
import { SwipeDeleteDirective } from '../../shared/ui/swipe-delete.directive';
import { ALL_GROUP, ALL_GROUP_META, MessageGroup, MessagesService, OTHER_GROUP, OTHER_GROUP_META } from './messages.service';

@Component({
  selector: 'nx-message-category',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, SwipeDeleteDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="meta().label" fallback="/tabs/messages">
        <button class="nx-icon-btn" type="button" (click)="refreshNow()" [disabled]="svc.refreshing()" aria-label="Refresh messages"><ion-icon name="refresh-outline" [class.nx-spin]="svc.refreshing()"></ion-icon></button>
        <a class="nx-icon-btn" routerLink="/messages/bin" aria-label="Recycle bin"><ion-icon name="trash-bin-outline"></ion-icon></a>
        <button class="nx-icon-btn" type="button" (click)="toggleSearch()" [attr.aria-pressed]="searching()" aria-label="Search in these messages"><ion-icon [name]="searching() ? 'close' : 'search-outline'"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        @if (searching()) {
          <div class="nx-field search">
            <input type="search" placeholder="Search sender, amount, text…" [value]="term()" (input)="term.set($any($event.target).value)" autofocus aria-label="Search messages" />
            <span class="nx-muted count">{{ items().length }} of {{ all().length }}</span>
          </div>
        }
        @if (svc.loading()) {
          <nx-skeleton-list [count]="5" />
        } @else {
          <div class="nx-list">
            @for (m of items(); track m.id) {
              <div class="itemrow" nxSwipeDelete (swipeDelete)="remove(m)">
                <a class="nx-row" [routerLink]="['/messages', m.id]" [class.unread]="!m.is_read" (click)="open()">
                  <span class="nx-tile" [class]="'nx-tile ' + meta().color"><ion-icon [name]="m.channel === 'email' ? 'mail-outline' : 'chatbubble-outline'"></ion-icon></span>
                  <span class="body">
                    @if (headlines().get(m.id); as h) {
                      <span class="title">{{ h }}</span>
                      <span class="subj">{{ m.sender }}</span>
                    } @else {
                      <span class="title">{{ m.sender }}</span>
                      <span class="subj">{{ m.subject }}</span>
                    }
                    <span class="sub">{{ m.snippet }}</span>
                  </span>
                  <span class="when">{{ date(m.received_at) }}</span>
                </a>
                <button class="del" type="button" (click)="remove(m)" [attr.aria-label]="'Delete message from ' + m.sender"><ion-icon name="trash-outline"></ion-icon></button>
              </div>
            } @empty {
              @if (term().trim()) {
                <nx-empty-state icon="search-outline" title="No matches" [text]="'Nothing in ' + meta().label + ' matches “' + term().trim() + '”.'" />
              } @else {
                <nx-empty-state [icon]="meta().icon" [title]="'No ' + meta().label.toLowerCase() + ' messages'" text="New messages in this category will appear here." />
              }
            }
          </div>
          @if (items().length) { <p class="nx-muted tip">Tip: swipe a message to the right to delete it.</p> }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .nx-spin { animation: nxSpin .8s linear infinite; }
    @keyframes nxSpin { to { transform: rotate(360deg); } }
    .search { display: flex; align-items: center; gap: 8px; }
    .search input { flex: 1; }
    .count { font-size: 12px; white-space: nowrap; }
    .itemrow { position: relative; }
    .nx-row { align-items: flex-start; padding-right: 46px; }
    .subj { display: block; font-size: 13.5px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sub { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .when { font-size: 12px; color: var(--nx-muted); white-space: nowrap; }
    .unread .title::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--nx-primary); margin-right: 6px; vertical-align: middle; }
    .del { position: absolute; right: 8px; bottom: 10px; width: 32px; height: 32px; border-radius: 50%; border: 0; background: var(--nx-surface-2); color: var(--nx-muted); display: grid; place-items: center; font-size: 16px; cursor: pointer; }
    .del:active { color: var(--nx-danger); }
    .itemrow.dragging .del { opacity: 0; }
    .tip { font-size: 12px; text-align: center; margin: 8px 0 0; }
  `,
})
export class CategoryPage implements OnInit {
  readonly svc = inject(MessagesService);
  private readonly toast = inject(ToastService);
  readonly slug = input.required<MessageGroup>();
  readonly meta = computed(() => {
    const s = this.slug();
    return s === ALL_GROUP ? ALL_GROUP_META : s === OTHER_GROUP ? OTHER_GROUP_META : (MESSAGE_CATEGORIES[s] ?? MESSAGE_CATEGORIES.uncategorized);
  });
  readonly searching = signal(false);
  readonly term = signal('');
  readonly all = computed(() => this.svc.inCategory(this.slug()));
  readonly items = computed(() => this.svc.filter(this.all(), this.term()));
  /** "Debited to Ramesh" / "Credited from Susmitha" for bank alerts that name the other party. */
  readonly headlines = computed(() => new Map(this.items().map((m) => [m.id, messageHeadline(m)] as const)));

  ngOnInit(): void {
    void this.svc.load();
  }

  async refreshNow(): Promise<void> {
    const n = await this.svc.refresh();
    await this.toast.show(n ? `${n} new message${n === 1 ? '' : 's'}` : 'Messages are up to date', n ? 'success' : 'info');
  }

  toggleSearch() {
    this.searching.update((v) => !v);
    this.term.set('');
  }

  /** Remember this (filtered) list so the message screen can swipe to the next / previous one. */
  open() {
    this.svc.setNav(
      this.items().map((m) => m.id),
      this.meta().label,
    );
  }

  date(iso: string) {
    return shortDate(iso);
  }

  async remove(m: Message): Promise<void> {
    try {
      await this.svc.delete(m);
      await this.toast.withAction('Moved to Recycle bin', 'Undo', () => this.svc.restore(m).catch((e) => this.toast.error(e)));
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
