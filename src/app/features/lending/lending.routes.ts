import { Routes } from '@angular/router';

const form = () => import('./lending-form.page').then((m) => m.LendingFormPage);

export const LENDING_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./lending.page').then((m) => m.LendingPage) },
  { path: 'new', loadComponent: form },
  { path: 'person/:key', loadComponent: () => import('./lending-person.page').then((m) => m.LendingPersonPage) },
  { path: ':id/edit', loadComponent: form },
  { path: ':id', loadComponent: () => import('./lending-detail.page').then((m) => m.LendingDetailPage) },
];
