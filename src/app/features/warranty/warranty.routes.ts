import { Routes } from '@angular/router';

export const WARRANTY_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./pages/warranties.page').then((m) => m.WarrantiesPage) },
  { path: 'new', loadComponent: () => import('./pages/warranty-form.page').then((m) => m.WarrantyFormPage) },
  { path: ':id/edit', loadComponent: () => import('./pages/warranty-form.page').then((m) => m.WarrantyFormPage) },
  { path: ':id', loadComponent: () => import('./pages/warranty-detail.page').then((m) => m.WarrantyDetailPage) },
];
