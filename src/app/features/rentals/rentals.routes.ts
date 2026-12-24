import { Routes } from '@angular/router';

const propertyForm = () => import('./property-form.page').then((m) => m.PropertyFormPage);
const unitForm = () => import('./unit-form.page').then((m) => m.UnitFormPage);
const agreementForm = () => import('./agreement-form.page').then((m) => m.AgreementFormPage);
const tenantForm = () => import('./tenant-form.page').then((m) => m.RentalTenantFormPage);

export const RENTALS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./rentals.page').then((m) => m.RentalsPage) },
  { path: 'verify', loadComponent: () => import('./verify.page').then((m) => m.RentVerifyPage) },
  { path: 'property/new', loadComponent: propertyForm },
  { path: 'property/:id/edit', loadComponent: propertyForm },
  { path: 'property/:id', loadComponent: () => import('./property-detail.page').then((m) => m.PropertyDetailPage) },
  { path: 'unit/new', loadComponent: unitForm },
  { path: 'unit/:id/edit', loadComponent: unitForm },
  { path: 'unit/:id', loadComponent: () => import('./unit-detail.page').then((m) => m.UnitDetailPage) },
  { path: 'agreement/new', loadComponent: agreementForm },
  { path: 'agreement/:id/edit', loadComponent: agreementForm },
  { path: 'agreement/:id', loadComponent: () => import('./agreement-detail.page').then((m) => m.AgreementDetailPage) },
  { path: 'payment/new', loadComponent: () => import('./payment-form.page').then((m) => m.RentPaymentFormPage) },
  { path: 'tenants', loadComponent: () => import('./tenants.page').then((m) => m.RentalTenantsPage) },
  { path: 'tenant/new', loadComponent: tenantForm },
  { path: 'tenant/:id/edit', loadComponent: tenantForm },
  { path: 'tenant/:id', loadComponent: () => import('./tenant-detail.page').then((m) => m.RentalTenantDetailPage) },
];
