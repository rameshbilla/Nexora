import { inject, Injectable, signal } from '@angular/core';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { answerQuestion, AssistantData, TripData } from '../../shared/domain/assistant-engine';
import { AuthService } from '../../core/auth/auth.service';
import { TripsRepository } from '../trips/data/trips.repository';
import { AssistantReply, ChatTurn } from '../../shared/models/assistant';
import { matchEntries, PasswordVaultService } from '../../core/security/password-vault.service';
import { pickBestQuery } from '../../shared/domain/voice-query';
import { appSearch, AppSearchData, AppSearchResult } from '../../shared/domain/app-search';
import { CalendarService } from '../calendar/calendar.service';
import { AppConfigService } from '../../core/config/app-config.service';
import { MedicineService } from '../medicines/medicine.service';
import { fromIsoDate, toIsoDate } from '../../shared/domain/dates';

/** "gmail password", "github login", "income tax credentials" — but not one-time passwords. */
const PASSWORD_Q = /\b(passwords?|pwd|passcode|credentials?|logins?|login ids?|user ?names?)\b/i;
const OTP_Q = /\botps?\b|one[- ]time password|verification code/i;

export const MAX_QUESTION_LENGTH = 500;

/**
 * Chat state for the AI Financial Assistant.
 *
 * Questions are answered ON THE DEVICE first: the app search finds Calendar events
 * (birthdays, anniversaries…), everything due on the Calendar, chits, lending, warranties,
 * the Personal Vault, notes and other records by name or date; the assistant engine searches
 * the user's transactions, bills and messages by period, category and payee. Only questions
 * the engine does not understand go to the `financial-assistant` Edge Function (when AI
 * processing is allowed); if that is unavailable the user gets the on-device help reply.
 *
 * Medicine questions are answered from the saved records on this phone only, by fixed rules
 * (shared/domain/medicine-assistant.ts): they never go to the server, whatever the AI setting.
 */
@Injectable({ providedIn: 'root' })
export class AssistantService {
  private readonly gateway = inject(DataGateway);
  private readonly store = inject(DataStore);
  private readonly trips = inject(TripsRepository);
  private readonly auth = inject(AuthService);
  private readonly passwords = inject(PasswordVaultService);
  private readonly calendar = inject(CalendarService);
  private readonly medicines = inject(MedicineService);
  private readonly config = inject(AppConfigService);
  private readonly _turns = signal<ChatTurn[]>([]);
  private readonly _busy = signal(false);
  readonly turns = this._turns.asReadonly();
  readonly busy = this._busy.asReadonly();
  readonly threadId = crypto.randomUUID();

  async ask(question: string, allowServer = true, topic?: 'medicine'): Promise<void> {
    const q = question.trim().slice(0, MAX_QUESTION_LENGTH);
    if (!q || this._busy()) return;
    const asked = crypto.randomUUID();
    this._turns.update((t) => [...t, { id: asked, role: 'user', text: q, topic, at: new Date().toISOString() }]);
    this._busy.set(true);
    try {
      // Saved passwords are answered on this phone only: the question never goes to the server.
      if (topic !== 'medicine' && PASSWORD_Q.test(q) && !OTP_Q.test(q)) {
        const reply = await this.passwordAnswer(q);
        this._turns.update((t) => [...t, { id: crypto.randomUUID(), role: 'assistant', text: reply.answer, reply, at: new Date().toISOString() }]);
        return;
      }
      const medicine = await this.medicineAnswer(q, topic === 'medicine');
      if (medicine) {
        this._turns.update((t) => [
          ...t.map((x) => (x.id === asked ? { ...x, topic: 'medicine' as const } : x)),
          { id: crypto.randomUUID(), role: 'assistant', text: medicine.answer, reply: medicine, topic: 'medicine', at: new Date().toISOString() },
        ]);
        return;
      }
      await this.loadData();
      const app = this.search(q);
      const local = answerQuestion(q, this.data());
      let reply: AssistantReply = local.reply;
      if (app?.intent) reply = app.reply;
      // The money engine found nothing for it, but a record of that name exists elsewhere in the app.
      else if (app?.hits && (!local.understood || (!local.reply.items.length && local.reply.total === null))) reply = app.reply;
      else if (!local.understood && allowServer) {
        reply = await this.gateway.invoke<AssistantReply>('financial-assistant', { question: q, thread_id: this.threadId }).catch((err: unknown) => {
          if (err instanceof DataError && err.code === 'offline') return { ...local.reply, answer: `You are offline, so I can only answer from data on this phone. ${local.reply.answer}` };
          return local.reply;
        });
      }
      this._turns.update((t) => [...t, { id: crypto.randomUUID(), role: 'assistant', text: reply.answer, reply, at: new Date().toISOString() }]);
    } catch {
      this._turns.update((t) => [...t, { id: crypto.randomUUID(), role: 'assistant', text: '', topic, error: 'I could not answer that right now. Please try again.', at: new Date().toISOString() }]);
    } finally {
      this._busy.set(false);
    }
  }

  /**
   * Picks the voice transcript most likely to get a good answer: of the recognizer's guesses
   * (most likely first), the first one the on-device engine understands, else the top guess.
   */
  async bestVoiceQuery(alternatives: readonly string[], topic?: 'medicine'): Promise<string> {
    if (topic === 'medicine') {
      await this.medicines.load().catch(() => undefined);
      return pickBestQuery(alternatives, (q) => this.medicines.answer(q, true)?.kind === 'records');
    }
    await this.loadData().catch(() => undefined);
    const data = this.data();
    return pickBestQuery(alternatives, (q) => (PASSWORD_Q.test(q) && !OTP_Q.test(q)) || !!this.search(q)?.hits || answerQuestion(q, data).understood);
  }

  clear(topic?: 'medicine'): void {
    this._turns.update((t) => (topic ? t.filter((x) => x.topic !== topic) : []));
  }

  /** Null when it is not a medicine question. With `force` (Medicine Assistant screen) every question is one. */
  private async medicineAnswer(q: string, force: boolean): Promise<AssistantReply | null> {
    if (!force && !this.config.isAvailable('/medicines')) return null;
    await this.medicines.load().catch(() => undefined);
    return this.medicines.answer(q, force)?.reply ?? null;
  }

  private async passwordAnswer(q: string): Promise<AssistantReply> {
    const all = await this.passwords.load();
    const base = { total: null, totalLabel: null };
    if (!all.length) {
      return { ...base, answer: 'You have no saved passwords yet. Add them in Profile → Passwords (you can paste a whole list). They stay encrypted on this phone.', items: [], suggestions: ['Pending bills'] };
    }
    const hits = matchEntries(q, all);
    const items = (hits.length ? hits : all).slice(0, 25).map((e) => ({ label: e.title, amount: null, detail: e.username || 'no login ID', link: `/settings/passwords/${e.id}/edit`, secretId: e.id }));
    const answer = hits.length
      ? `Found ${hits.length === 1 ? '1 saved login' : `${hits.length} saved logins`}. Tap "Show" and verify with your fingerprint to see a password.`
      : `No saved login matches that. Here ${all.length === 1 ? 'is your saved login' : `are your ${Math.min(all.length, 25)} saved logins`}.`;
    return { ...base, answer, items, suggestions: all.slice(0, 3).map((e) => `${e.title} password`) };
  }

  private tripData: TripData | null = null;

  /** Calendar events and the app's other records, searched on this phone. */
  private search(q: string): AppSearchResult | null {
    try {
      return appSearch(q, this.appData(), toIsoDate(new Date()));
    } catch {
      return null;
    }
  }

  private appData(): AppSearchData {
    const s = this.store;
    return {
      events: s.calendarEvents.items(),
      eventExceptions: s.eventExceptions.items(),
      dues: (from, to) => this.calendar.dueEventsBetween(fromIsoDate(from), fromIsoDate(to)),
      chits: s.chitFunds.items(),
      chitInstallments: s.chitInstallments.items(),
      lending: s.lendingRecords.items(),
      lendingPayments: s.lendingPayments.items(),
      lendingRates: s.lendingRates.items(),
      warranties: s.warranties.items(),
      warrantyCoverages: s.warrantyCoverages.items(),
      vaultPersons: s.vaultPersons.items(),
      vaultDocuments: s.vaultDocuments.items(),
      vaultEntities: s.vaultEntities.items(),
      notes: s.notes.items(),
      goals: s.goals.items(),
      netWorth: s.netWorthItems.items(),
      interestAccounts: s.interestAccounts.items(),
      reminders: s.reminders.items(),
      bills: s.bills.items(),
      loans: s.loans.items(),
      subscriptions: s.subscriptions.items(),
      policies: s.policies.items(),
      bankAccounts: s.bankAccounts.items(),
    };
  }

  private async loadData(): Promise<void> {
    const s = this.store;
    await Promise.all([
      ...[s.transactions, s.messages, s.categories, s.bankAccounts, s.bills, s.billPayments, s.loans, s.subscriptions, s.policies, s.expenses, s.otpCodes].map((c) => c.load()),
      // Everything else the app keeps, for the app search (a part that fails to load is skipped).
      ...[s.calendarEvents, s.eventExceptions, s.vaultPersons, s.vaultDocuments, s.vaultEntities, s.notes, s.goals, s.netWorthItems, s.interestAccounts, s.warrantyCoverages].map((c) => c.load().catch(() => undefined)),
      this.calendar.load().catch(() => undefined),
      // Trips are shared with other members: fetched fresh so balances are current.
      Promise.all([this.trips.trips(), this.trips.allMembers(), this.trips.allExpenses(), this.trips.allSettlements()])
        .then(([trips, members, expenses, settlements]) => (this.tripData = { trips, members, expenses, settlements }))
        .catch(() => undefined),
    ]);
  }

  private data(): AssistantData {
    const s = this.store;
    return {
      transactions: s.transactions.items(),
      messages: s.messages.items(),
      transaction_categories: s.categories.items(),
      bank_accounts: s.bankAccounts.items(),
      bills: s.bills.items(),
      bill_payments: s.billPayments.items(),
      loans: s.loans.items(),
      subscriptions: s.subscriptions.items(),
      insurance_policies: s.policies.items(),
      expenses: s.expenses.items(),
      otp_codes: s.otpCodes.items(),
      trips: this.tripData ?? undefined,
      me: this.auth.userId(),
    };
  }
}
