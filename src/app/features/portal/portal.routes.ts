import { Routes } from '@angular/router';
import { customerGuard } from '../../core/auth/guards';

const rent = () => import('./portal-rent.page').then((m) => m.PortalRentPage);
const loan = () => import('./portal-loan.page').then((m) => m.PortalLoanPage);

export const PORTAL_ROUTES: Routes = [
  { path: 'join', loadComponent: () => import('./portal-join.page').then((m) => m.PortalJoinPage) },
  {
    path: '',
    canActivate: [customerGuard],
    children: [
      { path: '', pathMatch: 'full', loadComponent: () => import('./portal.page').then((m) => m.PortalPage) },
      { path: 'rent', loadComponent: rent },
      { path: 'rent/:id', loadComponent: rent },
      { path: 'loans', loadComponent: loan },
      { path: 'loans/:id', loadComponent: loan },
      { path: 'chits', loadComponent: () => import('./portal-chits.page').then((m) => m.PortalChitsPage) },
      { path: 'chits/:id', loadComponent: () => import('./portal-chit.page').then((m) => m.PortalChitPage) },
      { path: 'chits/:id/request', loadComponent: () => import('./portal-chit-request.page').then((m) => m.PortalChitRequestPage) },
      { path: 'chit-requests', loadComponent: () => import('./portal-chit-requests.page').then((m) => m.PortalChitRequestsPage) },
      { path: 'receipts', loadComponent: () => import('./portal-receipts.page').then((m) => m.PortalReceiptsPage) },
      { path: 'statements', loadComponent: () => import('./portal-statements.page').then((m) => m.PortalStatementsPage) },
      { path: 'settings', loadComponent: () => import('./portal-settings.page').then((m) => m.PortalSettingsPage) },
    ],
  },
];
