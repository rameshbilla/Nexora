import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { shortDate } from '../../shared/domain/dates';
import { Message } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { MessagesService } from './messages.service';

const KEEP_DAYS = 30;

import { TranslateComponent } from '../../shared/ui/translate.component';

@Component({
  selector: 'nx-message-bin',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, TranslateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Recycle bin" fallback="/tabs/messages">
        <button class="nx-icon-btn" type="button" (click)="toggleSearch()" [attr.aria-pressed]="searching()" aria-label="Search deleted messages"><ion-icon [name]="searching() ? 'close' : 'search-outline'"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        <p class="nx-muted note"><ion-icon name="information-circle-outline"></ion-icon> Deleted messages stay here for {{ keep }} days, then are removed for good. Transactions already added from them are not affected.</p>
        @if (searching()) {
          <div class="nx-field"><input type="search" placeholder="Search deleted messages" [value]="term()" (input)="term.set($any($event.target).value)" autofocus aria-label="Search deleted messages" /></div>
        }
        @if (svc.deleted().length) {
          @if (confirmEmpty()) {
            <div class="nx-card warn" role="alertdialog" aria-label="Empty recycle bin">
              <p>Delete all {{ svc.deleted().length }} messages for good? This cannot be undone.</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger sm" type="button" (click)="empty()" [disabled]="busy()">Delete all</button>
                <button class="nx-btn outline sm" type="button" (click)="confirmEmpty.set(false)">Cancel</button>
              </div>
            </div>
          } @else {
            <button class="link danger" type="button" (click)="confirmEmpty.set(true)"><ion-icon name="trash-outline"></ion-icon> Empty recycle bin</button>
          }
        }
        @if (svc.binLoading() && !svc.deleted().length) {
          <nx-skeleton-list [count]="4" />
        } @else {
          <div class="nx-list">
            @for (m of items(); track m.id) {
              <div class="nx-card item">
                <div class="top"><b>{{ m.sender }}</b><span class="nx-muted small">{{ date(m.received_at) }}</span></div>
                <p class="snip">{{ m.snippet }}</p>
                <nx-translate [text]="m.snippet" />
                <div class="acts">
                  <span class="nx-muted small">{{ daysLeft(m) }}</span>
                  <button class="link" type="button" (click)="restore(m)" [disabled]="busy()"><ion-icon name="arrow-undo-outline"></ion-icon> Restore</button>
                  <button class="link danger" type="button" (click)="forever(m)" [disabled]="busy()"><ion-icon name="close-circle-outline"></ion-icon> Delete forever</button>
                </div>
              </div>
            } @empty {
              <nx-empty-state icon="trash-bin-outline" [title]="term().trim() ? 'No matches' : 'Recycle bin is empty'" text="Messages you delete appear here and can be restored." />
            }
          </div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .note { display: flex; gap: 6px; align-items: flex-start; font-size: 12.5px; margin: 0; }
    .item { display: flex; flex-direction: column; gap: 6px; }
    .top { display: flex; justify-content: space-between; gap: 8px; font-size: 14px; }
    .snip { margin: 0; font-size: 13px; color: var(--nx-ink); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .acts { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
    .acts .small:first-child { margin-right: auto; }
    .small { font-size: 12px; }
    .link { display: inline-flex; gap: 4px; align-items: center; background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .link.danger { color: var(--nx-danger); }
    .warn p { margin: 0 0 10px; }
  `,
})
export class BinPage implements OnInit {
  readonly svc = inject(MessagesService);
  private readonly toast = inject(ToastService);
  readonly keep = KEEP_DAYS;
  readonly searching = signal(false);
  readonly term = signal('');
  readonly busy = signal(false);
  readonly confirmEmpty = signal(false);
  readonly items = computed(() => this.svc.filter(this.svc.deleted(), this.term()));

  ngOnInit(): void {
    void this.svc.loadBin().catch((e) => this.toast.error(e));
  }

  toggleSearch() {
    this.searching.update((v) => !v);
    this.term.set('');
  }

  date(iso: string) {
    return shortDate(iso);
  }

  daysLeft(m: Message) {
    const left = KEEP_DAYS - Math.floor((Date.now() - new Date(m.deleted_at ?? Date.now()).getTime()) / 86_400_000);
    return left <= 1 ? 'Removed within a day' : `${left} days left`;
  }

  private async run(fn: () => Promise<unknown>, done: string) {
    this.busy.set(true);
    try {
      await fn();
      await this.toast.show(done, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  restore(m: Message) {
    return this.run(() => this.svc.restore(m), 'Message restored');
  }

  forever(m: Message) {
    return this.run(() => this.svc.deleteForever(m), 'Deleted for good');
  }

  async empty() {
    this.confirmEmpty.set(false);
    await this.run(() => this.svc.emptyBin(), 'Recycle bin emptied');
  }
}
