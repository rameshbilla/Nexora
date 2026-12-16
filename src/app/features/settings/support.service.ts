import { inject, Injectable } from '@angular/core';
import { DataGateway } from '../../core/data/data-gateway';

export type TicketStatus = 'open' | 'in_progress' | 'waiting_user' | 'resolved' | 'closed';

export interface SupportTicket {
  id: string;
  number: number;
  subject: string;
  description: string;
  category: string;
  status: TicketStatus;
  resolution: string;
  created_at: string;
  updated_at: string;
}

export interface TicketEvent {
  id: number;
  at: string;
  author_type: 'user' | 'admin' | 'system';
  kind: 'created' | 'comment' | 'status' | 'priority' | 'assignment' | 'category';
  body: string;
  from_value: string | null;
  to_value: string | null;
}

export interface SupportGrant {
  id: string;
  granted_at: string;
  expires_at: string;
  revoked_at: string | null;
}

export const TICKET_CATEGORIES = [
  { value: 'account', label: 'My account' },
  { value: 'login', label: 'Signing in' },
  { value: 'sync', label: 'Data not syncing' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'feature', label: 'Feature request' },
  { value: 'bug', label: 'Something is broken' },
  { value: 'data_privacy', label: 'Privacy & my data' },
  { value: 'billing', label: 'Plan & billing' },
  { value: 'other', label: 'Something else' },
] as const;

export const STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  waiting_user: 'Waiting for you',
  resolved: 'Resolved',
  closed: 'Closed',
};

/** The subject that marks a ticket as the user's "Chat with admin" conversation (see migration 0031). */
export const CHAT_SUBJECT = 'Chat with admin';

const TICKET_COLUMNS = 'id,number,subject,description,category,status,resolution,created_at,updated_at';

/**
 * The user's side of support: their own tickets (RLS limits them to their rows; staff-only
 * notes are never returned) and the time-limited permission for support staff to see
 * diagnostics. Diagnostics are record counts and sync status only, never amounts or content.
 */
@Injectable({ providedIn: 'root' })
export class SupportService {
  private readonly gateway = inject(DataGateway);

  /** The user's support requests; the chat conversations only when `includeChat` is set. */
  async tickets(includeChat = false): Promise<SupportTicket[]> {
    const rows = await this.gateway.select<SupportTicket>('support_tickets', { columns: TICKET_COLUMNS, orderBy: 'created_at', ascending: false, limit: 50 });
    return includeChat ? rows : rows.filter((t) => t.subject !== CHAT_SUBJECT);
  }

  async ticket(id: string): Promise<{ ticket: SupportTicket | null; events: TicketEvent[] }> {
    const [rows, events] = await Promise.all([
      this.gateway.select<SupportTicket>('support_tickets', { columns: TICKET_COLUMNS, eq: { id }, limit: 1 }),
      this.gateway.select<TicketEvent>('support_ticket_events', { columns: 'id,at,author_type,kind,body,from_value,to_value', eq: { ticket_id: id }, orderBy: 'at', ascending: true }),
    ]);
    return { ticket: rows[0] ?? null, events };
  }

  create(t: { subject: string; description: string; category: string }): Promise<SupportTicket> {
    return this.gateway.insertRow<SupportTicket>('support_tickets', {
      subject: t.subject.trim().slice(0, 140),
      description: t.description.trim().slice(0, 5000),
      category: t.category,
    });
  }

  comment(ticketId: string, body: string): Promise<TicketEvent> {
    // author_type and kind are also forced by a database trigger for app users.
    return this.gateway.insertRow<TicketEvent>('support_ticket_events', { ticket_id: ticketId, body: body.trim().slice(0, 5000), author_type: 'user', kind: 'comment' });
  }

  /** The grant in force right now, if any. */
  async activeGrant(): Promise<SupportGrant | null> {
    const rows = await this.gateway.select<SupportGrant>('support_access_grants', { columns: 'id,granted_at,expires_at,revoked_at', orderBy: 'granted_at', ascending: false, limit: 10 });
    const now = Date.now();
    return rows.find((g) => !g.revoked_at && Date.parse(g.expires_at) > now) ?? null;
  }

  grant(hours: number): Promise<SupportGrant> {
    const h = Math.min(Math.max(1, Math.round(hours)), 7 * 24);
    // A minute short of the limit so clock differences can never break the 7-day check.
    const expires = new Date(Date.now() + h * 3_600_000 - 60_000).toISOString();
    return this.gateway.insertRow<SupportGrant>('support_access_grants', { expires_at: expires });
  }

  revoke(id: string): Promise<SupportGrant> {
    return this.gateway.updateRow<SupportGrant>('support_access_grants', id, { revoked_at: new Date().toISOString() });
  }
}
