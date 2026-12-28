import { Routes } from '@angular/router';

const form = () => import('./event-form.page').then((m) => m.EventFormPage);

export const EVENTS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./events.page').then((m) => m.EventsPage) },
  { path: 'new', loadComponent: form },
  { path: 'holidays', loadComponent: () => import('./holidays.page').then((m) => m.HolidaysPage) },
  { path: ':id/edit', loadComponent: form },
  { path: ':id', loadComponent: () => import('./event-detail.page').then((m) => m.EventDetailPage) },
];
