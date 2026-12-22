import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { shortDate } from '../../../shared/domain/dates';
import { expiryInfo, hostOf, LINK_SOURCES, linkIcon, openUrlOf } from '../../../shared/domain/smart-links';
import { SmartLink } from '../../../shared/models/domain';
import { SmartLinksService } from '../smart-links.service';

/** One saved link as a list row or a grid tile: icon, title, source, category, date, flags, Open and ⋮. */
@Component({
  selector: 'nx-link-card',
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="card" [class.grid]="grid()" [class.imp]="link().is_important">
      <a class="main" [routerLink]="['/links', link().id]" [attr.aria-label]="link().title + ', ' + meta().label">
        <span [class]="'nx-tile ' + meta().color" aria-hidden="true"><ion-icon [name]="icon()"></ion-icon></span>
        <span class="body">
          <span class="title">
            @if (link().is_pinned) { <ion-icon name="pin" class="flag pin" aria-label="Pinned"></ion-icon> }
            {{ link().title }}
          </span>
          <span class="sub">{{ meta().label }}@if (category(); as c) { · {{ c }} } · {{ date(link().created_at) }}</span>
          @if (line()) { <span class="desc">{{ line() }}</span> }
          @if (expiry(); as x) { <span class="exp" [class]="'exp ' + x.state">{{ x.label }}</span> }
        </span>
      </a>
      <div class="acts">
        <button type="button" class="ic" [class.on]="link().is_favorite" (click)="svc.toggle(link(), 'is_favorite')" [attr.aria-pressed]="link().is_favorite" [attr.aria-label]="link().is_favorite ? 'Remove from favorites' : 'Add to favorites'"><ion-icon [name]="link().is_favorite ? 'star' : 'star-outline'"></ion-icon></button>
        @if (link().is_important) { <span class="ic imp" aria-label="Important" role="img"><ion-icon name="alert-circle"></ion-icon></span> }
        @if (canOpen()) {
          <button type="button" class="open" (click)="opened.emit(link())" [attr.aria-label]="'Open ' + link().title"><ion-icon name="open-outline"></ion-icon>@if (!grid()) { Open }</button>
        }
        <button type="button" class="ic" (click)="menu.emit(link())" [attr.aria-label]="'More actions for ' + link().title"><ion-icon name="ellipsis-vertical"></ion-icon></button>
      </div>
    </article>
  `,
  styles: `
    :host { display: block; }
    .card { display: flex; align-items: center; gap: 4px; background: var(--nx-surface); border: 1px solid var(--nx-line); border-radius: 16px; padding: 10px 8px 10px 12px; }
    .card.imp { border-left: 3px solid var(--nx-danger); }
    .main { flex: 1; min-width: 0; display: flex; gap: 12px; align-items: flex-start; text-decoration: none; color: inherit; }
    .body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .title { font-weight: 600; font-size: 14.5px; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .flag { font-size: 13px; vertical-align: -1px; color: var(--nx-primary); }
    .sub { font-size: 12px; color: var(--nx-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .desc { font-size: 12.5px; color: var(--nx-ink); opacity: .8; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .exp { align-self: flex-start; font-size: 11px; font-weight: 600; padding: 1px 8px; border-radius: 999px; background: var(--nx-surface-2); color: var(--nx-muted); margin-top: 2px; }
    .exp.expired, .exp.today { background: var(--nx-danger-soft); color: var(--nx-danger); }
    .exp.soon { background: var(--nx-tile-amber-bg); color: var(--nx-tile-amber); }
    .acts { display: flex; align-items: center; gap: 2px; flex: none; }
    .ic { width: 34px; height: 34px; display: grid; place-items: center; border: 0; background: none; color: var(--nx-muted); font-size: 18px; border-radius: 10px; cursor: pointer; }
    .ic.on { color: var(--nx-tile-amber); }
    .ic.imp { color: var(--nx-danger); cursor: default; }
    .open { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--nx-line); background: var(--nx-primary-soft); color: var(--nx-primary); border-radius: 999px; padding: 6px 10px; font: 600 12.5px var(--nx-font-body); cursor: pointer; }
    /* Grid tile */
    .card.grid { flex-direction: column; align-items: stretch; padding: 12px; gap: 8px; height: 100%; }
    .card.grid .main { flex-direction: column; gap: 8px; }
    .card.grid .acts { justify-content: flex-end; }
    .card.grid .desc { -webkit-line-clamp: 3; }
  `,
})
export class LinkCardComponent {
  readonly svc = inject(SmartLinksService);
  readonly link = input.required<SmartLink>();
  readonly grid = input(false);
  readonly opened = output<SmartLink>();
  readonly menu = output<SmartLink>();

  readonly meta = computed(() => LINK_SOURCES[this.link().source_type]);
  readonly icon = computed(() => linkIcon(this.link()));
  readonly category = computed(() => this.svc.category(this.link().category_id)?.name ?? null);
  readonly canOpen = computed(() => !!openUrlOf(this.link()));
  readonly expiry = computed(() => expiryInfo(this.link()));
  /** Description, else who it is from, else the website. */
  readonly line = computed(() => {
    const l = this.link();
    if (l.description) return l.description;
    if (l.sender_name) return `From ${l.sender_name}`;
    if (l.contact_name) return l.contact_name;
    if (l.message_content) return l.message_content;
    return hostOf(l.original_url);
  });

  date(iso: string) {
    return shortDate(iso);
  }
}
