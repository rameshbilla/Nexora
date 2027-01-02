/**
 * Types and pure rules for the configuration admins manage in the Admin Console
 * (public.get_app_config()). Kept free of Angular so they are easy to test.
 */

export type Plan = 'free' | 'premium';

export interface FeatureConfig {
  key: string;
  name: string;
  route: string | null;
  enabled: boolean;
  plans: Plan[];
  maintenance: boolean;
  maintenance_message: string;
  min_app_version: string;
  sort_order: number;
}

export interface AppConfig {
  generated_at?: string;
  features: FeatureConfig[];
  settings: Record<string, unknown>;
  categories: Array<{ domain: string; key: string; name: string; icon: string; color: string; sort_order: number }>;
  content: Array<{ kind: string; slug: string; title: string; body: string; plans: Plan[]; sort_order: number }>;
}

/** Why a feature cannot be opened right now; null when it can. */
export type FeatureBlock =
  | { reason: 'disabled'; feature: FeatureConfig }
  | { reason: 'maintenance'; feature: FeatureConfig }
  | { reason: 'plan'; feature: FeatureConfig }
  | { reason: 'update'; feature: FeatureConfig };

/** Compares dotted versions ("1.2.10" > "1.2.9"). Missing or malformed parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = String(a ?? '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b ?? '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** The feature whose route is the longest prefix of `url` ("/finance/bills/x" → bills, not finance). */
export function featureForUrl(features: FeatureConfig[], url: string): FeatureConfig | null {
  // Bills Manager (/bills) follows the same admin switch as the bills screens it grew from.
  const path = url.split(/[?#]/)[0].replace(/^\/bills(?=\/|$)/, '/finance/bills');
  let best: FeatureConfig | null = null;
  for (const f of features) {
    if (!f.route) continue;
    if (path === f.route || path.startsWith(f.route + '/')) {
      if (!best || f.route.length > (best.route?.length ?? 0)) best = f;
    }
  }
  return best;
}

/** Applies the admin's switches for one feature. Never touches the user's data. */
export function blockFor(feature: FeatureConfig | null, plan: Plan, appVersion: string): FeatureBlock | null {
  if (!feature) return null;
  if (!feature.enabled) return { reason: 'disabled', feature };
  if (feature.maintenance) return { reason: 'maintenance', feature };
  if (feature.plans?.length && !feature.plans.includes(plan)) return { reason: 'plan', feature };
  if (compareVersions(appVersion, feature.min_app_version) < 0) return { reason: 'update', feature };
  return null;
}

/** Narrow, defensive read of the server's JSON so a bad value can never break the app. */
export function parseConfig(raw: unknown): AppConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<AppConfig>;
  return {
    generated_at: typeof r.generated_at === 'string' ? r.generated_at : undefined,
    features: Array.isArray(r.features) ? r.features.filter((f) => f && typeof f.key === 'string') : [],
    settings: r.settings && typeof r.settings === 'object' ? r.settings : {},
    categories: Array.isArray(r.categories) ? r.categories : [],
    content: Array.isArray(r.content) ? r.content : [],
  };
}

export function settingString(cfg: AppConfig | null, key: string): string | null {
  const v = cfg?.settings[key];
  return typeof v === 'string' && v.trim() ? v : null;
}

export function maintenanceOf(cfg: AppConfig | null): { enabled: boolean; message: string } {
  const v = cfg?.settings['maintenance_mode'] as { enabled?: unknown; message?: unknown } | undefined;
  return { enabled: v?.enabled === true, message: typeof v?.message === 'string' ? v.message : '' };
}

/**
 * Orders items by the user's saved order (unknown ids keep their default place, after the
 * saved ones) and drops hidden ones.
 */
export function arrangeItems<T>(items: readonly T[], id: (t: T) => string, order: readonly string[], hidden: readonly string[]): T[] {
  const pos = new Map(order.map((k, i) => [k, i]));
  return items
    .map((t, i) => ({ t, i, p: pos.get(id(t)) }))
    .filter(({ t }) => !hidden.includes(id(t)))
    .sort((a, b) => (a.p ?? order.length + a.i) - (b.p ?? order.length + b.i))
    .map(({ t }) => t);
}
