import { Routes } from '@angular/router';

export const REPORTS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./reports.page').then((m) => m.ReportsPage) },
  { path: 'upcoming', loadComponent: () => import('./upcoming-report.page').then((m) => m.UpcomingReportPage) },
  { path: 'tasks', loadComponent: () => import('./task-report.page').then((m) => m.TaskReportPage) },
  { path: 'budgets', loadComponent: () => import('./budget-report.page').then((m) => m.BudgetReportPage) },
];
