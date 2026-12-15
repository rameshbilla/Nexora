import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { AdminService } from './features/admin/admin.service';
import { authGuard, consentGuard, guestGuard, permissionsOnboardedGuard, unlockedGuard } from './core/auth/guards';

const secure = [authGuard, consentGuard, unlockedGuard];

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'tabs/home' },

  // Signed-out
  { path: 'welcome', canActivate: [guestGuard], loadComponent: () => import('./features/onboarding/welcome.page').then((m) => m.WelcomePage) },
  { path: 'auth', canActivate: [guestGuard], loadChildren: () => import('./features/auth/auth.routes').then((m) => m.AUTH_ROUTES) },

  // Signed-in, before consent / unlock
  { path: 'onboarding/consent', canActivate: [authGuard], loadComponent: () => import('./features/onboarding/consent.page').then((m) => m.ConsentPage) },
  { path: 'onboarding/permissions', canActivate: [authGuard, consentGuard], loadComponent: () => import('./features/onboarding/permissions.page').then((m) => m.PermissionsPage) },
  { path: 'lock', canActivate: [authGuard], loadComponent: () => import('./features/onboarding/lock.page').then((m) => m.LockPage) },

  // Main app
  { path: 'tabs', canActivate: [...secure, permissionsOnboardedGuard], loadChildren: () => import('./features/tabs/tabs.routes').then((m) => m.TABS_ROUTES) },
  { path: 'messages', canActivate: secure, loadChildren: () => import('./features/messages/messages.routes').then((m) => m.MESSAGES_ROUTES) },
  { path: 'finance', canActivate: secure, loadChildren: () => import('./features/finance/finance.routes').then((m) => m.FINANCE_ROUTES) },
  { path: 'trips', canActivate: secure, loadChildren: () => import('./features/trips/trips.routes').then((m) => m.TRIPS_ROUTES) },
  { path: 'assistant', canActivate: secure, loadComponent: () => import('./features/assistant/assistant.page').then((m) => m.AssistantPage) },
  { path: 'review', canActivate: secure, loadComponent: () => import('./features/review/review.page').then((m) => m.ReviewPage) },
  { path: 'share', canActivate: secure, loadComponent: () => import('./features/finance/share-intake.page').then((m) => m.ShareIntakePage) },
  { path: 'notifications', canActivate: secure, loadComponent: () => import('./features/home/notifications.page').then((m) => m.NotificationsPage) },
  { path: 'warranties', canActivate: secure, loadChildren: () => import('./features/warranty/warranty.routes').then((m) => m.WARRANTY_ROUTES) },
  { path: 'vault', canActivate: secure, loadChildren: () => import('./features/personal-vault/personal-vault.routes').then((m) => m.VAULT_ROUTES) },
  { path: 'notes', canActivate: secure, loadChildren: () => import('./features/notes/notes.routes').then((m) => m.NOTES_ROUTES) },
  { path: 'money', canActivate: secure, loadChildren: () => import('./features/money/money.routes').then((m) => m.MONEY_ROUTES) },
  { path: 'chits', canActivate: secure, loadChildren: () => import('./features/chits/chits.routes').then((m) => m.CHITS_ROUTES) },
  { path: 'lending', canActivate: secure, loadChildren: () => import('./features/lending/lending.routes').then((m) => m.LENDING_ROUTES) },
  { path: 'events', canActivate: secure, loadChildren: () => import('./features/events/events.routes').then((m) => m.EVENTS_ROUTES) },
  { path: 'bank-interest', canActivate: secure, loadChildren: () => import('./features/bank-interest/bank-interest.routes').then((m) => m.BANK_INTEREST_ROUTES) },
  { path: 'documents', canActivate: secure, loadComponent: () => import('./features/documents/documents.page').then((m) => m.DocumentsPage) },
  { path: 'settings', canActivate: secure, loadChildren: () => import('./features/settings/settings.routes').then((m) => m.SETTINGS_ROUTES) },

  // Admin console: its own login (checked by the `admin` Edge Function), independent of user accounts.
  { path: 'admin/login', loadComponent: () => import('./features/admin/admin-login.page').then((m) => m.AdminLoginPage) },
  {
    path: 'admin',
    canActivate: [() => inject(AdminService).signedIn() || inject(Router).parseUrl('/admin/login')],
    loadComponent: () => import('./features/admin/admin.page').then((m) => m.AdminPage),
  },

  { path: '**', redirectTo: 'tabs/home' },
];
