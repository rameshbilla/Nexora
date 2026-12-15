import { Routes } from '@angular/router';

const form = () => import('./interest-account-form.page').then((m) => m.InterestAccountFormPage);

export const BANK_INTEREST_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./bank-interest.page').then((m) => m.BankInterestPage) },
  { path: 'new', loadComponent: form },
  { path: ':id/edit', loadComponent: form },
  { path: ':id', loadComponent: () => import('./interest-account.page').then((m) => m.InterestAccountPage) },
];
