import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, provideRouter, RouterStateSnapshot, UrlTree } from '@angular/router';
import { ConsentService } from '../consent/consent.service';
import { AuthService } from './auth.service';
import { authGuard, consentGuard, guestGuard } from './guards';

/**
 * Regression: guards used to call inject(Router) after `await`, which throws NG0203
 * outside an injection context and left the app on a blank screen for signed-out users.
 */
describe('route guards', () => {
  const route = {} as ActivatedRouteSnapshot;
  const state = { url: '/tabs/home' } as RouterStateSnapshot;

  function setup(status: 'signed_in' | 'signed_out', consented = true) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { init: () => Promise.resolve(), status: () => status } },
        { provide: ConsentService, useValue: { hasRequired: () => Promise.resolve(consented) } },
      ],
    });
  }

  const run = (guard: typeof authGuard) => TestBed.runInInjectionContext(() => guard(route, state)) as Promise<boolean | UrlTree>;

  it('sends signed-out users to Welcome instead of throwing', async () => {
    setup('signed_out');
    const result = await run(authGuard);
    expect(result instanceof UrlTree && result.toString()).toBe('/welcome');
  });

  it('sends signed-in users away from guest pages', async () => {
    setup('signed_in');
    const result = await run(guestGuard);
    expect(result instanceof UrlTree && result.toString()).toBe('/tabs/home');
  });

  it('sends users without consent to the consent screen', async () => {
    setup('signed_in', false);
    const result = await run(consentGuard);
    expect(result instanceof UrlTree && result.toString()).toBe('/onboarding/consent');
  });

  it('lets signed-in, consented users through', async () => {
    setup('signed_in', true);
    expect(await run(authGuard)).toBe(true);
    expect(await run(consentGuard)).toBe(true);
  });
});
