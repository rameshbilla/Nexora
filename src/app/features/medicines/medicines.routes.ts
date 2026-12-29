import { Routes } from '@angular/router';

export const MEDICINES_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./medicines.page').then((m) => m.MedicinesPage) },
  { path: 'new', loadComponent: () => import('./medicine-form.page').then((m) => m.MedicineFormPage) },
  { path: 'search', loadComponent: () => import('./medicine-search.page').then((m) => m.MedicineSearchPage) },
  { path: 'categories', loadComponent: () => import('./medicine-categories.page').then((m) => m.MedicineCategoriesPage) },
  { path: 'cabinet', loadComponent: () => import('./cabinet.page').then((m) => m.CabinetPage) },
  { path: 'cabinet/new', loadComponent: () => import('./stock-form.page').then((m) => m.StockFormPage) },
  { path: 'cabinet/:stockId', loadComponent: () => import('./stock-form.page').then((m) => m.StockFormPage) },
  { path: 'alerts', loadComponent: () => import('./expiry-alerts.page').then((m) => m.ExpiryAlertsPage) },
  { path: 'family', loadComponent: () => import('./family-medicines.page').then((m) => m.FamilyMedicinesPage) },
  { path: 'sources', loadComponent: () => import('./verification.page').then((m) => m.VerificationPage) },
  { path: 'data', loadComponent: () => import('./medicine-data.page').then((m) => m.MedicineDataPage) },
  // The app's AI chat, limited to saved medicines and answered on the phone.
  { path: 'assistant', data: { topic: 'medicine' }, loadComponent: () => import('../assistant/assistant.page').then((m) => m.AssistantPage) },
  { path: ':id/edit', loadComponent: () => import('./medicine-form.page').then((m) => m.MedicineFormPage) },
  { path: ':id/sources', loadComponent: () => import('./medicine-sources.page').then((m) => m.MedicineSourcesPage) },
  { path: ':id', loadComponent: () => import('./medicine-detail.page').then((m) => m.MedicineDetailPage) },
];
