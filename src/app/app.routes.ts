import { Routes } from '@angular/router';
import { authGuard, consentGuard, guestGuard, passwordChangedGuard, permissionsOnboardedGuard, portalOwnerGuard, superAdminGuard, unlockedGuard } from './core/auth/guards';
import { featureGuard } from './core/config/feature.guard';

// featureGuard: screens of features an admin has switched off open an explanation instead (data is kept).
const secure = [authGuard, passwordChangedGuard, consentGuard, unlockedGuard, featureGuard];

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'tabs/home' },

  // Signed-out
  { path: 'welcome', canActivate: [guestGuard], loadComponent: () => import('./features/onboarding/welcome.page').then((m) => m.WelcomePage) },
  { path: 'auth', canActivate: [guestGuard], loadChildren: () => import('./features/auth/auth.routes').then((m) => m.AUTH_ROUTES) },

  // Signed-in, before consent / unlock
  // Change password: forced after the super admin creates or resets the account, and open to everyone from Profile.
  { path: 'account/password', canActivate: [authGuard], loadComponent: () => import('./features/auth/change-password.page').then((m) => m.ChangePasswordPage) },
  { path: 'onboarding/consent', canActivate: [authGuard, passwordChangedGuard], loadComponent: () => import('./features/onboarding/consent.page').then((m) => m.ConsentPage) },
  { path: 'onboarding/permissions', canActivate: [authGuard, consentGuard], loadComponent: () => import('./features/onboarding/permissions.page').then((m) => m.PermissionsPage) },
  { path: 'lock', canActivate: [authGuard], loadComponent: () => import('./features/onboarding/lock.page').then((m) => m.LockPage) },

  // Main app
  { path: 'tabs', canActivate: [...secure, permissionsOnboardedGuard], loadChildren: () => import('./features/tabs/tabs.routes').then((m) => m.TABS_ROUTES) },
  { path: 'messages', canActivate: secure, loadChildren: () => import('./features/messages/messages.routes').then((m) => m.MESSAGES_ROUTES) },
  { path: 'finance', canActivate: secure, canActivateChild: [featureGuard], loadChildren: () => import('./features/finance/finance.routes').then((m) => m.FINANCE_ROUTES) },
  { path: 'bills', canActivate: secure, canActivateChild: [featureGuard], loadChildren: () => import('./features/bills/manager/bills.routes').then((m) => m.BILLS_ROUTES) },
  { path: 'trips', canActivate: secure, loadChildren: () => import('./features/trips/trips.routes').then((m) => m.TRIPS_ROUTES) },
  { path: 'assistant', canActivate: secure, loadComponent: () => import('./features/assistant/assistant.page').then((m) => m.AssistantPage) },
  { path: 'review', canActivate: secure, loadComponent: () => import('./features/review/review.page').then((m) => m.ReviewPage) },
  { path: 'share', canActivate: secure, loadComponent: () => import('./features/finance/share-intake.page').then((m) => m.ShareIntakePage) },
  // Chat with admin (also the link of the admin's reply notifications).
  { path: 'chat', pathMatch: 'full', redirectTo: 'settings/chat' },
  { path: 'notifications/history', canActivate: secure, loadComponent: () => import('./features/home/notification-history.page').then((m) => m.NotificationHistoryPage) },
  { path: 'notifications/:id', canActivate: secure, loadComponent: () => import('./features/home/notification-detail.page').then((m) => m.NotificationDetailPage) },
  { path: 'notifications', canActivate: secure, loadComponent: () => import('./features/home/notifications.page').then((m) => m.NotificationsPage) },
  { path: 'warranties', canActivate: secure, loadChildren: () => import('./features/warranty/warranty.routes').then((m) => m.WARRANTY_ROUTES) },
  { path: 'vault', canActivate: secure, loadChildren: () => import('./features/personal-vault/personal-vault.routes').then((m) => m.VAULT_ROUTES) },
  { path: 'links', canActivate: secure, loadChildren: () => import('./features/smart-links/smart-links.routes').then((m) => m.SMART_LINKS_ROUTES) },
  { path: 'tasks', canActivate: secure, canActivateChild: [featureGuard], loadChildren: () => import('./features/tasks/tasks.routes').then((m) => m.TASKS_ROUTES) },
  { path: 'reports', canActivate: secure, canActivateChild: [featureGuard], loadChildren: () => import('./features/reports/reports.routes').then((m) => m.REPORTS_ROUTES) },
  { path: 'analytics', canActivate: secure, loadComponent: () => import('./features/analytics/analytics.page').then((m) => m.AnalyticsPage) },
  { path: 'rentals', canActivate: secure, canActivateChild: [featureGuard], loadChildren: () => import('./features/rentals/rentals.routes').then((m) => m.RENTALS_ROUTES) },
  { path: 'medicines', canActivate: secure, loadChildren: () => import('./features/medicines/medicines.routes').then((m) => m.MEDICINES_ROUTES) },
  { path: 'calculator', canActivate: secure, loadComponent: () => import('./features/calculator/calculator.page').then((m) => m.CalculatorPage) },
  { path: 'goals', canActivate: secure, loadComponent: () => import('./features/goals/goals.page').then((m) => m.GoalsPage) },
  { path: 'notes', canActivate: secure, loadChildren: () => import('./features/notes/notes.routes').then((m) => m.NOTES_ROUTES) },
  { path: 'money', canActivate: secure, canActivateChild: [featureGuard], loadChildren: () => import('./features/money/money.routes').then((m) => m.MONEY_ROUTES) },
  { path: 'chits', canActivate: secure, loadChildren: () => import('./features/chits/chits.routes').then((m) => m.CHITS_ROUTES) },
  { path: 'lending', canActivate: secure, loadChildren: () => import('./features/lending/lending.routes').then((m) => m.LENDING_ROUTES) },
  { path: 'events', canActivate: secure, loadChildren: () => import('./features/events/events.routes').then((m) => m.EVENTS_ROUTES) },
  { path: 'bank-interest', canActivate: secure, loadChildren: () => import('./features/bank-interest/bank-interest.routes').then((m) => m.BANK_INTEREST_ROUTES) },
  { path: 'documents', canActivate: secure, loadComponent: () => import('./features/documents/documents.page').then((m) => m.DocumentsPage) },
  // Tenants and borrowers: their own rent, loans and receipts. Customers: only for owners. The server checks both again.
  { path: 'portal', canActivate: secure, loadChildren: () => import('./features/portal/portal.routes').then((m) => m.PORTAL_ROUTES) },
  { path: 'chit-groups', canActivate: [...secure, portalOwnerGuard], loadChildren: () => import('./features/chit-groups/chit-groups.routes').then((m) => m.CHIT_GROUPS_ROUTES) },
  { path: 'customers', canActivate: [...secure, portalOwnerGuard], loadChildren: () => import('./features/customers/customers.routes').then((m) => m.CUSTOMERS_ROUTES) },
  { path: 'admin', canActivate: [...secure, superAdminGuard], loadComponent: () => import('./features/admin/user-admin.page').then((m) => m.UserAdminPage) },
  { path: 'admin/support/:id', canActivate: [...secure, superAdminGuard], loadComponent: () => import('./features/admin/admin-ticket.page').then((m) => m.AdminTicketPage) },
  { path: 'admin/password-request/:id', canActivate: [...secure, superAdminGuard], loadComponent: () => import('./features/admin/password-request.page').then((m) => m.PasswordRequestPage) },
  { path: 'settings', canActivate: secure, canActivateChild: [featureGuard], loadChildren: () => import('./features/settings/settings.routes').then((m) => m.SETTINGS_ROUTES) },

  // What's new + download of a newer APK. No guards: also reachable from the "update required" screen.
  { path: 'update', loadComponent: () => import('./features/update/update.page').then((m) => m.UpdatePage) },

  // A feature an admin has switched off, paused or limited (see AppConfigService).
  { path: 'unavailable', canActivate: [authGuard], loadComponent: () => import('./features/unavailable/feature-unavailable.page').then((m) => m.FeatureUnavailablePage) },

  { path: '**', redirectTo: 'tabs/home' },
];
