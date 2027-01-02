import { Routes } from '@angular/router';

/** Bills Manager. Fixed paths come before `:id`. */
export const BILLS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./bills-dashboard.page').then((m) => m.BillsDashboardPage) },
  { path: 'all', loadComponent: () => import('./bills-all.page').then((m) => m.BillsAllPage) },
  { path: 'new', data: { mode: 'new' }, loadComponent: () => import('./bill-edit.page').then((m) => m.BillEditPage) },
  { path: 'payments', loadComponent: () => import('./bill-payments.page').then((m) => m.BillPaymentsPage) },
  { path: 'recurring', loadComponent: () => import('./recurring.page').then((m) => m.RecurringBillsPage) },
  { path: 'recurring/:id/edit', data: { mode: 'template' }, loadComponent: () => import('./bill-edit.page').then((m) => m.BillEditPage) },
  { path: 'daily/:id', loadComponent: () => import('./daily-item.page').then((m) => m.DailyItemPage) },
  { path: 'calendar', loadComponent: () => import('./bills-calendar.page').then((m) => m.BillsCalendarPage) },
  { path: 'analytics', loadComponent: () => import('./bills-analytics.page').then((m) => m.BillsAnalyticsPage) },
  { path: 'categories', loadComponent: () => import('./bill-categories.page').then((m) => m.BillCategoriesPage) },
  { path: 'attachments', loadComponent: () => import('./bill-attachments.page').then((m) => m.BillAttachmentsPage) },
  { path: ':id/edit', data: { mode: 'bill' }, loadComponent: () => import('./bill-edit.page').then((m) => m.BillEditPage) },
  { path: ':id/pay', loadComponent: () => import('./bill-pay.page').then((m) => m.BillPayPage) },
  { path: ':id', loadComponent: () => import('./bill-view.page').then((m) => m.BillViewPage) },
];
