import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { isNative } from './platform';

/**
 * Voice input for the assistant. On Android it uses the phone's speech recognizer
 * (@capacitor-community/speech-recognition, RECORD_AUDIO asked only when the user taps the mic);
 * in a desktop browser it falls back to the Web Speech API. Audio is never stored by Nexora.
 */
export interface VoiceHandlers {
  /** Live text while the user is speaking (may be empty on some devices). */
  partial(text: string): void;
  /** Listening started / stopped. */
  state(listening: boolean): void;
}

export type VoiceResult = { ok: true; alternatives: string[] } | { ok: false; reason: 'denied' | 'unavailable' | 'no-speech' | 'error' };

/** Indian English understands rupee amounts and Indian payee names best. */
const LANG = 'en-IN';
export type VoiceLang = 'en-IN' | 'te-IN';

interface WebRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start(): void;
  stop(): void;
}

function webCtor(): (new () => WebRecognition) | null {
  const w = globalThis as unknown as { SpeechRecognition?: new () => WebRecognition; webkitSpeechRecognition?: new () => WebRecognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function voiceSupported(): boolean {
  return isNative() ? Capacitor.isPluginAvailable('SpeechRecognition') : webCtor() !== null;
}

let webActive: WebRecognition | null = null;

/** Stops listening; the pending `listen()` then resolves with what was heard so far. */
export async function stopListening(): Promise<void> {
  if (isNative()) await SpeechRecognition.stop().catch(() => undefined);
  else webActive?.stop();
}

/** Listens for one question and resolves with up to 5 alternative transcripts, best guess first. */
export async function listen(h: VoiceHandlers, lang: VoiceLang = LANG): Promise<VoiceResult> {
  if (!voiceSupported()) return { ok: false, reason: 'unavailable' };
  return isNative() ? listenNative(h, lang) : listenWeb(h, lang);
}

async function listenNative(h: VoiceHandlers, lang: VoiceLang): Promise<VoiceResult> {
  try {
    if (!(await SpeechRecognition.available()).available) return { ok: false, reason: 'unavailable' };
    let perm = (await SpeechRecognition.checkPermissions()).speechRecognition;
    if (perm !== 'granted') perm = (await SpeechRecognition.requestPermissions()).speechRecognition;
    if (perm !== 'granted') return { ok: false, reason: 'denied' };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  const handles: PluginListenerHandle[] = [];
  let lastPartial: string[] = [];
  handles.push(
    await SpeechRecognition.addListener('partialResults', (d) => {
      lastPartial = d.matches ?? [];
      if (lastPartial[0]) h.partial(lastPartial[0]);
    }),
  );
  handles.push(await SpeechRecognition.addListener('listeningState', (d) => h.state(d.status === 'started')));
  h.state(true);
  try {
    const res = await SpeechRecognition.start({ language: lang, maxResults: 5, partialResults: false, popup: false });
    const alternatives = clean(res.matches?.length ? res.matches : lastPartial);
    return alternatives.length ? { ok: true, alternatives } : { ok: false, reason: 'no-speech' };
  } catch (err) {
    // Stopped by the user after speaking: keep what was heard.
    const heard = clean(lastPartial);
    if (heard.length) return { ok: true, alternatives: heard };
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: /match|speech|timeout/i.test(msg) ? 'no-speech' : /permission/i.test(msg) ? 'denied' : 'error' };
  } finally {
    h.state(false);
    for (const x of handles) await x.remove().catch(() => undefined);
  }
}

function listenWeb(h: VoiceHandlers, lang: VoiceLang): Promise<VoiceResult> {
  const Ctor = webCtor()!;
  webActive?.stop();
  return new Promise<VoiceResult>((resolve) => {
    const rec = new Ctor();
    webActive = rec;
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.continuous = false;
    let finals: string[] = [];
    let interim = '';
    let failure: VoiceResult | null = null;
    rec.onstart = () => h.state(true);
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1];
      if (r.isFinal) finals = Array.from({ length: r.length }, (_, i) => r[i].transcript);
      else interim = r[0]?.transcript ?? '';
      h.partial(finals[0] ?? interim);
    };
    rec.onerror = (e) => {
      failure = { ok: false, reason: e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'denied' : e.error === 'no-speech' || e.error === 'aborted' ? 'no-speech' : 'error' };
    };
    rec.onend = () => {
      h.state(false);
      if (webActive === rec) webActive = null;
      const alternatives = clean(finals.length ? finals : [interim]);
      resolve(alternatives.length ? { ok: true, alternatives } : (failure ?? { ok: false, reason: 'no-speech' }));
    };
    try {
      rec.start();
    } catch {
      h.state(false);
      resolve({ ok: false, reason: 'error' });
    }
  });
}

function clean(list: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of list) {
    const t = (s ?? '').trim();
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      out.push(t);
    }
  }
  return out;
}
