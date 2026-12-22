import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { shareText } from '../../../core/native/file-export';
import { LINK_SOURCES, linkIcon, linkShareText, sortLinks } from '../../../shared/domain/smart-links';
import { SmartLink } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { SmartLinksService } from '../smart-links.service';

/** Home → My Quick Access: choose which saved items show on Home and in what order. */
@Component({
  selector: 'nx-quick-access',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="My Quick Access" fallback="/links">
        @if (svc.quickAccess().length) { <button class="nx-icon-btn" type="button" (click)="shareAll()" aria-label="Share all quick links"><ion-icon name="share-social-outline"></ion-icon></button> }
      </nx-back-header>
      <main class="nx-page">
        <p class="nx-muted intro">These items show on Home for one-tap opening. Use the arrows to change the order.</p>
        <div class="nx-list">
          @for (l of svc.quickAccess(); track l.id; let i = $index, last = $last) {
            <div class="nx-row">
              <span [class]="'nx-tile ' + sources[l.source_type].color" aria-hidden="true"><ion-icon [name]="icon(l)"></ion-icon></span>
              <span class="body"><span class="title">{{ l.title }}</span><span class="sub">{{ sources[l.source_type].label }}</span></span>
              <button class="nx-icon-btn" type="button" (click)="share(l)" [attr.aria-label]="'Share ' + l.title"><ion-icon name="share-social-outline"></ion-icon></button>
              <button class="nx-icon-btn" type="button" [disabled]="i === 0 || busy()" (click)="move(l, -1)" [attr.aria-label]="'Move ' + l.title + ' up'"><ion-icon name="arrow-up"></ion-icon></button>
              <button class="nx-icon-btn" type="button" [disabled]="last || busy()" (click)="move(l, 1)" [attr.aria-label]="'Move ' + l.title + ' down'"><ion-icon name="arrow-down"></ion-icon></button>
              <button class="nx-icon-btn" type="button" [disabled]="busy()" (click)="set(l, false)" [attr.aria-label]="'Remove ' + l.title + ' from Home'"><ion-icon name="close-circle-outline"></ion-icon></button>
            </div>
          } @empty {
            <nx-empty-state icon="home-outline" title="Nothing on Home yet" text="Add saved items below." />
          }
        </div>

        @if (others().length) {
          <div class="nx-section-head"><h2>Add to Home</h2></div>
          <div class="nx-field q"><input type="search" placeholder="Search saved items" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search saved items" /></div>
          <div class="nx-list">
            @for (l of others(); track l.id) {
              <button class="nx-row add" type="button" [disabled]="busy()" (click)="set(l, true)">
                <span [class]="'nx-tile ' + sources[l.source_type].color" aria-hidden="true"><ion-icon [name]="icon(l)"></ion-icon></span>
                <span class="body"><span class="title">{{ l.title }}</span><span class="sub">{{ sources[l.source_type].label }}</span></span>
                <ion-icon name="add-circle-outline" class="plus" aria-hidden="true"></ion-icon>
              </button>
            }
          </div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .intro { font-size: 13px; margin: 0; }
    .nx-icon-btn:disabled { opacity: .35; }
    .add { width: 100%; border: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; }
    .plus { font-size: 22px; color: var(--nx-primary); }
    .q input { padding: 9px 12px; font-size: 14px; }
  `,
})
export class QuickAccessPage implements OnInit {
  readonly svc = inject(SmartLinksService);
  private readonly toast = inject(ToastService);
  readonly sources = LINK_SOURCES;
  readonly busy = signal(false);
  readonly query = signal('');

  readonly others = computed(() => {
    const q = this.query().trim().toLowerCase();
    return sortLinks(
      this.svc.links().filter((l) => l.quick_access_order === null && (!q || l.title.toLowerCase().includes(q))),
      'accessed',
    ).slice(0, 50);
  });

  ngOnInit(): void {
    void this.svc.load();
  }

  icon(l: SmartLink): string {
    return linkIcon(l);
  }

  async share(l: SmartLink): Promise<void> {
    if ((await this.svc.share(l)) === 'copied') await this.toast.show('Copied to share', 'success');
  }

  /** Shares every Quick Access item in one message (title and link of each). */
  async shareAll(): Promise<void> {
    const list = this.svc.quickAccess();
    if (!list.length) return;
    const text = list.map((l) => linkShareText(l)).join('\n\n');
    try {
      if ((await shareText('My quick links', text)) === 'copied') await this.toast.show('Copied to share', 'success');
    } catch {
      // Share sheet closed.
    }
  }

  move(l: SmartLink, dir: -1 | 1): Promise<void> {
    return this.run(() => this.svc.moveQuick(l, dir));
  }

  set(l: SmartLink, on: boolean): Promise<void> {
    return this.run(() => this.svc.setQuickAccess(l, on));
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await fn();
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
