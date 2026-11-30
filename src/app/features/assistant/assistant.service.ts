import { inject, Injectable, signal } from '@angular/core';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { answerQuestion, AssistantData } from '../../shared/domain/assistant-engine';
import { AssistantReply, ChatTurn } from '../../shared/models/assistant';

export const MAX_QUESTION_LENGTH = 500;

/**
 * Chat state for the AI Financial Assistant.
 *
 * Questions are answered ON THE DEVICE first by the assistant engine, which searches the
 * user's transactions, bills and messages by period, category and payee. Only questions
 * the engine does not understand go to the `financial-assistant` Edge Function (when AI
 * processing is allowed); if that is unavailable the user gets the on-device help reply.
 */
@Injectable({ providedIn: 'root' })
export class AssistantService {
  private readonly gateway = inject(DataGateway);
  private readonly store = inject(DataStore);
  private readonly _turns = signal<ChatTurn[]>([]);
  private readonly _busy = signal(false);
  readonly turns = this._turns.asReadonly();
  readonly busy = this._busy.asReadonly();
  readonly threadId = crypto.randomUUID();

  async ask(question: string, allowServer = true): Promise<void> {
    const q = question.trim().slice(0, MAX_QUESTION_LENGTH);
    if (!q || this._busy()) return;
    this._turns.update((t) => [...t, { id: crypto.randomUUID(), role: 'user', text: q, at: new Date().toISOString() }]);
    this._busy.set(true);
    try {
      await this.loadData();
      const local = answerQuestion(q, this.data());
      let reply: AssistantReply = local.reply;
      if (!local.understood && allowServer) {
        reply = await this.gateway.invoke<AssistantReply>('financial-assistant', { question: q, thread_id: this.threadId }).catch((err: unknown) => {
          if (err instanceof DataError && err.code === 'offline') return { ...local.reply, answer: `You are offline, so I can only answer from data on this phone. ${local.reply.answer}` };
          return local.reply;
        });
      }
      this._turns.update((t) => [...t, { id: crypto.randomUUID(), role: 'assistant', text: reply.answer, reply, at: new Date().toISOString() }]);
    } catch {
      this._turns.update((t) => [...t, { id: crypto.randomUUID(), role: 'assistant', text: '', error: 'I could not answer that right now. Please try again.', at: new Date().toISOString() }]);
    } finally {
      this._busy.set(false);
    }
  }

  clear(): void {
    this._turns.set([]);
  }

  private loadData(): Promise<unknown> {
    const s = this.store;
    return Promise.all(
      [s.transactions, s.messages, s.categories, s.bankAccounts, s.bills, s.billPayments, s.loans, s.subscriptions, s.policies, s.expenses].map((c) => c.load()),
    );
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
    };
  }
}
