import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNative } from './platform';

/**
 * On-device translation (android/.../plugins/TranslatePlugin.kt, Google ML Kit). Message text
 * never leaves the phone. Not available on the web build.
 */
interface TranslatePlugin {
  translate(options: {
    text: string;
    target: string;
    source?: string;
  }): Promise<{ text: string; source: string; same: boolean }>;
  isDownloaded(options: { language: string }): Promise<{ downloaded: boolean }>;
}

export const Translator = registerPlugin<TranslatePlugin>('NexoraTranslate');

export function translationAvailable(): boolean {
  return isNative() && Capacitor.isPluginAvailable('NexoraTranslate');
}

/** Languages ML Kit translates on the device: Indian languages first. */
export const TRANSLATE_LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'hi', label: 'हिन्दी · Hindi' },
  { code: 'te', label: 'తెలుగు · Telugu' },
  { code: 'ta', label: 'தமிழ் · Tamil' },
  { code: 'kn', label: 'ಕನ್ನಡ · Kannada' },
  { code: 'mr', label: 'मराठी · Marathi' },
  { code: 'bn', label: 'বাংলা · Bengali' },
  { code: 'gu', label: 'ગુજરાતી · Gujarati' },
  { code: 'ur', label: 'اردو · Urdu' },
  { code: 'en', label: 'English' },
  { code: 'ar', label: 'العربية · Arabic' },
  { code: 'zh', label: '中文 · Chinese' },
  { code: 'fr', label: 'Français · French' },
  { code: 'de', label: 'Deutsch · German' },
  { code: 'es', label: 'Español · Spanish' },
  { code: 'ja', label: '日本語 · Japanese' },
];

const PREF_KEY = 'nx.translateTo';

/** The language the user last translated into; else the phone's language; else Hindi. */
export function preferredTranslateLanguage(): string {
  try {
    const saved = localStorage.getItem(PREF_KEY);
    if (saved && TRANSLATE_LANGUAGES.some((l) => l.code === saved)) return saved;
  } catch {
    /* storage blocked */
  }
  const device = (navigator.language || '').slice(0, 2).toLowerCase();
  return device !== 'en' && TRANSLATE_LANGUAGES.some((l) => l.code === device) ? device : 'hi';
}

export function savePreferredTranslateLanguage(code: string): void {
  try {
    localStorage.setItem(PREF_KEY, code);
  } catch {
    /* storage blocked */
  }
}
