import { Routes } from '@angular/router';

export const AUTH_ROUTES: Routes = [
  { path: 'sign-in', loadComponent: () => import('./sign-in.page').then((m) => m.SignInPage) },
  // Public sign-up is off: the super admin creates accounts (Profile → User management).
  // The page is kept for when sign-up with email verification is switched on again.
  { path: 'sign-up', redirectTo: 'sign-in' },
  { path: 'verify', loadComponent: () => import('./verify-otp.page').then((m) => m.VerifyOtpPage) },
  { path: 'forgot-username', loadComponent: () => import('./forgot-username.page').then((m) => m.ForgotUsernamePage) },
  { path: 'activate', loadComponent: () => import('./activate.page').then((m) => m.ActivatePage) },
  { path: 'suspended', loadComponent: () => import('./suspended.page').then((m) => m.SuspendedPage) },
  { path: 'forgot', loadComponent: () => import('./forgot-password.page').then((m) => m.ForgotPasswordPage) },
  { path: '', pathMatch: 'full', redirectTo: 'sign-in' },
];
