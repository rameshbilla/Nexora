import { ChangeDetectionStrategy, Component, computed, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { billTitle, frequencyLabel, nextCycle } from '../../../shared/domain/bills-manager';
import { Bill, BillTemplate } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../../shared/ui/pipes';
import { BillConfirmComponent, BillsScreen } from './bills-ui';

/** Everything that repeats: pause, resume, stop, edit. */
@Component({
  selector: 'nx-recurring-bills',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, BillConfirmComponent, InrPipe, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Recurring bills" fallback="/bills"><a class="nx-icon-btn" routerLink="/bills/new" aria-label="Add bill"><ion-icon name="add"></ion-icon></a></nx-back-header>
      <main class="nx-page">
        @if (!ready() && !svc.templates().length) {
          <nx-skeleton-list />
        } @else {
          @for (r of rows(); track r.t.id) {
            <section class="nx-card stack" [class.dim]="r.t.status === 'stopped'">
              <div class="rowx">
                <span [class]="'nx-tile ' + (r.cat?.color ?? 'orange')" aria-hidden="true"><ion-icon [name]="r.cat?.icon ?? 'receipt-outline'"></ion-icon></span>
                <span class="grow"><b class="nm">{{ r.t.name }}</b><span class="nx-muted small">{{ r.freq }} · {{ r.t.frequency === 'daily' ? (r.t.default_qty + ' ' + r.t.unit + ' × ' + ((r.t.unit_price ?? 0) | inr)) : r.t.amount_type === 'fixed' ? (r.t.amount | inr) : 'amount changes' }}</span></span>
                <span [class]="'nx-pill ' + (r.t.status === 'active' ? 'ok' : r.t.status === 'paused' ? 'warn' : 'bad')">{{ r.t.status === 'active' ? 'Active' : r.t.status === 'paused' ? 'Paused' : 'Stopped' }}</span>
              </div>
              <p class="small nx-muted">{{ r.count }} {{ r.count === 1 ? 'bill' : 'bills' }} so far{{ r.next ? ' · next due ' : '' }}@if (r.next) { {{ r.next.due | longDate }} }</p>
              <div class="rowx">
                @if (r.t.status === 'active') { <button class="nx-btn sm outline" type="button" (click)="set(r.t, 'paused')" [disabled]="busy()">Pause</button> }
                @else { <button class="nx-btn sm outline" type="button" (click)="set(r.t, 'active')" [disabled]="busy()">{{ r.t.status === 'paused' ? 'Resume' : 'Start again' }}</button> }
                @if (r.t.status !== 'stopped') { <button class="nx-btn sm outline" type="button" (click)="ask.set({ t: r.t, kind: 'stop' })">Stop</button> }
                @else { <button class="nx-btn sm danger" type="button" (click)="ask.set({ t: r.t, kind: 'delete' })">Delete</button> }
                <a class="nx-btn sm outline" [routerLink]="['/bills/recurring', r.t.id, 'edit']">Edit</a>
                <a class="nx-btn sm ghost" [routerLink]="r.t.frequency === 'daily' ? ['/bills/daily', r.t.id] : ['/bills/all']" [queryParams]="r.t.frequency === 'daily' ? {} : { series: r.t.id }">{{ r.t.frequency === 'daily' ? 'Entries' : 'Bills' }}</a>
              </div>
            </section>
          } @empty {
            @if (!svc.simpleRepeating().length) { <nx-empty-state icon="repeat-outline" title="Nothing repeats yet" text="Add a bill and choose how often it repeats. New bills are then created for you."><a class="nx-btn sm" routerLink="/bills/new">Add a bill</a></nx-empty-state> }
          }
          @if (svc.simpleRepeating().length) {
            <div class="nx-section-head"><h2>Repeat only after you pay</h2></div>
            <p class="nx-muted small">These older bills add the next one when the last is paid. Manage one as recurring to create it on time, and to pause or stop it.</p>
            @for (b of svc.simpleRepeating(); track b.id) {
              <div class="nx-row"><span class="body"><span class="title">{{ name(b) }}</span><span class="sub">Due {{ b.due_date | longDate }}</span></span><button class="nx-btn sm" type="button" (click)="convert(b)" [disabled]="busy()">Manage</button></div>
            }
          }
        }
      </main>
      @if (ask(); as a) {
        <nx-bill-confirm [title]="a.kind === 'stop' ? 'Stop ' + a.t.name + '?' : 'Delete ' + a.t.name + '?'" [text]="a.kind === 'stop' ? 'No new bills are created. Every bill and payment so far is kept.' : 'The repeating setup is removed. Every bill and payment it created is kept.'"
          [action]="a.kind === 'stop' ? 'Stop' : 'Delete'" [busy]="busy()" (confirmed)="confirm(a)" (closed)="ask.set(null)" />
      }
    </ion-content>
  `,
  styles: `.nm { display: block; font-size: 15px; overflow-wrap: anywhere; } .dim { opacity: .8; }`,
})
export class RecurringBillsPage extends BillsScreen implements OnInit {
  readonly ask = signal<{ t: BillTemplate; kind: 'stop' | 'delete' } | null>(null);
  readonly rows = computed(() => {
    const order = { active: 0, paused: 1, stopped: 2 };
    return [...this.svc.templates()]
      .sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name))
      .map((t) => ({ t, cat: this.svc.category(t), freq: frequencyLabel(t), next: nextCycle(t), count: this.svc.views().filter((v) => v.bill.template_id === t.id).length }));
  });

  ngOnInit(): void {
    void this.open();
  }
  name(b: Bill): string {
    return billTitle(b);
  }
  async set(t: BillTemplate, s: BillTemplate['status']): Promise<void> {
    await this.act(() => this.svc.setTemplateStatus(t, s), s === 'active' ? 'Active again' : s === 'paused' ? 'Paused. No new bills until you resume.' : 'Stopped');
  }
  async confirm(a: { t: BillTemplate; kind: 'stop' | 'delete' }): Promise<void> {
    if (a.kind === 'stop') await this.set(a.t, 'stopped');
    else await this.act(() => this.svc.removeTemplate(a.t), 'Deleted');
    this.ask.set(null);
  }
  async convert(b: Bill): Promise<void> {
    await this.act(() => this.svc.convert(b), 'Now a recurring bill');
  }
}
