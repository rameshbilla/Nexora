import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SettingsService } from '../../core/settings/settings.service';
import { ThemeService } from '../../core/ui/theme.service';
import { ToastService } from '../../core/ui/toast.service';
import { bulbDrop, PULL_TO_SWITCH, ThemeBulbComponent } from './theme-bulb.component';

describe('bulbDrop', () => {
  it('follows the finger, then gets stiffer up to a limit', () => {
    expect(bulbDrop(-20)).toBe(0);
    expect(bulbDrop(30)).toBe(30);
    expect(bulbDrop(PULL_TO_SWITCH + 20)).toBe(PULL_TO_SWITCH + 10);
    expect(bulbDrop(900)).toBe(84);
  });
});

describe('ThemeBulbComponent', () => {
  const dark = signal(false);
  let modes: string[];
  let saved: unknown[];
  let fixture: ComponentFixture<ThemeBulbComponent>;
  const at = (clientY: number) => ({ isPrimary: true, button: 0, pointerId: 1, clientX: 10, clientY }) as PointerEvent;
  const pull = (by: number) => {
    const c = fixture.componentInstance;
    c.down(at(0));
    c.move(at(by));
    c.up();
    c.tap({ detail: 1 } as MouseEvent); // browsers send a click after the drag
  };

  beforeEach(() => {
    dark.set(false);
    modes = [];
    saved = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: ThemeService, useValue: { dark, switchFor: (m: string) => { modes.push(m); dark.set(m === 'dark'); } } },
        { provide: SettingsService, useValue: { settings: () => ({ theme: saved.length ? 'system' : 'dark' }), update: async (p: unknown) => void saved.push(p) } },
        { provide: ToastService, useValue: { error: async () => undefined } },
      ],
    });
    fixture = TestBed.createComponent(ThemeBulbComponent);
    fixture.detectChanges();
    const b = fixture.nativeElement.querySelector('button') as HTMLElement;
    b.setPointerCapture = () => undefined;
  });

  it('switches once per pull, and back again', () => {
    pull(60);
    expect(modes).toEqual(['dark']);
    pull(60);
    expect(modes).toEqual(['dark', 'light']);
    expect(saved).toEqual([{ theme: 'system' }]); // automatic from now on, saved once
  });

  it('a short pull springs back without switching', () => {
    pull(20);
    expect(modes).toEqual([]);
    expect(fixture.componentInstance.drop()).toBe(0);
  });

  it('swings once when the screen opens, without switching the light', () => {
    const rig = fixture.nativeElement.querySelector('.rig') as HTMLElement;
    let played = 0;
    rig.animate = () => { played++; return { playState: 'running', cancel: () => undefined } as unknown as Animation; };
    fixture.componentInstance.greet();
    fixture.componentInstance.greet(); // still swinging
    expect(played).toBe(1);
    expect(modes).toEqual([]);
  });

  it('a tap or the keyboard switches too', () => {
    (fixture.nativeElement.querySelector('button') as HTMLElement).click();
    fixture.detectChanges();
    expect(modes).toEqual(['dark']);
    expect(fixture.nativeElement.querySelector('button').getAttribute('aria-checked')).toBe('false');
  });
});
