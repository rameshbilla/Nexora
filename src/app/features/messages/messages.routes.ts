import { Routes } from '@angular/router';

export const MESSAGES_ROUTES: Routes = [
  { path: 'bin', loadComponent: () => import('./bin.page').then((m) => m.BinPage) },
  { path: 'otp', loadComponent: () => import('./otp.page').then((m) => m.OtpPage) },
  { path: 'category/:slug', loadComponent: () => import('./category.page').then((m) => m.CategoryPage) },
  { path: ':id', loadComponent: () => import('./message-detail.page').then((m) => m.MessageDetailPage) },
];
