import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { SCREEN_PRIVACY, ScreenPrivacyService } from './screen-privacy.service';

describe('ScreenPrivacyService', () => {
  it('allows screenshots only while a super admin is signed in', () => {
    const superAdmin = signal(false);
    const calls: boolean[] = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { superAdmin } },
        { provide: SCREEN_PRIVACY, useValue: { setScreenshots: async (o: { allowed: boolean }) => void calls.push(o.allowed) } },
      ],
    });
    TestBed.inject(ScreenPrivacyService).start();
    TestBed.tick();
    superAdmin.set(true);
    TestBed.tick();
    superAdmin.set(false); // signed out, or another account
    TestBed.tick();
    expect(calls).toEqual([false, true, false]);
  });
});
