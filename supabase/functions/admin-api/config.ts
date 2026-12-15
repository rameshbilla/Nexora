import { z } from 'zod';
import { HttpError } from '../_shared/http.ts';
import { Action, action, clearSettingsCache, inAppLink, must, mutate, notFound, semver, uuid } from './core.ts';

/** Features, default categories, informational content, notification templates and system settings. */

const plans = z.array(z.enum(['free', 'premium'])).min(1).max(2);
const color = z.enum(['blue', 'green', 'orange', 'red', 'violet', 'amber', 'teal']);
const icon = z.string().regex(/^[a-z0-9-]{1,60}$/, 'Use an Ionicons name such as wallet-outline');

function slug(s: string, max: number, sep: '_' | '-'): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, sep)
    .replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '')
    .slice(0, max);
}

// --------------------------------------------------------------------------------- features

const listFeatures = action('features.view', z.object({}), async (ctx) => must(await ctx.db.from('app_features').select('*').order('sort_order')));

/** Turning a feature off only hides it in the app; no user data is touched. */
const updateFeature = action(
  'features.manage',
  z.object({
    key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
    patch: z
      .object({
        enabled: z.boolean(),
        plans,
        maintenance: z.boolean(),
        maintenance_message: z.string().trim().max(300),
        min_app_version: semver,
        description: z.string().trim().max(300),
        sort_order: z.number().int().min(0).max(10_000),
      })
      .partial()
      .refine((p) => Object.keys(p).length > 0, 'Nothing to change'),
  }),
  async (ctx, b) => mutate(ctx, 'update', 'app_features', b.key, { ...b.patch, updated_by: ctx.admin!.id }, 'feature.update', { metadata: { fields: Object.keys(b.patch) } }),
);

// ------------------------------------------------------------------------------- categories

const DOMAINS = ['income', 'expense', 'chit', 'lending', 'borrowing', 'bank_account', 'calendar_event'] as const;

const listCategories = action('categories.manage', z.object({ domain: z.enum(DOMAINS).optional() }), async (ctx, b) => {
  let q = ctx.db.from('default_categories').select('*').order('domain').order('sort_order');
  if (b.domain) q = q.eq('domain', b.domain);
  return must(await q);
});

const createCategory = action(
  'categories.manage',
  z.object({ domain: z.enum(DOMAINS), name: z.string().trim().min(1).max(60), icon, color, sort_order: z.number().int().min(0).max(10_000).default(100) }),
  async (ctx, b) => {
    const key = slug(b.name, 40, '_');
    if (!key) throw new HttpError(400, 'validation', 'Use letters or numbers in the name.');
    return mutate(ctx, 'insert', 'default_categories', null, { ...b, key, updated_by: ctx.admin!.id }, 'category.create');
  },
);

/**
 * Edits a default category. There is no delete: deactivating hides it from new pickers, while
 * every record that already uses it keeps its category. Users' own categories are separate rows
 * and are never changed here.
 */
const updateCategory = action(
  'categories.manage',
  z.object({
    id: uuid,
    patch: z
      .object({ name: z.string().trim().min(1).max(60), icon, color, sort_order: z.number().int().min(0).max(10_000), active: z.boolean() })
      .partial()
      .refine((p) => Object.keys(p).length > 0, 'Nothing to change'),
  }),
  async (ctx, b) => mutate(ctx, 'update', 'default_categories', b.id, { ...b.patch, updated_by: ctx.admin!.id }, b.patch.active === false ? 'category.deactivate' : 'category.update'),
);

// ---------------------------------------------------------------------------------- content

const contentFields = z.object({
  kind: z.enum(['faq', 'help_article', 'banner', 'policy']),
  slug: z.string().regex(/^[a-z0-9-]{1,80}$/).optional(),
  title: z.string().trim().min(1).max(140),
  body: z.string().max(20_000),
  status: z.enum(['draft', 'published', 'archived']),
  plans,
  sort_order: z.number().int().min(0).max(10_000),
});

const listContent = action('content.manage', z.object({}), async (ctx) => must(await ctx.db.from('app_content').select('*').order('kind').order('sort_order')));

const createContent = action('content.manage', contentFields, async (ctx, b) => {
  const row = { ...b, slug: b.slug || slug(b.title, 80, '-'), updated_by: ctx.admin!.id, published_at: b.status === 'published' ? new Date().toISOString() : null };
  if (!row.slug) throw new HttpError(400, 'validation', 'Add a slug made of letters, numbers and dashes.');
  return mutate(ctx, 'insert', 'app_content', null, row, b.status === 'published' ? 'content.publish' : 'content.create');
});

const updateContent = action('content.manage', z.object({ id: uuid, patch: contentFields.partial().refine((p) => Object.keys(p).length > 0, 'Nothing to change') }), async (ctx, b) => {
  const cur = must(await ctx.db.from('app_content').select('status').eq('id', b.id).maybeSingle()) as { status: string } | null;
  if (!cur) throw notFound('That content');
  const publishing = b.patch.status === 'published' && cur.status !== 'published';
  const row: Record<string, unknown> = { ...b.patch, updated_by: ctx.admin!.id };
  if (publishing) row.published_at = new Date().toISOString();
  return mutate(ctx, 'update', 'app_content', b.id, row, publishing ? 'content.publish' : 'content.update');
});

const deleteContent = action('content.manage', z.object({ id: uuid }), async (ctx, b) => {
  const cur = must(await ctx.db.from('app_content').select('status').eq('id', b.id).maybeSingle()) as { status: string } | null;
  if (!cur) throw notFound('That content');
  if (cur.status === 'published') throw new HttpError(409, 'conflict', 'Archive published content before deleting it.');
  return mutate(ctx, 'delete', 'app_content', b.id, null, 'content.delete');
});

// -------------------------------------------------------------------- notification templates

const templateFields = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['announcement', 'app_update', 'maintenance', 'feature', 'targeted']),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().max(1000),
  link: inAppLink.nullable(),
});

const listTemplates = action('notifications.view', z.object({}), async (ctx) => must(await ctx.db.from('admin_notification_templates').select('*').order('name')));
const createTemplate = action('notifications.templates', templateFields, async (ctx, b) =>
  mutate(ctx, 'insert', 'admin_notification_templates', null, { ...b, updated_by: ctx.admin!.id }, 'template.create'),
);
const updateTemplate = action('notifications.templates', z.object({ id: uuid, patch: templateFields.partial() }), async (ctx, b) =>
  mutate(ctx, 'update', 'admin_notification_templates', b.id, { ...b.patch, updated_by: ctx.admin!.id }, 'template.update'),
);
const deleteTemplate = action('notifications.templates', z.object({ id: uuid }), async (ctx, b) => mutate(ctx, 'delete', 'admin_notification_templates', b.id, null, 'template.delete'));

// --------------------------------------------------------------------------------- settings

/** Every editable setting and the shape its value must have. Unknown keys are refused. */
export const SETTING_SCHEMAS: Record<string, z.ZodType> = {
  maintenance_mode: z.object({ enabled: z.boolean(), message: z.string().trim().max(300) }),
  min_app_version: semver,
  latest_app_version: semver,
  update_message: z.string().trim().max(300),
  support_email: z.string().trim().email().max(254),
  admin_session_idle_minutes: z.number().int().min(5).max(120),
  admin_session_max_hours: z.number().int().min(1).max(24),
  support_access_max_days: z.number().int().min(1).max(7),
};

const listSettings = action('settings.view', z.object({}), async (ctx) => must(await ctx.db.from('app_settings').select('*').order('key')));

const updateSetting = action('settings.manage', z.object({ key: z.string().max(60), value: z.unknown() }), async (ctx, b) => {
  const schema = SETTING_SCHEMAS[b.key];
  if (!schema) throw new HttpError(400, 'validation', 'That setting cannot be changed here.');
  const parsed = schema.safeParse(b.value);
  if (!parsed.success) throw new HttpError(400, 'validation', parsed.error.issues[0]?.message ?? 'That value is not allowed.');
  const row = await mutate(ctx, 'update', 'app_settings', b.key, { value: parsed.data, updated_by: ctx.admin!.id }, 'config.update');
  clearSettingsCache();
  return row;
});

export const CONFIG_ACTIONS: Record<string, Action> = {
  'features.list': listFeatures,
  'features.update': updateFeature,
  'categories.list': listCategories,
  'categories.create': createCategory,
  'categories.update': updateCategory,
  'content.list': listContent,
  'content.create': createContent,
  'content.update': updateContent,
  'content.delete': deleteContent,
  'templates.list': listTemplates,
  'templates.create': createTemplate,
  'templates.update': updateTemplate,
  'templates.delete': deleteTemplate,
  'settings.list': listSettings,
  'settings.update': updateSetting,
};
