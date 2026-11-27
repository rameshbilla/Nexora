import { Routes } from '@angular/router';

export const SETTINGS_ROUTES: Routes = [
  { path: 'accounts', loadComponent: () => import('./connected-accounts.page').then((m) => m.ConnectedAccountsPage) },
  { path: 'notifications', loadComponent: () => import('./notification-settings.page').then((m) => m.NotificationSettingsPage) },
  { path: 'privacy', loadComponent: () => import('./privacy.page').then((m) => m.PrivacyPage) },
  { path: 'data', loadComponent: () => import('./data-export.page').then((m) => m.DataExportPage) },
  { path: 'delete', loadComponent: () => import('./delete-account.page').then((m) => m.DeleteAccountPage) },
  { path: 'app', loadComponent: () => import('./app-settings.page').then((m) => m.AppSettingsPage) },
  { path: 'help', loadComponent: () => import('./help.page').then((m) => m.HelpPage) },
  { path: 'about', loadComponent: () => import('./about.page').then((m) => m.AboutPage) },
];
