import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { ConnectedAccount } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { ShortDatePipe } from '../../shared/ui/pipes';
import { AccountService } from './account.service';

@Component({
  selector: 'nx-connected-accounts',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="My Accounts" fallback="/tabs/profile" />
      <main class="nx-page">
        <div class="nx-section-head"><h2>Email accounts</h2></div>
        <div class="nx-list">
          @for (a of svc.connections(); track a.id) {
            <div class="nx-card acc">
              <div class="top">
                <span class="nx-tile" [class]="'nx-tile ' + (a.provider === 'gmail' ? 'red' : 'blue')"><ion-icon [name]="a.provider === 'gmail' ? 'logo-google' : 'logo-microsoft'"></ion-icon></span>
                <span class="body"><b>{{ a.display_label }}</b><span class="nx-muted">{{ a.provider === 'gmail' ? 'Gmail' : 'Outlook' }} · {{ a.last_synced_at ? 'synced ' + (a.last_synced_at | shortDate) : 'not synced yet' }}</span></span>
                @if (a.status === 'needs_reauth') { <span class="nx-pill warn">Reconnect</span> } @else { <span class="nx-pill ok">Active</span> }
              </div>
              @if (disconnecting() === a.id) {
                <div class="confirm" role="alertdialog">
                  <p>Disconnect {{ a.display_label }}? Nexora loses access immediately. Your mailbox itself is not changed.</p>
                  <button class="nx-btn danger" type="button" (click)="disconnect(a, true)">Disconnect and delete synced messages</button>
                  <button class="nx-btn outline" type="button" (click)="disconnect(a, false)">Disconnect, keep messages</button>
                  <button class="nx-btn ghost" type="button" (click)="disconnecting.set(null)">Cancel</button>
                </div>
              } @else {
                <div class="nx-grid-2">
                  <button class="nx-btn sm outline" type="button" (click)="sync(a)" [disabled]="busy()">Sync now</button>
                  <button class="nx-btn sm danger" type="button" (click)="disconnecting.set(a.id)">Disconnect</button>
                </div>
              }
            </div>
          } @empty {
            <nx-empty-state icon="mail-outline" title="No email connected" text="Connect an inbox so Nexora can find bank alerts, bills and renewals." />
          }
        </div>

        <div class="nx-grid-2">
          <button class="nx-btn outline" type="button" (click)="connect('outlook')" [disabled]="busy()"><ion-icon name="logo-microsoft"></ion-icon> Outlook</button>
          <button class="nx-btn outline" type="button" (click)="connect('gmail')" [disabled]="busy()"><ion-icon name="logo-google"></ion-icon> Gmail</button>
        </div>
        <p class="nx-muted small">Nexora asks for read-only access and never sees your email password. It reads only messages that look like bank, bill, insurance or loan updates, keeps a short preview, and never deletes or sends email.</p>

        <div class="nx-section-head"><h2>SMS</h2></div>
        <div class="nx-banner info">
          <ion-icon name="chatbubble-ellipses-outline"></ion-icon>
          <span>Android only lets approved apps read SMS automatically. Until then, share any bank SMS to Nexora from your messages app, or <a routerLink="/share">paste it here</a>.</span>
        </div>

        <div class="nx-section-head"><h2>Bank accounts</h2><a routerLink="/finance/accounts">Manage</a></div>
      </main>
    </ion-content>
  `,
  styles: `
    .acc { display: flex; flex-direction: column; gap: 12px; }
    .top { display: flex; gap: 12px; align-items: center; }
    .top .body { flex: 1; display: flex; flex-direction: column; min-width: 0; font-size: 14px; }
    .top .nx-muted { font-size: 12px; }
    .confirm { display: flex; flex-direction: column; gap: 8px; }
    .confirm p { margin: 0; font-size: 13.5px; }
    .small { font-size: 12px; margin: 0; }
    .nx-banner a { color: var(--nx-primary); }
  `,
})
export class ConnectedAccountsPage implements OnInit {
  readonly svc = inject(AccountService);
  private readonly toast = inject(ToastService);
  readonly busy = signal(false);
  readonly disconnecting = signal<string | null>(null);

  ngOnInit(): void {
    void this.svc.loadConnections();
  }

  async connect(provider: 'gmail' | 'outlook'): Promise<void> {
    this.busy.set(true);
    try {
      const res = await this.svc.startConnect(provider);
      if (res.url) window.open(res.url, '_system');
      else await this.toast.show(res.message ?? 'Email connection is not available right now.', 'info');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async sync(a: ConnectedAccount): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.syncNow(a.id);
      await this.svc.loadConnections();
      await this.toast.show('Sync started. New messages will appear shortly.', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async disconnect(a: ConnectedAccount, deleteMessages: boolean): Promise<void> {
    try {
      await this.svc.disconnect(a.id, deleteMessages);
      this.disconnecting.set(null);
      await this.toast.show(`${a.display_label} disconnected`, 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
