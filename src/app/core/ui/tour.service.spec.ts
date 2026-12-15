import { TourService } from './tour.service';
import { tourFor } from '../../shared/domain/tours';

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
    expect(t.total()).toBe(4);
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

  it('has no tour for screens without one', () => {
    expect(new TourService().maybeStart('/auth/sign-in', all)).toBe(false);
  });
});
