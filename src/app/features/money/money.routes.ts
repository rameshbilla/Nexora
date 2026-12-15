import { Routes } from '@angular/router';

const form = () => import('./money-form.page').then((m) => m.MoneyFormPage);

export const MONEY_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./money.page').then((m) => m.MoneyPage) },
  { path: 'overview', loadComponent: () => import('./overview.page').then((m) => m.FinanceOverviewPage) },
  { path: 'new', loadComponent: form },
  { path: ':id', loadComponent: form },
];
