import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Session } from '../core/session';
import { Permission, ROLE_LABELS } from '../core/permissions';

interface NavItem {
  path: string;
  label: string;
  perm: Permission | null;
  exact?: boolean;
}

const NAV: { group: string; items: NavItem[] }[] = [
  { group: 'Overview', items: [
    { path: '/', label: 'Dashboard', perm: 'dashboard.view', exact: true },
    { path: '/analytics', label: 'Analytics', perm: 'analytics.view' },
  ] },
  { group: 'People', items: [
    { path: '/users', label: 'Users', perm: 'users.view' },
    { path: '/deletion-requests', label: 'Deletion requests', perm: 'deletion.view' },
    { path: '/support', label: 'Support', perm: 'support.view' },
  ] },
  { group: 'App', items: [
    { path: '/features', label: 'Features', perm: 'features.view' },
    { path: '/categories', label: 'Categories', perm: 'categories.manage' },
    { path: '/notifications', label: 'Notifications', perm: 'notifications.view' },
    { path: '/content', label: 'Content', perm: 'content.manage' },
  ] },
  { group: 'Administration', items: [
    { path: '/admins', label: 'Administrators', perm: 'admins.manage' },
    { path: '/roles', label: 'Roles & permissions', perm: 'roles.view' },
    { path: '/audit', label: 'Audit log', perm: 'audit.view' },
    { path: '/settings', label: 'Settings', perm: null },
  ] },
];

@Component({
  selector: 'ax-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip" href="#main">Skip to content</a>
    <aside class="side" [class.open]="menu()">
      <div class="brand"><img src="brand/nexora-mark.png" alt="" width="32" height="32" /><span>Nexora <small>Admin</small></span></div>
      <nav aria-label="Admin sections">
        @for (g of nav(); track g.group) {
          <p class="grp">{{ g.group }}</p>
          @for (i of g.items; track i.path) {
            <a [routerLink]="i.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!i.exact }" (click)="menu.set(false)">{{ i.label }}</a>
          }
        }
      </nav>
    </aside>
    @if (menu()) { <div class="scrim" (click)="menu.set(false)"></div> }
    <div class="main-col">
      <header class="top">
        <button type="button" class="burger" (click)="menu.set(!menu())" [attr.aria-expanded]="menu()" aria-label="Menu">☰</button>
        <span class="spacer"></span>
        @if (session.admin(); as a) {
          <span class="who"><b>{{ a.full_name || a.email }}</b><small>{{ role() }}</small></span>
          <button type="button" class="btn ghost sm" (click)="session.logout()">Sign out</button>
        }
      </header>
      <main id="main" tabindex="-1"><router-outlet /></main>
    </div>
  `,
  styles: `
    :host { display: flex; min-height: 100vh; }
    .skip { position: absolute; left: -999px; } .skip:focus { left: 8px; top: 8px; z-index: 100; background: var(--nx-surface); padding: 8px; }
    .side { width: var(--ax-sidebar); flex: none; background: var(--nx-surface); border-right: 1px solid var(--nx-line); padding: 16px 12px; position: sticky; top: 0; height: 100vh; overflow-y: auto; }
    .brand { display: flex; align-items: center; gap: 10px; font: 700 18px var(--nx-font-display); padding: 4px 8px 12px; }
    .brand small { font: 600 11px var(--nx-font-body); color: var(--nx-primary); background: var(--nx-primary-soft); padding: 2px 6px; border-radius: 6px; margin-left: 4px; vertical-align: middle; }
    .brand img { border-radius: 8px; }
    .grp { margin: 16px 8px 4px; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--nx-muted); }
    nav a { display: block; padding: 8px 10px; border-radius: 10px; color: var(--nx-ink); text-decoration: none; font-weight: 500; }
    nav a:hover { background: var(--nx-surface-2); }
    nav a.active { background: var(--nx-primary-soft); color: var(--nx-primary-strong); font-weight: 600; }
    .main-col { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .top { display: flex; align-items: center; gap: 12px; padding: 10px clamp(16px, 3vw, 32px); border-bottom: 1px solid var(--nx-line); background: var(--nx-surface); position: sticky; top: 0; z-index: 10; }
    .spacer { flex: 1; }
    .who { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.2; font-size: 13px; }
    .who small { color: var(--nx-muted); }
    .burger { display: none; background: none; border: 0; font-size: 20px; cursor: pointer; color: inherit; }
    main:focus { outline: none; }
    .scrim { display: none; }
    @media (max-width: 900px) {
      .side { position: fixed; z-index: 40; left: 0; transform: translateX(-100%); transition: transform .2s; }
      .side.open { transform: none; box-shadow: var(--nx-shadow-card); }
      .scrim { display: block; position: fixed; inset: 0; z-index: 30; background: rgba(0,0,0,.3); }
      .burger { display: block; }
    }
  `,
})
export class ShellComponent {
  protected readonly session = inject(Session);
  protected readonly menu = signal(false);
  protected readonly role = computed(() => {
    const r = this.session.admin()?.role;
    return r ? ROLE_LABELS[r] : '';
  });
  protected readonly nav = computed(() =>
    NAV.map((g) => ({ group: g.group, items: g.items.filter((i) => !i.perm || this.session.can(i.perm)) })).filter((g) => g.items.length),
  );

  constructor() {
    inject(Router)
      .events.pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => document.getElementById('main')?.focus({ preventScroll: true }));
  }
}
