import { computed, inject, Injectable, signal } from '@angular/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNative } from '../../core/native/platform';
import { SecureStore } from '../../core/native/secure-storage';
import { notificationId } from '../../core/notifications/reminder-scheduler.service';
import { DataStore } from '../../core/state/data-store';
import { formatInr } from '../../shared/domain/money';
import { buildMandates, findFees, summariseFees, trackRefunds } from '../../shared/domain/money-care';

const SETTLED_KEY = 'moneycare.refunds.settled';
const ANNOUNCED_KEY = 'moneycare.announced';

/**
 * Bank fees, refunds and AutoPay mandates, worked out on the phone from the user's messages
 * and transactions. Late refunds and upcoming AutoPay debits are announced once.
 */
@Injectable({ providedIn: 'root' })
export class MoneyCareService {
  private readonly store = inject(DataStore);
  private readonly settled = signal<ReadonlySet<string>>(new Set());
  private loaded = false;

  readonly fees = computed(() => findFees(this.store.transactions.items(), this.store.messages.items()));
  readonly refunds = computed(() => trackRefunds(this.store.messages.items(), this.store.transactions.items(), new Date(), this.settled()));
  readonly mandates = computed(() => buildMandates(this.store.messages.items()));

  readonly overdueRefunds = computed(() => this.refunds().filter((r) => r.state === 'overdue'));
  readonly pendingRefunds = computed(() => this.refunds().filter((r) => r.state !== 'received'));
  readonly activeMandates = computed(() => this.mandates().filter((m) => m.status === 'active'));
  /** AutoPay debits the bank announced for the next 7 days. */
  readonly upcomingAutopay = computed(() => {
    const limit = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    return this.activeMandates().filter((m) => m.nextDebitOn && m.nextDebitOn <= limit);
  });

  feeSummary(from: Date, to: Date = new Date()) {
    return summariseFees(this.fees(), from, to);
  }

  async load(): Promise<void> {
    await Promise.all([this.store.messages.load(), this.store.transactions.load()]);
    if (this.loaded) return;
    this.loaded = true;
    try {
      this.settled.set(new Set(JSON.parse((await SecureStore.get({ key: SETTLED_KEY })).value ?? '[]') as string[]));
    } catch {
      /* first run */
    }
  }

  /** The user says the refund arrived (e.g. to a card or wallet Nexora cannot see). */
  async markReceived(key: string): Promise<void> {
    const next = new Set(this.settled());
    next.add(key);
    this.settled.set(next);
    await SecureStore.set({ key: SETTLED_KEY, value: JSON.stringify([...next].slice(-300)) }).catch(() => undefined);
  }

  /** Notifies once per late refund and per announced AutoPay debit. */
  async announce(): Promise<void> {
    await this.load();
    let seen: Set<string>;
    try {
      seen = new Set(JSON.parse((await SecureStore.get({ key: ANNOUNCED_KEY })).value ?? '[]') as string[]);
    } catch {
      seen = new Set();
    }
    const items: Array<{ key: string; title: string; body: string; link: string }> = [];
    for (const r of this.overdueRefunds()) {
      items.push({ key: `late:${r.key}`, title: `${r.merchant} refund is late`, body: `${formatInr(r.amount)} was due by ${new Date(`${r.expectedBy}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}. Tap for a ready complaint message.`, link: '/finance/money-care?tab=refunds' });
    }
    for (const m of this.upcomingAutopay()) {
      items.push({ key: `ap:${m.key}:${m.nextDebitOn}`, title: `AutoPay: ${m.merchant} on ${new Date(`${m.nextDebitOn}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`, body: `${m.nextDebitAmount ? formatInr(m.nextDebitAmount) + ' will be' : 'Money will be'} debited automatically. Keep balance, or cancel if you no longer use it.`, link: '/finance/money-care?tab=autopay' });
    }
    const fresh = items.filter((i) => !seen.has(i.key));
    if (!fresh.length) return;
    if (isNative() && (await LocalNotifications.checkPermissions().catch(() => ({ display: 'denied' }))).display === 'granted') {
      await LocalNotifications.schedule({
        notifications: fresh.slice(0, 4).map((i, n) => ({ id: notificationId(`mc:${i.key}`), title: i.title, body: i.body, schedule: { at: new Date(Date.now() + 2000 + n * 500), allowWhileIdle: true }, extra: { link: i.link }, smallIcon: 'ic_stat_nexora' })),
      }).catch(() => undefined);
    }
    for (const i of fresh) seen.add(i.key);
    await SecureStore.set({ key: ANNOUNCED_KEY, value: JSON.stringify([...seen].slice(-400)) }).catch(() => undefined);
  }
}
