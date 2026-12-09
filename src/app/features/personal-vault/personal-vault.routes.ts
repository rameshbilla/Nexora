import { Routes } from '@angular/router';

export const VAULT_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./pages/vault-home.page').then((m) => m.VaultHomePage) },
  { path: 'browse', loadComponent: () => import('./pages/vault-browse.page').then((m) => m.VaultBrowsePage) },
  { path: 'doc/new', loadComponent: () => import('./pages/vault-doc-form.page').then((m) => m.VaultDocFormPage) },
  { path: 'doc/:id/edit', loadComponent: () => import('./pages/vault-doc-form.page').then((m) => m.VaultDocFormPage) },
  { path: 'doc/:id', loadComponent: () => import('./pages/vault-doc.page').then((m) => m.VaultDocPage) },
  { path: 'group/new', loadComponent: () => import('./pages/vault-group-form.page').then((m) => m.VaultGroupFormPage) },
  { path: 'group/:id/edit', loadComponent: () => import('./pages/vault-group-form.page').then((m) => m.VaultGroupFormPage) },
  { path: 'group/:id', loadComponent: () => import('./pages/vault-group.page').then((m) => m.VaultGroupPage) },
  { path: 'people', loadComponent: () => import('./pages/vault-people.page').then((m) => m.VaultPeoplePage) },
  { path: 'people/new', loadComponent: () => import('./pages/vault-person-form.page').then((m) => m.VaultPersonFormPage) },
  { path: 'people/:id', loadComponent: () => import('./pages/vault-person-form.page').then((m) => m.VaultPersonFormPage) },
  { path: 'settings', loadComponent: () => import('./pages/vault-settings.page').then((m) => m.VaultSettingsPage) },
];
