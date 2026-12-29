import { Paise } from './domain';

export interface AssistantItem {
  label: string;
  amount: Paise | null;
  detail: string;
  /** App route to open the record (card, trip, message, transaction…). */
  link?: string | null;
  /** Password-vault entry id: the chat shows a fingerprint-protected "Show password" button. Local only. */
  secretId?: string;
  /** Medicine answers: warning badges, where the information came from, and what is not recorded. */
  warnings?: string[];
  source?: string;
  missing?: string;
}

/**
 * Reply shape returned by the `financial-assistant` Edge Function. Every figure in
 * `items` and `total` comes from a SQL tool result; the server rejects replies that
 * mention amounts not present in those results.
 */
export interface AssistantReply {
  answer: string;
  items: AssistantItem[];
  total: Paise | null;
  totalLabel: string | null;
  suggestions: string[];
  /** Disclaimer shown under the answer (medicine answers). */
  notice?: string;
  /** Urgent: shown as a red alert (possible medical emergency). */
  alert?: boolean;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  reply?: AssistantReply;
  error?: string;
  /** Part of the Medicine Assistant's conversation. Answered on this phone only. */
  topic?: 'medicine';
  at: string;
}
