import { TourService } from './tour.service';
import { tourFor, toursFor } from '../../shared/domain/tours';

describe('TourService', () => {
  beforeEach(() => {
    // In-memory localStorage for the test environment.
    const m = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() },
    });
  });
  const all = () => true;

  it('shows a screen tour once, skipping steps whose element is not on screen', () => {
    const t = new TourService();
    expect(t.maybeStart('/tabs/home', (sel) => sel !== 'ion-tab-bar')).toBe(true);
    expect(t.step()!.title).toContain('Welcome');
    expect(t.total()).toBe(10);
    t.finish();
    expect(t.maybeStart('/tabs/home', all)).toBe(false);
    expect(t.maybeStart('/tabs/messages?x=1', all)).toBe(true);
  });

  it('walks forward and back, and finishing on the last step marks it seen', () => {
    const t = new TourService();
    t.maybeStart('/assistant', all);
    t.next();
    expect(t.isLast()).toBe(true);
    t.back();
    expect(t.index()).toBe(0);
    t.next();
    t.next();
    expect(t.active()).toBeNull();
    expect(t.maybeStart('/assistant', all)).toBe(false);
  });

  it('"Don\'t show tips again" turns every tour off; reset brings them back', () => {
    const t = new TourService();
    t.maybeStart('/tabs/home', all);
    t.turnOff();
    expect(t.maybeStart('/tabs/finance', all)).toBe(false);
    t.reset();
    expect(t.maybeStart('/tabs/home', all)).toBe(true);
  });

  it('matches the notes list and editor, but not a note detail page', () => {
    expect(tourFor('/notes')?.key).toBe('notes');
    expect(tourFor('/notes/new?folder=x')?.key).toBe('note-editor');
    expect(tourFor('/notes/abc-123/edit')?.key).toBe('note-editor');
    expect(tourFor('/notes/abc-123')).toBeNull();
    expect(tourFor('/notes/trash')).toBeNull();
  });

  it('shows "what\'s new" on Home to people who already took the Home tour', () => {
    localStorage.setItem('nx.tours.seen', JSON.stringify(['home']));
    const t = new TourService();
    // Nothing new on screen yet (no banks or quick links): wait for a later visit.
    expect(t.maybeStart('/tabs/home', (sel) => sel === 'ion-tab-bar')).toBe(false);
    expect(t.maybeStart('/tabs/home', all)).toBe(true);
    expect(t.active()!.tour.key).toBe('home-new-0.4.2');
    t.finish();
    expect(t.maybeStart('/tabs/home', all)).toBe(true);
    expect(t.active()!.tour.key).toBe('home-new-0.3.7');
    t.finish();
    expect(t.maybeStart('/tabs/home', all)).toBe(false);
  });

  it('new users who finish the full Home tour do not get "what\'s new" too', () => {
    const t = new TourService();
    t.maybeStart('/tabs/home', all);
    t.finish();
    expect(t.maybeStart('/tabs/home', all)).toBe(false);
  });

  it('matches the Smart Links and bank screens', () => {
    expect(tourFor('/links')?.key).toBe('smart-links');
    expect(tourFor('/links/new?source=sms')?.key).toBe('link-form');
    expect(tourFor('/links/abc-1')?.key).toBe('link-detail');
    expect(tourFor('/links/quick-access')?.key).toBe('links-quick-access');
    expect(tourFor('/links/categories')).toBeNull();
    expect(tourFor('/finance/accounts')?.key).toBe('banks');
    expect(tourFor('/finance/accounts/hdfc')?.key).toBe('bank-detail');
    expect(tourFor('/settings/share-app')?.key).toBe('share-app');
    expect(tourFor('/tasks')?.key).toBe('tasks');
    expect(tourFor('/reports')?.key).toBe('reports');
    expect(tourFor('/finance/cards/abc')?.key).toBe('card-emis');
    expect(tourFor('/analytics?tab=income')?.key).toBe('analytics');
    expect(tourFor('/goals')?.key).toBe('goals');
    expect(tourFor('/finance/cards/new')).toBeNull();
    expect(tourFor('/tasks/new?reminder=1')?.key).toBe('task-form');
    expect(tourFor('/tasks/abc')).toBeNull();
    expect(toursFor('/tabs/home').map((x) => x.key)).toEqual(['home', 'home-new-0.4.2', 'home-new-0.3.7']);
  });

  it('has no tour for screens without one', () => {
    expect(new TourService().maybeStart('/auth/sign-in', all)).toBe(false);
  });
});
