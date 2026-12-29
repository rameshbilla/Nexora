import { inject } from '@angular/core';
import { CustomersService } from '../../features/customers/customers.service';
import { PortalService } from '../../features/portal/portal.service';
import { CanActivateFn, Router } from '@angular/router';
import { ConsentService } from '../consent/consent.service';
import { SecureStore } from '../native/secure-storage';
import { AppLockService } from '../security/app-lock.service';

export const PERMISSIONS_DONE_KEY = 'onboarding.permissions.v1';
import { AuthService } from './auth.service';

// Note: every inject() call must happen BEFORE the first `await`. After an await the
// guard is no longer in an injection context and Angular throws NG0203, which aborts
// navigation and leaves a blank screen.

/** Signed-in users only; everyone else goes to the Welcome screen. */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.init();
  return auth.status() === 'signed_in' ? true : router.parseUrl('/welcome');
};

/** Signed-out users only (welcome, sign-in, sign-up). */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.init();
  return auth.status() === 'signed_in' ? router.parseUrl('/tabs/home') : true;
};

/** Requires the current Terms and Privacy consents before any data screen. */
export const consentGuard: CanActivateFn = async () => {
  const consent = inject(ConsentService);
  const router = inject(Router);
  return (await consent.hasRequired()) ? true : router.parseUrl('/onboarding/consent');
};

/** Shows the biometric lock screen when the app is locked. */
export const unlockedGuard: CanActivateFn = async (_route, state) => {
  const lock = inject(AppLockService);
  const router = inject(Router);
  await lock.init();
  return lock.locked() ? router.createUrlTree(['/lock'], { queryParams: { next: state.url } }) : true;
};

/** First visit on this device after sign-in: show the permissions screen once. */
export const permissionsOnboardedGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const done = (await SecureStore.get({ key: PERMISSIONS_DONE_KEY }).catch(() => ({ value: null }))).value === '1';
  return done ? true : router.parseUrl('/onboarding/permissions');
};

/** Accounts the super admin created or reset must choose their own password before using the app. */
export const passwordChangedGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.init();
  return auth.mustChangePassword() ? router.parseUrl('/account/password') : true;
};

/** The super admin's user management screens. */
export const superAdminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.init();
  return auth.superAdmin() ? true : router.parseUrl('/tabs/home');
};

/** Customer management: the server decides who is an owner; every call is checked there again. */
export const portalOwnerGuard: CanActivateFn = async () => {
  const customers = inject(CustomersService);
  const router = inject(Router);
  return (await customers.checkOwner()) ? true : router.parseUrl('/tabs/home');
};

/** The tenant / borrower screens, for signed-in customers. */
export const customerGuard: CanActivateFn = async () => {
  const portal = inject(PortalService);
  const router = inject(Router);
  await portal.ensure();
  return portal.isCustomer() || portal.error() ? true : router.parseUrl('/tabs/home');
};
