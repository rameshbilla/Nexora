import { Routes } from '@angular/router';

const form = () => import('./customer-form.page').then((m) => m.CustomerFormPage);

export const CUSTOMERS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./customers.page').then((m) => m.CustomersPage) },
  { path: 'new', loadComponent: form },
  { path: 'settings', loadComponent: () => import('./customer-settings.page').then((m) => m.CustomerSettingsPage) },
  { path: ':id/edit', loadComponent: form },
  { path: ':id', loadComponent: () => import('./customer-detail.page').then((m) => m.CustomerDetailPage) },
];
