import { Routes } from '@angular/router';

const form = () => import('./group-form.page').then((m) => m.ChitGroupFormPage);
const member = () => import('./member-form.page').then((m) => m.ChitMemberFormPage);

/** Chits the owner runs with members. Every call is checked again by the server. */
export const CHIT_GROUPS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./chit-groups.page').then((m) => m.ChitGroupsPage) },
  { path: 'new', loadComponent: form },
  { path: 'requests', loadComponent: () => import('./requests.page').then((m) => m.ChitRequestsPage) },
  { path: 'reports', loadComponent: () => import('./reports.page').then((m) => m.ChitReportsPage) },
  { path: ':id/edit', loadComponent: form },
  { path: ':id/members/new', loadComponent: member },
  { path: ':id/members/import', loadComponent: () => import('./import.page').then((m) => m.ChitImportPage) },
  { path: ':id/members/:mid/edit', loadComponent: member },
  { path: ':id/members/:mid', loadComponent: () => import('./member.page').then((m) => m.ChitMemberPage) },
  { path: ':id/result/:cid', loadComponent: () => import('./result.page').then((m) => m.ChitResultPage) },
  { path: ':id', loadComponent: () => import('./group.page').then((m) => m.ChitGroupPage) },
];
