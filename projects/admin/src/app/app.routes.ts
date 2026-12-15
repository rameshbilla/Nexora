import { Routes } from '@angular/router';
import { needs, signedIn, signedOut } from './core/guards';

const page = (title: string) => `${title} · Nexora Admin`;

export const routes: Routes = [
  { path: 'login', title: page('Sign in'), canActivate: [signedOut], loadComponent: () => import('./pages/login.page').then((m) => m.LoginPage) },
  // Invite and reset links: /setup#<token> (the token stays out of server logs and referrers).
  { path: 'setup', title: page('Set up access'), loadComponent: () => import('./pages/setup.page').then((m) => m.SetupPage) },
  {
    path: '',
    canActivate: [signedIn],
    loadComponent: () => import('./layout/shell').then((m) => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', title: page('Dashboard'), canActivate: [needs('dashboard.view')], loadComponent: () => import('./pages/dashboard.page').then((m) => m.DashboardPage) },
      { path: 'users', title: page('Users'), canActivate: [needs('users.view')], loadComponent: () => import('./pages/users.page').then((m) => m.UsersPage) },
      { path: 'users/:id', title: page('User'), canActivate: [needs('users.view')], loadComponent: () => import('./pages/user-detail.page').then((m) => m.UserDetailPage) },
      { path: 'deletion-requests', title: page('Deletion requests'), canActivate: [needs('deletion.view')], loadComponent: () => import('./pages/deletions.page').then((m) => m.DeletionsPage) },
      { path: 'support', title: page('Support'), canActivate: [needs('support.view')], loadComponent: () => import('./pages/support.page').then((m) => m.SupportPage) },
      { path: 'support/:id', title: page('Ticket'), canActivate: [needs('support.view')], loadComponent: () => import('./pages/ticket.page').then((m) => m.TicketPage) },
      { path: 'features', title: page('Features'), canActivate: [needs('features.view')], loadComponent: () => import('./pages/features.page').then((m) => m.FeaturesPage) },
      { path: 'categories', title: page('Categories'), canActivate: [needs('categories.manage')], loadComponent: () => import('./pages/categories.page').then((m) => m.CategoriesPage) },
      { path: 'notifications', title: page('Notifications'), canActivate: [needs('notifications.view')], loadComponent: () => import('./pages/notifications.page').then((m) => m.NotificationsPage) },
      { path: 'content', title: page('Content'), canActivate: [needs('content.manage')], loadComponent: () => import('./pages/content.page').then((m) => m.ContentPage) },
      { path: 'analytics', title: page('Analytics'), canActivate: [needs('analytics.view')], loadComponent: () => import('./pages/analytics.page').then((m) => m.AnalyticsPage) },
      { path: 'admins', title: page('Administrators'), canActivate: [needs('admins.manage')], loadComponent: () => import('./pages/admins.page').then((m) => m.AdminsPage) },
      { path: 'roles', title: page('Roles'), canActivate: [needs('roles.view')], loadComponent: () => import('./pages/roles.page').then((m) => m.RolesPage) },
      { path: 'audit', title: page('Audit log'), canActivate: [needs('audit.view')], loadComponent: () => import('./pages/audit.page').then((m) => m.AuditPage) },
      { path: 'settings', title: page('Settings'), loadComponent: () => import('./pages/settings.page').then((m) => m.SettingsPage) },
    ],
  },
  { path: '**', redirectTo: '' },
];
