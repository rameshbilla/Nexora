import { z } from 'zod';
import { Action, action, audit, must } from './core.ts';

/** Dashboard, analytics, system health and the audit log. Aggregates only; no financial detail. */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const dashboard = action('dashboard.view', z.object({}), async (ctx) => {
  const data = must(await ctx.db.rpc('admin_dashboard')) as Record<string, unknown>;
  if (!ctx.can('support.view')) delete data.support;
  if (!ctx.can('deletion.view')) delete data.deletion_requests_pending;
  return data;
});

const analytics = action('analytics.view', z.object({ from: isoDate, to: isoDate }), async (ctx, b) => must(await ctx.db.rpc('admin_analytics', { p_from: b.from, p_to: b.to })));

const health = action('dashboard.view', z.object({}), async (ctx) => {
  const started = Date.now();
  const db = must(await ctx.db.rpc('admin_system_health')) as Record<string, unknown>;
  return {
    ...db,
    db_latency_ms: Date.now() - started,
    // Which integrations are configured (presence only, never values).
    config: {
      push: !!Deno.env.get('FCM_SERVICE_ACCOUNT'),
      ai: !!Deno.env.get('ANTHROPIC_API_KEY'),
      encryption_key: !!Deno.env.get('ADMIN_ENCRYPTION_KEY'),
      console_origins: (Deno.env.get('ADMIN_CONSOLE_ORIGINS') ?? '').split(',').filter((s) => s.trim()).length,
    },
  };
});

const auditSearch = action(
  'audit.view',
  z.object({
    admin_id: z.string().uuid().optional(),
    action: z.string().trim().max(80).optional(),
    entity_type: z.string().trim().max(60).optional(),
    entity_id: z.string().trim().max(120).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    limit: z.number().int().min(1).max(200).optional(),
    offset: z.number().int().min(0).optional(),
  }),
  async (ctx, b) => must(await ctx.db.rpc('admin_audit_search', { p: b })),
);

const auditVerify = action('audit.view', z.object({}), async (ctx) => {
  const result = must(await ctx.db.rpc('admin_audit_verify')) as { ok: boolean; checked: number; first_bad_seq: number | null };
  await audit(ctx, 'audit.verify', { metadata: result });
  return result;
});

export const INSIGHT_ACTIONS: Record<string, Action> = {
  'dashboard.get': dashboard,
  'analytics.get': analytics,
  'health.get': health,
  'audit.search': auditSearch,
  'audit.verify': auditVerify,
};
