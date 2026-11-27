import { inject, Injectable, signal } from '@angular/core';
import { Consent, ConsentType } from '../../shared/models/domain';
import { DataGateway } from '../data/data-gateway';

/** Bump when the Terms / Privacy Policy text changes; users are asked again. */
export const CONSENT_VERSION = '2026-11';
export const REQUIRED_CONSENTS: ConsentType[] = ['terms', 'privacy'];

@Injectable({ providedIn: 'root' })
export class ConsentService {
  private readonly data = inject(DataGateway);
  private readonly _consents = signal<Consent[] | null>(null);
  readonly consents = this._consents.asReadonly();

  async load(force = false): Promise<Consent[]> {
    if (!force && this._consents()) return this._consents()!;
    const rows = await this.data.list('consents');
    this._consents.set(rows);
    return rows;
  }

  isGranted(type: ConsentType, rows: Consent[] | null = this._consents()): boolean {
    return !!rows?.some((c) => c.consent_type === type && c.granted && !c.revoked_at && c.version === CONSENT_VERSION);
  }

  async hasRequired(): Promise<boolean> {
    try {
      const rows = await this.load();
      return REQUIRED_CONSENTS.every((t) => this.isGranted(t, rows));
    } catch {
      return false;
    }
  }

  /** Records each consent as a new row, so the history of what was agreed is kept. */
  async grant(types: ConsentType[]): Promise<void> {
    const now = new Date().toISOString();
    for (const consent_type of types) {
      await this.data.insert('consents', { consent_type, version: CONSENT_VERSION, granted: true, granted_at: now, revoked_at: null });
    }
    await this.load(true);
  }

  async revoke(type: ConsentType): Promise<void> {
    const rows = await this.load();
    const now = new Date().toISOString();
    for (const c of rows.filter((r) => r.consent_type === type && r.granted && !r.revoked_at)) {
      await this.data.update('consents', c.id, { revoked_at: now });
    }
    await this.load(true);
  }
}
