import { computed, inject, Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { DataGateway } from '../data/data-gateway';
import {
  AppConfig,
  blockFor,
  compareVersions,
  FeatureBlock,
  featureForUrl,
  maintenanceOf,
  parseConfig,
  Plan,
  settingString,
} from './app-config';

const CONFIG_KEY = 'nx.app_config';
const INSTALL_KEY = 'nx.install_id';
const PREFS_KEY = 'nx.dashboard_prefs.';

/** A published APK with its "what's new" notes (public.app_releases). */
export interface AppRelease {
  version: string;
  notes: string;
  apk_url: string;
  mandatory: boolean;
  released_at: string;
}

export interface DashboardPrefs {
  hidden: string[];
  order: string[];
}

/**
 * Configuration set by admins in the Admin Console: feature switches, maintenance, minimum
 * app version, support contact and the user's own home-screen layout.
 *
 * Fails open: until the server has answered once (or when it cannot be reached), every
 * feature stays available, so the app keeps working offline exactly as before. Switching a
 * feature off only hides it; the user's data is never touched.
 */
@Injectable({ providedIn: 'root' })
export class AppConfigService {
  private readonly gateway = inject(DataGateway);
  private readonly auth = inject(AuthService);

  readonly appVersion = environment.appVersion;
  private readonly _config = signal<AppConfig | null>(readJson<AppConfig>(CONFIG_KEY, parseConfig));
  readonly config = this._config.asReadonly();
  private readonly _prefs = signal<DashboardPrefs>({ hidden: [], order: [] });
  readonly prefs = this._prefs.asReadonly();
  private heartbeatDay = '';

  readonly plan = computed<Plan>(() => (this.auth.profile()?.plan === 'premium' ? 'premium' : 'free'));
  readonly maintenance = computed(() => maintenanceOf(this._config()));
  /** The admin requires a newer app before it can be used. */
  readonly updateRequired = computed(() => {
    const min = settingString(this._config(), 'min_app_version');
    return !!min && compareVersions(this.appVersion, min) < 0;
  });
  readonly updateAvailable = computed(() => {
    const latest = settingString(this._config(), 'latest_app_version');
    return !!latest && compareVersions(this.appVersion, latest) < 0;
  });
  readonly updateMessage = computed(() => settingString(this._config(), 'update_message') ?? 'A new version of Nexora is available.');
  /** Text about Nexora sent with invites; an admin can replace it (public setting `about_nexora_text`). */
  readonly aboutText = computed(() => settingString(this._config(), 'about_nexora_text'));
  readonly supportEmail = computed(() => settingString(this._config(), 'support_email') ?? environment.supportEmail);
  readonly storeUrl = 'https://play.google.com/store/apps/details?id=app.nexora.android';

  /** Releases newer than this app, newest first (loaded when an update is available). */
  private readonly _releases = signal<AppRelease[]>([]);
  readonly releases = this._releases.asReadonly();
  readonly latestRelease = computed(() => this._releases()[0] ?? null);
  /** Where the update is downloaded: the newest APK (the app is not on the Play Store). */
  readonly downloadUrl = computed(() => this.latestRelease()?.apk_url ?? null);

  /** Loads the latest configuration. Safe to call signed out (the function is public). Never throws. */
  async load(): Promise<void> {
    try {
      const cfg = parseConfig(await this.gateway.rpc<unknown>('get_app_config'));
      if (!cfg) return;
      this._config.set(cfg);
      writeJson(CONFIG_KEY, cfg);
    } catch {
      /* offline or not deployed yet: keep the cached (or no) configuration */
    }
    if (this.updateAvailable() || this.updateRequired()) await this.loadReleases();
  }

  /** Loads the release notes of every version newer than this one. Never throws. */
  async loadReleases(): Promise<void> {
    try {
      const list = await this.gateway.rpc<AppRelease[]>('app_releases_since', { p_version: this.appVersion });
      if (Array.isArray(list)) this._releases.set(list);
    } catch {
      /* offline: the update prompt still works with the configured message */
    }
  }

  /** Why the screen at `url` is unavailable, or null when it can open. */
  blockForUrl(url: string): FeatureBlock | null {
    const cfg = this._config();
    if (!cfg) return null;
    return blockFor(featureForUrl(cfg.features, url), this.plan(), this.appVersion);
  }

  /** True when the screen at `url` can open (used to hide shortcuts to switched-off features). */
  isAvailable(url: string): boolean {
    const b = this.blockForUrl(url);
    // Shortcuts to features under maintenance or needing an update stay visible and explain why.
    return !b || b.reason === 'maintenance' || b.reason === 'update';
  }

  featureByKey(key: string) {
    return this._config()?.features.find((f) => f.key === key) ?? null;
  }

  /**
   * Tells the server this install is in use today (app version, OS and model, for the admin's
   * statistics). At most once a day per app run; never throws.
   */
  async heartbeat(): Promise<void> {
    const today = new Date().toISOString().slice(0, 10);
    if (this.heartbeatDay === today || !this.auth.userId()) return;
    this.heartbeatDay = today;
    const d = deviceInfo();
    try {
      await this.gateway.rpc('app_heartbeat', {
        p_install_id: installId(),
        p_platform: d.platform,
        p_os_version: d.os,
        p_device_model: d.model,
        p_app_version: this.appVersion,
      });
    } catch {
      this.heartbeatDay = '';
    }
  }

  /** Loads the signed-in user's home layout (cached on the phone for offline starts). */
  async loadPrefs(): Promise<void> {
    const uid = this.auth.userId();
    if (!uid) return;
    const cached = readJson<DashboardPrefs>(PREFS_KEY + uid, parsePrefs);
    if (cached) this._prefs.set(cached);
    try {
      const rows = await this.gateway.select<{ hidden: string[]; item_order: string[] }>('user_dashboard_prefs', { limit: 1 });
      const p = parsePrefs({ hidden: rows[0]?.hidden ?? [], order: rows[0]?.item_order ?? [] });
      if (p) {
        this._prefs.set(p);
        writeJson(PREFS_KEY + uid, p);
      }
    } catch {
      /* keep the cached layout */
    }
  }

  /** Saves the layout on the phone straight away and on the server when online. */
  async savePrefs(p: DashboardPrefs): Promise<void> {
    const uid = this.auth.userId();
    const clean = parsePrefs(p) ?? { hidden: [], order: [] };
    this._prefs.set(clean);
    if (uid) writeJson(PREFS_KEY + uid, clean);
    await this.gateway.rpc('save_dashboard_prefs', { p_hidden: clean.hidden, p_order: clean.order }, { offline: 'queue' });
  }

  /** Called on sign-out: forget the previous user's layout (the public configuration stays). */
  resetUser(): void {
    this._prefs.set({ hidden: [], order: [] });
    this.heartbeatDay = '';
  }
}

function parsePrefs(raw: unknown): DashboardPrefs | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DashboardPrefs>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 50) : []);
  return { hidden: list(r.hidden), order: list(r.order) };
}

function readJson<T>(key: string, parse: (v: unknown) => T | null): T | null {
  try {
    const s = localStorage.getItem(key);
    return s ? parse(JSON.parse(s)) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full or unavailable */
  }
}

/** A random id for this installation (not linked to the hardware). */
function installId(): string {
  try {
    let id = localStorage.getItem(INSTALL_KEY);
    if (!id || id.length < 8) {
      id = crypto.randomUUID();
      localStorage.setItem(INSTALL_KEY, id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function deviceInfo(): { platform: 'android' | 'ios' | 'web'; os: string; model: string } {
  const p = Capacitor.getPlatform();
  const platform = p === 'android' || p === 'ios' ? p : 'web';
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const android = /Android\s([\d.]+);\s*([^;)]+?)(?:\sBuild\/[^;)]*)?[;)]/.exec(ua);
  const ios = /OS (\d+[_\d]*) like Mac OS X/.exec(ua);
  if (android) return { platform, os: `Android ${android[1]}`, model: android[2].trim().slice(0, 80) };
  if (ios) return { platform, os: `iOS ${ios[1].replace(/_/g, '.')}`, model: /iPad/.test(ua) ? 'iPad' : 'iPhone' };
  return { platform, os: '', model: '' };
}
