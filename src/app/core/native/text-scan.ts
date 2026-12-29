import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNative } from './platform';

/**
 * Reads printed text from a photo ON THE PHONE (android/.../plugins/TextScanPlugin.kt, Google ML
 * Kit). The photo is not uploaded for this. Not available on the web build.
 */
interface TextScanPlugin {
  /** `base64`: a JPEG or PNG without the data-URL prefix. Lines are separated by newlines. */
  recognize(options: { base64: string }): Promise<{ text: string }>;
}

const TextScan = registerPlugin<TextScanPlugin>('NexoraTextScan');

export function textScanAvailable(): boolean {
  return isNative() && Capacitor.isPluginAvailable('NexoraTextScan');
}

export async function recognizeText(jpeg: Blob): Promise<string> {
  const base64 = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(jpeg);
  });
  return (await TextScan.recognize({ base64 })).text;
}

/** Re-draws a photo as a JPEG of at most `max` px: smaller, upright, and without location data. */
export async function photoToJpeg(file: Blob, max = 1800): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('empty image'))), 'image/jpeg', 0.88));
  } finally {
    URL.revokeObjectURL(url);
  }
}
