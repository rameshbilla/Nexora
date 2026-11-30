import { Routes } from '@angular/router';

const trip = () => import('./pages/trip.page').then((m) => m.TripPage);

export const TRIPS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./pages/trips.page').then((m) => m.TripsPage) },
  { path: 'new', loadComponent: () => import('./pages/trip-form.page').then((m) => m.TripFormPage) },
  { path: ':id', loadComponent: trip, data: { initialTab: 'overview' } },
  { path: ':id/expenses', loadComponent: trip, data: { initialTab: 'expenses' } },
  { path: ':id/members', loadComponent: trip, data: { initialTab: 'members' } },
  { path: ':id/settle', loadComponent: trip, data: { initialTab: 'settle' } },
  { path: ':id/edit', loadComponent: () => import('./pages/trip-form.page').then((m) => m.TripFormPage) },
  { path: ':id/settings', loadComponent: () => import('./pages/trip-settings.page').then((m) => m.TripSettingsPage) },
  { path: ':id/reports', loadComponent: () => import('./pages/trip-reports.page').then((m) => m.TripReportsPage) },
  { path: ':id/expenses/new', loadComponent: () => import('./pages/expense-form.page').then((m) => m.ExpenseFormPage) },
  { path: ':id/expenses/:eid', loadComponent: () => import('./pages/expense-detail.page').then((m) => m.ExpenseDetailPage) },
  { path: ':id/expenses/:eid/edit', loadComponent: () => import('./pages/expense-form.page').then((m) => m.ExpenseFormPage) },
  { path: ':id/members/add', loadComponent: () => import('./pages/member-form.page').then((m) => m.MemberFormPage) },
  { path: ':id/members/:mid', loadComponent: () => import('./pages/member-detail.page').then((m) => m.MemberDetailPage) },
  { path: ':id/members/:mid/edit', loadComponent: () => import('./pages/member-form.page').then((m) => m.MemberFormPage) },
  { path: ':id/settle/new', loadComponent: () => import('./pages/settlement-form.page').then((m) => m.SettlementFormPage) },
  { path: ':id/settle/history', loadComponent: () => import('./pages/settlement-history.page').then((m) => m.SettlementHistoryPage) },
];
