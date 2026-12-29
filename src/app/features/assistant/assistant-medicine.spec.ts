import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/auth/auth.service';
import { AppConfigService } from '../../core/config/app-config.service';
import { DataGateway } from '../../core/data/data-gateway';
import { MockGateway } from '../../core/data/dev/mock.gateway';
import { PasswordVaultService } from '../../core/security/password-vault.service';
import { DataStore } from '../../core/state/data-store';
import { med } from '../../shared/domain/medicine-fixtures';
import { CalendarService } from '../calendar/calendar.service';
import { TripsRepository } from '../trips/data/trips.repository';
import { AssistantService } from './assistant.service';

/** Privacy rule: medicine questions and records never leave the phone, even when AI processing is allowed. */
describe('AssistantService: medicine questions', () => {
  let svc: AssistantService;
  let sent: string[];

  beforeEach(async () => {
    sent = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: DataGateway, useClass: MockGateway },
        { provide: AuthService, useValue: { userId: signal('dev-user') } },
        { provide: CalendarService, useValue: { scheduleNotifications: () => Promise.resolve(0) } },
        { provide: AppConfigService, useValue: { isAvailable: () => true } },
        { provide: PasswordVaultService, useValue: { load: () => Promise.resolve([]) } },
        { provide: TripsRepository, useValue: {} },
      ],
    });
    const gateway = TestBed.inject(DataGateway);
    gateway.invoke = ((name: string) => (sent.push(name), Promise.reject(new Error('server called')))) as typeof gateway.invoke;
    svc = TestBed.inject(AssistantService);
    const { id: _i, user_id: _u, created_at: _c, updated_at: _p, deleted_at: _d, ...row } = med('x', { medicine_name: 'Testamol', uses: 'Fever' });
    await TestBed.inject(DataStore).medicines.add(row);
  });

  it('answers on the phone from the chat and from the Medicine Assistant', async () => {
    for (const [q, topic] of [['fever medicines', undefined], ['జ్వరం మందులు చూపించు', undefined], ['Can I take Testamol?', undefined], ['chest pain what to take', undefined], ['something nobody can answer', 'medicine']] as const) {
      await svc.ask(q, true, topic);
      const last = svc.turns().at(-1)!;
      expect(last.role).toBe('assistant');
      expect(last.topic).toBe('medicine');
      expect(last.error).toBeUndefined();
    }
    expect(sent).toEqual([]);
  });

  it('clears only the medicine chat from its own screen', async () => {
    await svc.ask('fever medicines', true, 'medicine');
    expect(svc.turns().length).toBe(2);
    svc.clear('medicine');
    expect(svc.turns()).toEqual([]);
  });
});
