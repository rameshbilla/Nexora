import { Routes } from '@angular/router';

export const SETTINGS_ROUTES: Routes = [
  { path: 'accounts', loadComponent: () => import('./connected-accounts.page').then((m) => m.ConnectedAccountsPage) },
  { path: 'notifications', loadComponent: () => import('./notification-settings.page').then((m) => m.NotificationSettingsPage) },
  { path: 'privacy', loadComponent: () => import('./privacy.page').then((m) => m.PrivacyPage) },
  { path: 'data', loadComponent: () => import('./data-export.page').then((m) => m.DataExportPage) },
  { path: 'delete', loadComponent: () => import('./delete-account.page').then((m) => m.DeleteAccountPage) },
  { path: 'app', loadComponent: () => import('./app-settings.page').then((m) => m.AppSettingsPage) },
  { path: 'passwords', loadComponent: () => import('./passwords.page').then((m) => m.PasswordsPage) },
  { path: 'passwords/new', loadComponent: () => import('./password-form.page').then((m) => m.PasswordFormPage) },
  { path: 'passwords/backup', loadComponent: () => import('./password-backup.page').then((m) => m.PasswordBackupPage) },
  { path: 'passwords/import', loadComponent: () => import('./password-import.page').then((m) => m.PasswordImportPage) },
  { path: 'passwords/:id/edit', loadComponent: () => import('./password-form.page').then((m) => m.PasswordFormPage) },
  { path: 'chat', loadComponent: () => import('./chat.page').then((m) => m.ChatPage) },
  { path: 'support', loadComponent: () => import('./support.page').then((m) => m.SupportPage) },
  { path: 'support/:id', loadComponent: () => import('./support-ticket.page').then((m) => m.SupportTicketPage) },
  { path: 'dashboard', loadComponent: () => import('./dashboard-prefs.page').then((m) => m.DashboardPrefsPage) },
  { path: 'help', loadComponent: () => import('./help.page').then((m) => m.HelpPage) },
  { path: 'about', loadComponent: () => import('./about.page').then((m) => m.AboutPage) },
  { path: 'share-app', loadComponent: () => import('./share-app.page').then((m) => m.ShareAppPage) },
];
