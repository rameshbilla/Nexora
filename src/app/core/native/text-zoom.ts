import { registerPlugin, WebPlugin } from '@capacitor/core';

/** App text size, implemented by android/.../plugins/TextZoomPlugin.kt (WebView text zoom). */
export interface TextZoomPlugin {
  get(): Promise<{ percent: number }>;
  set(options: { percent: number }): Promise<{ percent: number }>;
}

/** Browser (development) fallback: scales the root font size; not exact for px sizes. */
class TextZoomWeb extends WebPlugin implements TextZoomPlugin {
  async get() {
    return { percent: Number(localStorage.getItem('nx.textZoom') ?? 100) || 100 };
  }
  async set({ percent }: { percent: number }) {
    localStorage.setItem('nx.textZoom', String(percent));
    document.documentElement.style.fontSize = `${percent}%`;
    return { percent };
  }
}

export const TextZoom = registerPlugin<TextZoomPlugin>('NexoraTextZoom', { web: () => new TextZoomWeb() });

export const TEXT_SIZES = [
  { percent: 90, label: 'Small' },
  { percent: 100, label: 'Normal' },
  { percent: 115, label: 'Large' },
  { percent: 130, label: 'Extra large' },
] as const;
