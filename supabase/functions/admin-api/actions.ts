import { ADMIN_ACTIONS } from './admins.ts';
import { AUTH_ACTIONS } from './auth.ts';
import { CONFIG_ACTIONS } from './config.ts';
import { Action } from './core.ts';
import { INSIGHT_ACTIONS } from './insights.ts';
import { NOTIFICATION_ACTIONS } from './notifications.ts';
import { SUPPORT_ACTIONS } from './support.ts';
import { USER_ACTIONS } from './users.ts';

/** Every admin-api action, by name. Each declares the permission it needs (see core.ts `Access`). */
export const ACTIONS: Record<string, Action> = {
  ...AUTH_ACTIONS,
  ...ADMIN_ACTIONS,
  ...USER_ACTIONS,
  ...CONFIG_ACTIONS,
  ...NOTIFICATION_ACTIONS,
  ...SUPPORT_ACTIONS,
  ...INSIGHT_ACTIONS,
};
