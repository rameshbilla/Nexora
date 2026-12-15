import { Routes } from '@angular/router';

const form = () => import('./chit-form.page').then((m) => m.ChitFormPage);

export const CHITS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./chits.page').then((m) => m.ChitsPage) },
  { path: 'new', loadComponent: form },
  { path: ':id/edit', loadComponent: form },
  { path: ':id', loadComponent: () => import('./chit-detail.page').then((m) => m.ChitDetailPage) },
];
