import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { IonIcon, Platform } from '@ionic/angular';
import { InrPipe } from '../../shared/ui/pipes';
import { TodayItem, TodayService } from './today.service';

/** Shown when the app opens: today's events, dues, tasks and new notifications. */
@Component({
  selector: 'nx-today-popup',
  imports: [IonIcon, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="back" (click)="close()" aria-hidden="true"></div>
    <section class="box" role="dialog" aria-modal="true" aria-labelledby="td-h" tabindex="-1" #box (keydown.escape)="close()">
      <header>
        <span class="bell" aria-hidden="true"><ion-icon name="notifications-outline"></ion-icon></span>
        <div><h2 id="td-h">Today for you</h2><small>{{ label }}</small></div>
        <button class="nx-icon-btn" type="button" (click)="close()" aria-label="Close"><ion-icon name="close"></ion-icon></button>
      </header>
      <div class="list">
        @for (g of svc.groups(); track g.label) {
          <h3>{{ g.label }}</h3>
          @for (i of g.items; track i.id) {
            <button type="button" class="it" (click)="open(i)">
              <span [class]="'nx-tile ' + i.color" aria-hidden="true"><ion-icon [name]="i.icon"></ion-icon></span>
              <span class="body"><b>{{ i.title }}</b><small>{{ i.sub }}</small></span>
              @if (i.amount !== null) { <span class="amt">{{ i.amount | inr }}</span> }
            </button>
          }
        }
      </div>
      <label class="mute"><input type="checkbox" [checked]="mute()" (change)="mute.set($any($event.target).checked)" /> Don't show again today</label>
      <button class="nx-btn" type="button" (click)="close()">Got it</button>
    </section>
  `,
  styles: `
    :host { position: fixed; inset: 0; z-index: 900; display: grid; place-items: center; padding: calc(16px + env(safe-area-inset-top, 0px)) 16px 16px; }
    .back { position: absolute; inset: 0; background: rgba(12, 10, 30, .5); animation: nx-fade .2s ease-out; }
    .box { position: relative; width: 100%; max-width: 420px; max-height: 100%; display: flex; flex-direction: column; gap: 12px; background: var(--nx-surface); color: var(--nx-ink); border-radius: 24px; padding: 18px 16px; box-shadow: var(--nx-shadow-card); outline: none; animation: nx-rise .35s cubic-bezier(.2,.8,.2,1); box-sizing: border-box; min-height: 0; }
    header { display: flex; gap: 12px; align-items: center; } header div { flex: 1; min-width: 0; }
    h2 { font: 700 18px var(--nx-font-display); margin: 0; }
    small { font-size: 12.5px; color: var(--nx-muted); }
    .bell { width: 44px; height: 44px; flex: none; border-radius: 15px; display: grid; place-items: center; font-size: 22px; color: #fff; background: var(--nx-hero-gradient); }
    .bell ion-icon { transform-origin: 50% 10%; animation: ring 1s .4s ease-in-out 2; }
    @keyframes ring { 0%, 100% { transform: rotate(0); } 25% { transform: rotate(16deg); } 75% { transform: rotate(-16deg); } }
    .list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
    h3 { font: 600 13px var(--nx-font-body); color: var(--nx-muted); margin: 6px 0 0; }
    .it { display: flex; gap: 12px; align-items: center; flex: none; width: 100%; padding: 8px; border: 0; border-radius: 14px; background: var(--nx-surface-2); color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .body { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 14px; } .body b { overflow-wrap: anywhere; font-weight: 600; }
    .amt { font-weight: 600; font-size: 14px; white-space: nowrap; }
    .mute { display: flex; gap: 8px; align-items: center; font-size: 13px; color: var(--nx-muted); } .mute input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .nx-btn { flex: none; }
  `,
})
export class TodayPopupComponent implements OnInit {
  readonly svc = inject(TodayService);
  private readonly router = inject(Router);
  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  readonly mute = signal(false);
  readonly label = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  constructor() {
    // Android back closes the popup instead of leaving the app.
    const sub = inject(Platform).backButton.subscribeWithPriority(110, () => this.close());
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  ngOnInit(): void {
    setTimeout(() => this.box().nativeElement.focus());
  }

  close(): void {
    this.svc.close(this.mute());
  }

  async open(i: TodayItem): Promise<void> {
    this.close();
    if (i.notification) void this.svc.markRead(i.notification);
    // Links may carry their own query ("/finance/money-care?tab=refunds").
    const url = this.router.parseUrl(i.link);
    url.queryParams = { ...url.queryParams, ...i.query };
    await this.router.navigateByUrl(url);
  }
}
