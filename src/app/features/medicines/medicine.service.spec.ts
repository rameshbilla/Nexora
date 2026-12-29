import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/auth/auth.service';
import { DataGateway } from '../../core/data/data-gateway';
import { MockGateway } from '../../core/data/dev/mock.gateway';
import { DataStore } from '../../core/state/data-store';
import { addDaysIso, todayIso } from '../../shared/domain/day-math';
import { CalendarService } from '../calendar/calendar.service';
import { MedicineInput, MedicineService, StockInput } from './medicine.service';

const input = (p: Partial<MedicineInput> = {}): MedicineInput => ({
  medicine_name: 'Testamol', generic_name: '', brand_name: '', manufacturer: '', category_id: null, active_ingredients: '', strength: '', dosage_form: '', uses: 'Fever', age_restrictions: '', min_age: null, max_age: null, side_effects: '', contraindications: '',
  allergy_warnings: '', pregnancy_warnings: '', drug_interactions: '', prescription_required: 'unknown', otc_status: 'unknown', drug_schedule: '', storage_instructions: '', personal_notes: '', ...p,
});
const today = todayIso();
const stock = (medicine_id: string, p: Partial<StockInput> = {}): StockInput => ({ medicine_id, quantity: 10, unit: 'tablets', purchase_date: null, expiry_date: addDaysIso(today, 40), batch_number: '', storage_location: '', family_member_id: null, personal_notes: '', reminders_on: true, reminder_days: [30, 7, 0], ...p });

describe('MedicineService (in-memory data)', () => {
  let svc: MedicineService;
  let store: DataStore;
  let scheduled = 0;

  beforeEach(async () => {
    scheduled = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: DataGateway, useClass: MockGateway },
        { provide: AuthService, useValue: { userId: signal('dev-user') } },
        { provide: CalendarService, useValue: { scheduleNotifications: () => (scheduled++, Promise.resolve(0)) } },
      ],
    });
    svc = TestBed.inject(MedicineService);
    store = TestBed.inject(DataStore);
    await svc.load();
  });

  it('adds, edits, archives and deletes', async () => {
    const m = await svc.save(null, input());
    expect(svc.counts().total).toBe(1);
    expect(svc.verification(m).state).toBe('unverified');
    await svc.save(m.id, input({ medicine_name: 'Testamol 2', min_age: 12 }));
    expect(svc.medicine(m.id)?.medicine_name).toBe('Testamol 2');
    expect(svc.counts().age).toBe(1);
    await svc.setArchived(m.id, true);
    expect([svc.medicines().length, svc.archived().length]).toEqual([0, 1]);
    await svc.setArchived(m.id, false);
    await svc.saveStock(null, stock(m.id));
    await svc.addSource({ medicine_id: m.id, source_type: 'label', source_name: 'Leaflet', source_url: '', verification_status: 'unverified', verified_date: null, reviewer: '', version: '' });
    await svc.delete(m.id);
    await svc.load(true);
    expect([svc.medicines().length, svc.stock().length, svc.sources().length, store.medicineReminders.items().length]).toEqual([0, 0, 0, 0]);
  });

  it('saves a scheduled medicine as prescription only', async () => {
    const m = await svc.save(null, input({ drug_schedule: 'H', otc_status: 'otc', prescription_required: 'no' }));
    expect(m).toMatchObject({ prescription_required: 'yes', otc_status: 'not_otc' });
    expect(svc.counts()).toMatchObject({ rx: 1, otc: 0 });
  });

  it('asks for a new check when a fact changes, not when a note does', async () => {
    const m = await svc.save(null, input());
    await svc.addSource({ medicine_id: m.id, source_type: 'label', source_name: 'Leaflet', source_url: '', verification_status: 'verified', verified_date: today, reviewer: 'Me', version: '1' });
    const state = () => svc.verification(svc.medicine(m.id)!).state;
    expect(state()).toBe('verified');
    await svc.save(m.id, input({ personal_notes: 'blue box' }));
    expect(state()).toBe('verified');
    await svc.save(m.id, input({ uses: 'Something else' }));
    expect(state()).toBe('needs_recheck');
    await svc.deleteSource(svc.sourcesOf(m.id)[0]);
    expect(state()).toBe('unverified');
  });

  it('keeps reminders in step with the expiry date, the days and a refill date', async () => {
    const m = await svc.save(null, input());
    const { stock: s, remindersOk } = await svc.saveStock(null, stock(m.id), addDaysIso(today, 5));
    expect(remindersOk).toBe(true);
    expect(svc.upcomingReminders(s.id)).toEqual([10, 33, 40].map((n) => addDaysIso(today, n)));
    expect(svc.refillDate(s.id)).toBe(addDaysIso(today, 5));
    await svc.saveStock(s.id, stock(m.id, { expiry_date: addDaysIso(today, 20), reminder_days: [7, 1] }), null);
    expect(svc.upcomingReminders(s.id)).toEqual([13, 19].map((n) => addDaysIso(today, n)));
    expect(svc.refillDate(s.id)).toBeNull();
    await svc.dismiss(s.id);
    expect(svc.upcomingReminders(s.id)).toEqual([]);
    expect(scheduled).toBeGreaterThanOrEqual(3);
  });

  it('assigns packs to family members and warns about their age', async () => {
    const p = await store.vaultPersons.add({ display_name: 'Chinni', date_of_birth: addDaysIso(today, -365 * 5) } as Parameters<typeof store.vaultPersons.add>[0]);
    const m = await svc.save(null, input({ min_age: 12 }));
    await svc.saveStock(null, stock(m.id, { family_member_id: p.id }));
    expect(svc.counts().family).toBe(1);
    expect(svc.stock()[0].conflict).toContain('Chinni is');
  });

  it('keeps custom categories unique, and medicines when one is deleted', async () => {
    const id = await svc.saveCategory(null, 'Eye Care');
    await expect(svc.saveCategory(null, 'eye care')).rejects.toThrow('already exists');
    await expect(svc.saveCategory(null, 'Fever')).rejects.toThrow('already exists');
    const m = await svc.save(null, input({ category_id: id }));
    expect(svc.categoryCounts().get(id)).toBe(1);
    await svc.deleteCategory(id);
    expect(svc.medicine(m.id)?.category_id).toBeNull();
  });

  it('answers from saved records and deletes everything on request', async () => {
    const m = await svc.save(null, input());
    await svc.saveStock(null, stock(m.id));
    await svc.saveCategory(null, 'Eye Care');
    expect(svc.answer('fever medicines', false)?.reply.items.map((i) => i.label)).toEqual(['Testamol']);
    await svc.deleteAll();
    expect([svc.medicines().length, svc.stock().length, svc.categories().filter((c) => c.custom).length]).toEqual([0, 0, 0]);
  });
});
