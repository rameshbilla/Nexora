import { Routes } from '@angular/router';

export const AUTH_ROUTES: Routes = [
  { path: 'sign-in', loadComponent: () => import('./sign-in.page').then((m) => m.SignInPage) },
  { path: 'sign-up', loadComponent: () => import('./sign-up.page').then((m) => m.SignUpPage) },
  { path: 'verify', loadComponent: () => import('./verify-otp.page').then((m) => m.VerifyOtpPage) },
  { path: 'forgot', loadComponent: () => import('./forgot-password.page').then((m) => m.ForgotPasswordPage) },
  { path: '', pathMatch: 'full', redirectTo: 'sign-in' },
];
