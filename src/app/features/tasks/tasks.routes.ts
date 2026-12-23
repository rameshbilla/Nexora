import { Routes } from '@angular/router';

const form = () => import('./task-form.page').then((m) => m.TaskFormPage);

export const TASKS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./tasks.page').then((m) => m.TasksPage) },
  { path: 'new', loadComponent: form },
  { path: ':id', loadComponent: form },
];
