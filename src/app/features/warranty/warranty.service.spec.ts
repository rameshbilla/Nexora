import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/auth/auth.service';
import { DataGateway } from '../../core/data/data-gateway';
import { MockGateway } from '../../core/data/dev/mock.gateway';
import { DataStore } from '../../core/state/data-store';
import { DEFAULT_REMINDER_DAYS } from '../../shared/domain/warranty';
import { CalendarService } from '../calendar/calendar.service';
import { ProductInput, WarrantyService } from './warranty.service';

const file = (name: string, body: string, type = 'application/pdf') => new File([body], name, { type });

const input = (p: Partial<ProductInput> = {}): ProductInput => ({
  name: 'Dell XPS 13',
  brand: 'Dell',
  model_number: '9340',
  serial_number: '',
  vehicle_number: '',
  category: 'computer',
  purchase_date: '2026-11-01',
  purchase_price: 1_20_000_00,
  seller_name: '',
  seller_contact: '',
  invoice_number: '',
  warranty_provider: 'Dell',
  warranty_type: 'manufacturer',
  warranty_start: '2026-11-01',
  warranty_months: 12,
  warranty_expiry: '2027-10-31',
  coverage: '',
  support_phone: '',
  support_email: '',
  support_url: '',
  notes: '',
  reminder_days: [...DEFAULT_REMINDER_DAYS],
  reminders_on: true,
  ...p,
});

describe('WarrantyService (in-memory data)', () => {
  let svc: WarrantyService;
  let gw: MockGateway;
  let store: DataStore;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: DataGateway, useClass: MockGateway },
        { provide: AuthService, useValue: { userId: signal('dev-user') } },
        { provide: CalendarService, useValue: { scheduleNotifications: () => Promise.resolve(0) } },
      ],
    });
    svc = TestBed.inject(WarrantyService);
    gw = TestBed.inject(DataGateway) as MockGateway;
    store = TestBed.inject(DataStore);
    await svc.load();
  });

  it('creates and edits a product, and shows it on the dashboard', async () => {
    const p = await svc.addProduct(input());
    expect(svc.summary().total).toBe(1);
    expect(svc.view(p.id)!.status).toBe('active');
    await svc.updateProduct(p.id, { warranty_expiry: '2025-01-01', warranty_start: '2024-01-01' });
    expect(svc.view(p.id)!.status).toBe('expired');
    expect(svc.summary().expired).toBe(1);
  });

  it('uploads several files at once into the private warranty folder, and skips a file already attached', async () => {
    const p = await svc.addProduct(input());
    const added = await svc.attach(p.id, [
      { file: file('invoice.pdf', 'invoice-bytes'), role: 'invoice' },
      { file: file('card.jpg', 'card-bytes', 'image/jpeg'), role: 'warranty_card' },
    ]);
    expect(added).toBe(2);
    expect(svc.documentsFor(p.id).map((a) => a.link.doc_role).sort()).toEqual(['invoice', 'warranty_card']);
    expect(svc.documentsFor(p.id).every((a) => a.doc.bucket === 'warranty-documents' && a.doc.storage_path.startsWith('dev-user/'))).toBe(true);
    // Same bytes again: not stored or attached twice.
    expect(await svc.attach(p.id, [{ file: file('invoice copy.pdf', 'invoice-bytes'), role: 'invoice' }])).toBe(0);
    expect(svc.summary().documents).toBe(2);
  });

  it('refuses files of the wrong type or size before uploading', async () => {
    const p = await svc.addProduct(input());
    const upload = vi.spyOn(gw, 'upload');
    await expect(svc.attach(p.id, [{ file: file('x.gif', 'gif', 'image/gif'), role: 'other' }])).rejects.toThrow(/only PDF/);
    expect(upload).not.toHaveBeenCalled();
  });

  it('replaces a file and deletes the old one from storage', async () => {
    const p = await svc.addProduct(input());
    await svc.attach(p.id, [{ file: file('old.pdf', 'old'), role: 'invoice' }]);
    const before = svc.documentsFor(p.id)[0];
    const removeFile = vi.spyOn(gw, 'removeFile');
    await svc.replace(before, file('new.pdf', 'new'));
    const after = svc.documentsFor(p.id);
    expect(after).toHaveLength(1);
    expect(after[0].doc.file_name).toBe('new.pdf');
    expect(after[0].link.doc_role).toBe('invoice');
    expect(removeFile).toHaveBeenCalledWith('warranty-documents', before.doc.storage_path);
    expect(store.documents.items().some((d) => d.id === before.doc.id)).toBe(false);
  });

  it('deletes a file; a file shared with another product is only unlinked', async () => {
    const a = await svc.addProduct(input({ name: 'A' }));
    const b = await svc.addProduct(input({ name: 'B' }));
    await svc.attach(a.id, [{ file: file('combo invoice.pdf', 'combo'), role: 'invoice' }]);
    await svc.attach(b.id, [{ file: file('combo invoice.pdf', 'combo'), role: 'invoice' }]);
    const removeFile = vi.spyOn(gw, 'removeFile');
    await svc.deleteFile(svc.documentsFor(a.id)[0]);
    expect(svc.documentsFor(a.id)).toHaveLength(0);
    expect(svc.documentsFor(b.id)).toHaveLength(1);
    expect(removeFile).not.toHaveBeenCalled();
    await svc.deleteFile(svc.documentsFor(b.id)[0]);
    expect(removeFile).toHaveBeenCalledTimes(1);
  });

  it('deleting a product removes its files, service history and claims', async () => {
    const p = await svc.addProduct(input());
    await svc.attach(p.id, [{ file: file('inv.pdf', 'inv'), role: 'invoice' }]);
    await svc.addService({ product_id: p.id, service_date: '2026-11-20', description: 'Battery swap', service_center: '', cost: 0, under_warranty: true });
    await svc.addClaim({ product_id: p.id, claim_date: '2026-11-21', issue: 'Hinge loose', claim_number: '', status: 'open', resolution: '', resolved_on: null });
    const removeFile = vi.spyOn(gw, 'removeFile');
    await svc.deleteProduct(p.id);
    expect(svc.view(p.id)).toBeUndefined();
    expect(removeFile).toHaveBeenCalledTimes(1);
    expect(svc.servicesFor(p.id)).toEqual([]);
    expect(svc.claimsFor(p.id)).toEqual([]);
    expect(svc.summary().documents).toBe(0);
  });
});
