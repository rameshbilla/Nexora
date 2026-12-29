import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { isNative } from './platform';

/**
 * Reads text aloud. On Android it uses the phone's text-to-speech engine
 * (@capacitor-community/text-to-speech); in a desktop browser the Web Speech API.
 * Only one utterance plays at a time: a new one stops the previous.
 */

const LANG = 'en-IN';
/** Telugu answers are read by a Telugu voice when the phone has one. */
const langOf = (text: string) => (/[\u0C00-\u0C7F]/.test(text) ? 'te-IN' : LANG);

export function ttsSupported(): boolean {
  return isNative() ? Capacitor.isPluginAvailable('TextToSpeech') : typeof speechSynthesis !== 'undefined';
}

/** Speaks `text`; resolves when it finishes or is stopped. Never throws. */
export async function speak(text: string): Promise<void> {
  const t = text.trim();
  if (!t || !ttsSupported()) return;
  await stopSpeaking();
  if (isNative()) {
    await TextToSpeech.speak({ text: t, lang: langOf(t), rate: 1.0, pitch: 1.0, volume: 1.0, category: 'playback' }).catch(() => undefined);
    return;
  }
  await new Promise<void>((resolve) => {
    const u = new SpeechSynthesisUtterance(t);
    u.lang = langOf(t);
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

export async function stopSpeaking(): Promise<void> {
  if (!ttsSupported()) return;
  if (isNative()) await TextToSpeech.stop().catch(() => undefined);
  else speechSynthesis.cancel();
}
