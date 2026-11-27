import { Routes } from '@angular/router';
import { TabsPage } from './tabs.page';

export const TABS_ROUTES: Routes = [
  {
    path: '',
    component: TabsPage,
    children: [
      { path: 'home', loadComponent: () => import('../home/home.page').then((m) => m.HomePage) },
      { path: 'messages', loadComponent: () => import('../messages/messages.page').then((m) => m.MessagesPage) },
      { path: 'finance', loadComponent: () => import('../finance/transactions.page').then((m) => m.TransactionsPage) },
      { path: 'calendar', loadComponent: () => import('../calendar/calendar.page').then((m) => m.CalendarPage) },
      { path: 'profile', loadComponent: () => import('../profile/profile.page').then((m) => m.ProfilePage) },
      { path: '', pathMatch: 'full', redirectTo: 'home' },
    ],
  },
];
