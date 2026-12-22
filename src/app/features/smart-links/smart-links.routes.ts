import { Routes } from '@angular/router';

const form = () => import('./pages/link-form.page').then((m) => m.LinkFormPage);

export const SMART_LINKS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./pages/links.page').then((m) => m.LinksPage) },
  { path: 'new', loadComponent: form },
  { path: 'categories', loadComponent: () => import('./pages/link-categories.page').then((m) => m.LinkCategoriesPage) },
  { path: 'quick-access', loadComponent: () => import('./pages/quick-access.page').then((m) => m.QuickAccessPage) },
  { path: ':id/edit', loadComponent: form },
  { path: ':id', loadComponent: () => import('./pages/link-detail.page').then((m) => m.LinkDetailPage) },
];
