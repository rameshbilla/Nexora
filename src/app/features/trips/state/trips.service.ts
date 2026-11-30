import { computed, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { computeBalances } from '../../../shared/domain/trip/balances';
import { Trip, TripExpense, TripMember, TripSettlement } from '../../../shared/models/trips';
import { TripInvite, TripsRepository } from '../data/trips.repository';

export interface TripCard {
  trip: Trip;
  members: number;
  expenses: number;
  total: number;
  /** My net balance in this trip (positive: to receive). */
  myNet: number;
  /** Effective status: upcoming/ongoing/completed by dates unless archived or set explicitly. */
  status: Trip['status'];
}

/** Trips landing screen: my trips, my balance in each, and invitations waiting for me. */
@Injectable({ providedIn: 'root' })
export class TripsService {
  private readonly repo = inject(TripsRepository);
  private readonly auth = inject(AuthService);

  private readonly trips = signal<Trip[]>([]);
  private readonly members = signal<TripMember[]>([]);
  private readonly expenses = signal<TripExpense[]>([]);
  private readonly settlements = signal<TripSettlement[]>([]);
  readonly invitations = signal<TripInvite[]>([]);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);

  readonly cards = computed<TripCard[]>(() => {
    const me = this.auth.userId();
    return this.trips().map((trip) => {
      const members = this.members().filter((m) => m.trip_id === trip.id);
      const expenses = this.expenses().filter((e) => e.trip_id === trip.id);
      const sheet = computeBalances(members.map((m) => m.id), expenses, this.settlements().filter((s) => s.trip_id === trip.id));
      const mine = members.find((m) => m.user_id === me);
      return {
        trip,
        members: members.filter((m) => m.status !== 'removed').length,
        expenses: expenses.filter((e) => !e.deleted_at).length,
        total: expenses.filter((e) => !e.deleted_at).reduce((s, e) => s + e.amount_base, 0),
        myNet: sheet.members.find((b) => b.memberId === mine?.id)?.net ?? 0,
        status: effectiveStatus(trip),
      };
    });
  });

  readonly active = computed(() => this.cards().filter((c) => c.status !== 'archived').sort((a, b) => rank(a) - rank(b) || b.trip.start_date.localeCompare(a.trip.start_date)));
  readonly archived = computed(() => this.cards().filter((c) => c.status === 'archived'));
  readonly totals = computed(() => {
    const live = this.active();
    return {
      toReceive: live.reduce((s, c) => s + Math.max(0, c.myNet), 0),
      toPay: live.reduce((s, c) => s + Math.max(0, -c.myNet), 0),
    };
  });

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [trips, members, expenses, settlements, invitations] = await Promise.all([
        this.repo.trips(),
        this.repo.allMembers(),
        this.repo.allExpenses(),
        this.repo.allSettlements(),
        this.repo.invitations().catch(() => []),
      ]);
      this.trips.set(trips);
      this.members.set(members);
      this.expenses.set(expenses);
      this.settlements.set(settlements);
      this.invitations.set(invitations);
      this.loaded.set(true);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not load your trips.');
    } finally {
      this.loading.set(false);
    }
  }

  async respond(invitationId: string, accept: boolean) {
    const r = await this.repo.respondInvitation(invitationId, accept);
    await this.load();
    return r;
  }

  async create(row: Parameters<TripsRepository['createTrip']>[0]) {
    const t = await this.repo.createTrip(row);
    await this.load();
    return t;
  }
}

export function effectiveStatus(t: Trip, today = new Date()): Trip['status'] {
  if (t.status === 'archived' || t.status === 'completed') return t.status;
  const d = today.toISOString().slice(0, 10);
  if (d < t.start_date) return 'upcoming';
  if (d > t.end_date) return 'completed';
  return 'ongoing';
}

function rank(c: TripCard): number {
  return { ongoing: 0, upcoming: 1, completed: 2, archived: 3 }[c.status];
}
