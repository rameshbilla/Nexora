import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { MedicineService } from './medicine.service';
import { MedicineDisclaimerComponent, MedicineRowComponent } from './medicine-ui';

/** Medicine Manager home: totals, quick actions, expiry alerts and recently added medicines. */
@Component({
  selector: 'nx-medicines',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, MedicineDisclaimerComponent, MedicineRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Medicine Manager" fallback="/tabs/home">
        <a class="nx-icon-btn" routerLink="/medicines/data" aria-label="Privacy, export and delete"><ion-icon name="settings-outline"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load(true)">Retry</button></nx-error-state> }

        <a class="md-search" routerLink="/medicines/search"><ion-icon name="search-outline" aria-hidden="true"></ion-icon><span>Search name, ingredient, use… · వెతకండి</span></a>

        @if (svc.expired().length || svc.expiring().length) {
          <a class="md-warn" [class.bad]="svc.expired().length" routerLink="/medicines/alerts" style="color: inherit; text-decoration: none">
            <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
            <span><b>{{ alertTitle() }}</b>{{ svc.expired().length ? 'Do not use expired medicines.' : 'Check them before they expire.' }} Tap to see.</span>
          </a>
        }

        <nav class="nx-card md-actions" aria-label="Quick actions">
          @for (a of actions; track a.label) {
            <a [routerLink]="a.link" [queryParams]="a.query"><span [class]="'nx-tile big ' + a.color"><ion-icon [name]="a.icon" aria-hidden="true"></ion-icon></span>{{ a.label }}</a>
          }
        </nav>

        <section class="md-stats" aria-label="Medicine totals">
          <a routerLink="/medicines/search"><b>{{ svc.counts().total }}</b><span>Saved medicines</span></a>
          <a routerLink="/medicines/search" [queryParams]="{ f: 'otc' }"><b>{{ svc.counts().otc }}</b><span>OTC</span></a>
          <a routerLink="/medicines/search" [queryParams]="{ f: 'rx' }"><b>{{ svc.counts().rx }}</b><span>Prescription</span></a>
          <a routerLink="/medicines/search" [queryParams]="{ f: 'age' }"><b>{{ svc.counts().age }}</b><span>Age restricted</span></a>
          <a routerLink="/medicines/cabinet" [queryParams]="{ f: 'expired' }" [class.bad]="svc.counts().expired"><b>{{ svc.counts().expired }}</b><span>Expired</span></a>
          <a routerLink="/medicines/family"><b>{{ svc.counts().family }}</b><span>Family members</span></a>
        </section>

        <div class="nx-settings-list">
          <a routerLink="/medicines/alerts"><ion-icon class="lead-icon" name="alarm-outline"></ion-icon><span>Expiry alerts</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          <a routerLink="/medicines/family"><ion-icon class="lead-icon" name="people-outline"></ion-icon><span>Family medicine records</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          <a routerLink="/medicines/sources"><ion-icon class="lead-icon" name="shield-checkmark-outline"></ion-icon><span>Sources and verification @if (svc.counts().unverified; as n) { <small class="nx-muted">· {{ n }} to check</small> }</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
        </div>

        <div class="nx-section-head"><h2>Recently added</h2>@if (svc.counts().total > 5) { <a routerLink="/medicines/search">See all</a> }</div>
        @if (svc.loading()) {
          <nx-skeleton-list [count]="3" />
        } @else {
          <div class="nx-list">
            @for (m of svc.recent(); track m.id) {
              <nx-med-row [medicine]="m" />
            } @empty {
              <nx-empty-state icon="medkit-outline" title="No medicines yet" text="Add a medicine from its label. Copy only what is printed on the pack or written by your doctor.">
                <a class="nx-btn sm" routerLink="/medicines/new"><ion-icon name="add"></ion-icon> Add medicine</a>
              </nx-empty-state>
            }
          </div>
        }
        <nx-med-disclaimer />
      </main>
    </ion-content>
  `,
})
export class MedicinesPage {
  readonly svc = inject(MedicineService);
  readonly actions = [
    { label: 'Add Medicine', icon: 'add-circle-outline', color: 'green', link: '/medicines/new', query: {} },
    { label: 'Search Medicine', icon: 'search-outline', color: 'blue', link: '/medicines/search', query: {} },
    { label: 'Scan Medicine', icon: 'scan-outline', color: 'violet', link: '/medicines/new', query: { scan: 1 } },
    { label: 'My Medicine Cabinet', icon: 'file-tray-outline', color: 'orange', link: '/medicines/cabinet', query: {} },
    { label: 'AI Medicine Assistant', icon: 'sparkles-outline', color: 'red', link: '/medicines/assistant', query: {} },
    { label: 'Medicine Categories', icon: 'grid-outline', color: 'teal', link: '/medicines/categories', query: {} },
  ];

  ionViewWillEnter(): void {
    void this.svc.load();
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.svc.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }

  alertTitle(): string {
    const [x, s] = [this.svc.expired().length, this.svc.expiring().length];
    return [x ? `${x} expired` : '', s ? `${s} expiring within 30 days` : ''].filter(Boolean).join(' · ');
  }
}
