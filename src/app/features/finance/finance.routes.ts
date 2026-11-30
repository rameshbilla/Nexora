import { Routes } from '@angular/router';

export const FINANCE_ROUTES: Routes = [
  { path: 'transactions/new', loadComponent: () => import('./transaction-form.page').then((m) => m.TransactionFormPage) },
  { path: 'transactions/:id', loadComponent: () => import('./transaction-detail.page').then((m) => m.TransactionDetailPage) },
  { path: 'cards', loadComponent: () => import('./cards.page').then((m) => m.CardsPage) },
  { path: 'cards/new', loadComponent: () => import('./card-form.page').then((m) => m.CardFormPage) },
  { path: 'cards/:id', loadComponent: () => import('./card-detail.page').then((m) => m.CardDetailPage) },
  { path: 'cards/:id/edit', loadComponent: () => import('./card-form.page').then((m) => m.CardFormPage) },
  { path: 'accounts', loadComponent: () => import('./bank-accounts.page').then((m) => m.BankAccountsPage) },
  { path: 'budgets', loadComponent: () => import('./budgets.page').then((m) => m.BudgetsPage) },
  { path: 'bills', loadComponent: () => import('../bills/bills.page').then((m) => m.BillsPage) },
  { path: 'bills/new', loadComponent: () => import('../bills/bill-form.page').then((m) => m.BillFormPage) },
  { path: 'bills/:id', loadComponent: () => import('../bills/bill-detail.page').then((m) => m.BillDetailPage) },
  { path: 'policies', loadComponent: () => import('../policies/policies.page').then((m) => m.PoliciesPage) },
  { path: 'policies/new', loadComponent: () => import('../policies/policy-form.page').then((m) => m.PolicyFormPage) },
  { path: 'policies/:id', loadComponent: () => import('../policies/policy-detail.page').then((m) => m.PolicyDetailPage) },
  { path: 'policies/:id/edit', loadComponent: () => import('../policies/policy-form.page').then((m) => m.PolicyFormPage) },
  { path: 'loans/new', loadComponent: () => import('../policies/loan-form.page').then((m) => m.LoanFormPage) },
  { path: 'loans/:id', loadComponent: () => import('../policies/loan-detail.page').then((m) => m.LoanDetailPage) },
  { path: 'loans/:id/edit', loadComponent: () => import('../policies/loan-form.page').then((m) => m.LoanFormPage) },
  { path: 'subscriptions/new', loadComponent: () => import('../policies/subscription-form.page').then((m) => m.SubscriptionFormPage) },
];
