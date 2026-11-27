import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { MESSAGE_CATEGORIES } from '../../shared/domain/catalog';
import { shortDate } from '../../shared/domain/dates';
import { MessageCategorySlug } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { MessagesService } from './messages.service';

@Component({
  selector: 'nx-message-category',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="meta().label" fallback="/tabs/messages" />
      <main class="nx-page">
        @if (svc.loading()) {
          <nx-skeleton-list [count]="5" />
        } @else {
          <div class="nx-list">
            @for (m of items(); track m.id) {
              <a class="nx-row" [routerLink]="['/messages', m.id]" [class.unread]="!m.is_read">
                <span class="nx-tile" [class]="'nx-tile ' + meta().color"><ion-icon [name]="m.channel === 'email' ? 'mail-outline' : 'chatbubble-outline'"></ion-icon></span>
                <span class="body">
                  <span class="title">{{ m.sender }}</span>
                  <span class="subj">{{ m.subject }}</span>
                  <span class="sub">{{ m.snippet }}</span>
                </span>
                <span class="when">{{ date(m.received_at) }}</span>
              </a>
            } @empty {
              <nx-empty-state [icon]="meta().icon" [title]="'No ' + meta().label.toLowerCase() + ' messages'" text="New messages in this category will appear here." />
            }
          </div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .nx-row { align-items: flex-start; }
    .subj { display: block; font-size: 13.5px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sub { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .when { font-size: 12px; color: var(--nx-muted); white-space: nowrap; }
    .unread .title::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--nx-primary); margin-right: 6px; vertical-align: middle; }
  `,
})
export class CategoryPage implements OnInit {
  readonly svc = inject(MessagesService);
  readonly slug = input.required<MessageCategorySlug>();
  readonly meta = computed(() => MESSAGE_CATEGORIES[this.slug()] ?? MESSAGE_CATEGORIES.uncategorized);
  readonly items = computed(() => this.svc.inCategory(this.slug()));

  ngOnInit(): void {
    void this.svc.load();
  }

  date(iso: string) {
    return shortDate(iso);
  }
}
