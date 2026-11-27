import { computed, inject, Injectable } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { DataGateway } from '../../core/data/data-gateway';
import { LocalDbService } from '../../core/db/local-db.service';
import { ReminderSchedulerService } from '../../core/notifications/reminder-scheduler.service';
import { DataStore } from '../../core/state/data-store';
import { ConnectionProvider } from '../../shared/models/domain';

/** Connected mailboxes, data export and account deletion. */
@Injectable({ providedIn: 'root' })
export class AccountService {
  private readonly gateway = inject(DataGateway);
  private readonly store = inject(DataStore);
  private readonly auth = inject(AuthService);
  private readonly local = inject(LocalDbService);
  private readonly scheduler = inject(ReminderSchedulerService);

  readonly connections = computed(() => this.store.accounts.items().filter((a) => a.status !== 'disconnected'));

  loadConnections() {
    return this.store.accounts.load(true);
  }

  /**
   * Asks the server for a provider consent URL (OAuth 2.0 + PKCE). The provider redirects
   * to the `oauth-callback` Edge Function, which stores the refresh token in Supabase Vault.
   * The phone never handles the refresh token.
   */
  startConnect(provider: Exclude<ConnectionProvider, 'sms_device'>) {
    return this.gateway.invoke<{ url: string | null; message?: string }>('email-connect', { provider });
  }

  syncNow(accountId: string) {
    return this.gateway.invoke<{ synced: number }>('email-sync', { connected_account_id: accountId });
  }

  async disconnect(accountId: string, deleteMessages: boolean): Promise<void> {
    await this.gateway.invoke('email-disconnect', { connected_account_id: accountId, delete_messages: deleteMessages });
    await this.store.accounts.load(true);
    if (deleteMessages) await this.store.messages.load(true);
  }

  /** Builds a ZIP export server-side and returns a 24-hour signed link. */
  requestExport() {
    return this.gateway.invoke<{ url: string | null; message?: string }>('data-export', {});
  }

  /**
   * Permanently deletes the account: revokes mailbox tokens, deletes stored files and
   * rows, then the auth user. Local data and scheduled notifications are wiped too.
   */
  async deleteAccount(confirmation: string): Promise<void> {
    await this.gateway.invoke('account-deletion', { confirmation });
    await this.scheduler.cancelAll();
    await this.local.wipe();
    this.store.reset();
    await this.auth.signOut();
  }
}
