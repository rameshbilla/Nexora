import { Routes } from '@angular/router';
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
  { path: 'assistant', canActivate: secure, loadComponent: () => import('./features/assistant/assistant.page').then((m) => m.AssistantPage) },
  { path: 'review', canActivate: secure, loadComponent: () => import('./features/review/review.page').then((m) => m.ReviewPage) },
  { path: 'share', canActivate: secure, loadComponent: () => import('./features/finance/share-intake.page').then((m) => m.ShareIntakePage) },
  { path: 'notifications', canActivate: secure, loadComponent: () => import('./features/home/notifications.page').then((m) => m.NotificationsPage) },
  { path: 'documents', canActivate: secure, loadComponent: () => import('./features/documents/documents.page').then((m) => m.DocumentsPage) },
  { path: 'settings', canActivate: secure, loadChildren: () => import('./features/settings/settings.routes').then((m) => m.SETTINGS_ROUTES) },

  { path: '**', redirectTo: 'tabs/home' },
];
