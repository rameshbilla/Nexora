import { Paise } from './domain';

export interface AssistantItem {
  label: string;
  amount: Paise | null;
  detail: string;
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
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  reply?: AssistantReply;
  error?: string;
  at: string;
}
