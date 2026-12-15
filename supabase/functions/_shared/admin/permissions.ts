/**
 * Admin Console role → permission matrix. Single source of truth: the admin-api Edge Function
 * enforces it on every request, and the console imports this same file only to show or hide
 * controls. No imports, so it compiles under both Deno and Angular.
 */

export const ADMIN_ROLES = ['super_admin', 'admin', 'support_admin', 'content_admin'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  support_admin: 'Support Admin',
  content_admin: 'Content Admin',
};

export const PERMISSIONS = {
  'dashboard.view': 'View the dashboard and system health',
  'users.view': 'View registered users and account status',
  'users.activity': 'View per-module record counts for a user (never amounts or content)',
  'users.manage': 'Activate, deactivate, block and unblock users; change a user’s plan',
  'users.login_history': 'View a user’s sign-in history',
  'users.devices': 'View a user’s devices and app versions',
  'users.delete': 'Review and carry out account deletion requests',
  'deletion.view': 'View account deletion requests',
  'admins.manage': 'Invite administrators, change their roles, disable them, reset their access',
  'roles.view': 'View the role and permission matrix',
  'features.view': 'View feature availability',
  'features.manage': 'Enable, disable and configure features',
  'categories.manage': 'Manage default categories',
  'content.manage': 'Manage informational content (FAQs, help, banners)',
  'notifications.view': 'View notification history',
  'notifications.templates': 'Manage notification templates',
  'notifications.send': 'Send notifications to users',
  'analytics.view': 'View analytics and reports',
  'support.view': 'View support tickets',
  'support.manage': 'Create, update, assign and comment on support tickets',
  'support.diagnostics': 'View a user’s account diagnostics, only while the user has granted support access',
  'audit.view': 'View and verify the audit log',
  'settings.view': 'View system settings',
  'settings.manage': 'Change system settings and app configuration',
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  super_admin: ALL_PERMISSIONS,
  admin: [
    'dashboard.view',
    'users.view',
    'users.activity',
    'users.manage',
    'users.login_history',
    'users.devices',
    'users.delete',
    'deletion.view',
    'roles.view',
    'features.view',
    'features.manage',
    'notifications.view',
    'notifications.templates',
    'notifications.send',
    'analytics.view',
    'support.view',
    'support.manage',
    'settings.view',
  ],
  support_admin: [
    'dashboard.view',
    'users.view',
    'users.login_history',
    'users.devices',
    'deletion.view',
    'support.view',
    'support.manage',
    'support.diagnostics',
  ],
  content_admin: [
    'dashboard.view',
    'features.view',
    'categories.manage',
    'content.manage',
    'notifications.view',
    'notifications.templates',
  ],
};

export function permissionsFor(role: string): Permission[] {
  return [...((ROLE_PERMISSIONS as Record<string, readonly Permission[]>)[role] ?? [])];
}

export function can(role: string, permission: Permission): boolean {
  return permissionsFor(role).includes(permission);
}

export function isAdminRole(v: unknown): v is AdminRole {
  return typeof v === 'string' && (ADMIN_ROLES as readonly string[]).includes(v);
}
