import { inject, Injectable, signal } from '@angular/core';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { AssistantReply, ChatTurn } from '../../shared/models/assistant';

export const MAX_QUESTION_LENGTH = 500;

/**
 * Chat state for the AI Financial Assistant. Questions go to the `financial-assistant`
 * Edge Function, which answers from SQL results only; nothing here calls Claude directly.
 */
@Injectable({ providedIn: 'root' })
export class AssistantService {
  private readonly gateway = inject(DataGateway);
  private readonly _turns = signal<ChatTurn[]>([]);
  private readonly _busy = signal(false);
  readonly turns = this._turns.asReadonly();
  readonly busy = this._busy.asReadonly();
  readonly threadId = crypto.randomUUID();

  async ask(question: string): Promise<void> {
    const q = question.trim().slice(0, MAX_QUESTION_LENGTH);
    if (!q || this._busy()) return;
    this._turns.update((t) => [...t, { id: crypto.randomUUID(), role: 'user', text: q, at: new Date().toISOString() }]);
    this._busy.set(true);
    try {
      const reply = await this.gateway.invoke<AssistantReply>('financial-assistant', { question: q, thread_id: this.threadId });
      this._turns.update((t) => [...t, { id: crypto.randomUUID(), role: 'assistant', text: reply.answer, reply, at: new Date().toISOString() }]);
    } catch (err) {
      const msg =
        err instanceof DataError && err.code === 'rate_limited'
          ? "You've reached today's assistant limit. It resets at midnight."
          : err instanceof DataError && err.code === 'offline'
            ? 'You are offline. Connect to the internet to ask the assistant.'
            : 'I could not answer that right now. Please try again.';
      this._turns.update((t) => [...t, { id: crypto.randomUUID(), role: 'assistant', text: '', error: msg, at: new Date().toISOString() }]);
    } finally {
      this._busy.set(false);
    }
  }

  clear(): void {
    this._turns.set([]);
  }
}
