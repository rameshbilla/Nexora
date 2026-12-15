import { Routes } from '@angular/router';

const list = () => import('./pages/notes.page').then((m) => m.NotesPage);

export const NOTES_ROUTES: Routes = [
  { path: '', loadComponent: list, data: { view: 'all' } },
  { path: 'pinned', loadComponent: list, data: { view: 'pinned' } },
  { path: 'favorites', loadComponent: list, data: { view: 'favorites' } },
  { path: 'archived', loadComponent: list, data: { view: 'archived' } },
  { path: 'trash', loadComponent: list, data: { view: 'trash' } },
  { path: 'organize', loadComponent: () => import('./pages/notes-organize.page').then((m) => m.NotesOrganizePage) },
  { path: 'reminders', loadComponent: () => import('./pages/notes-reminders.page').then((m) => m.NotesRemindersPage) },
  { path: 'new', loadComponent: () => import('./pages/note-editor.page').then((m) => m.NoteEditorPage) },
  { path: ':id/edit', loadComponent: () => import('./pages/note-editor.page').then((m) => m.NoteEditorPage) },
  { path: ':id', loadComponent: () => import('./pages/note-detail.page').then((m) => m.NoteDetailPage) },
];
