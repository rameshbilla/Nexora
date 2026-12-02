import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNative } from './platform';

/** Native: writes to the cache folder and opens the share sheet (save to Files, WhatsApp, Drive...). Web: downloads. */
export async function deliverFile(blob: Blob, fileName: string, mime: string): Promise<void> {
  if (isNative()) {
    const data = await blobToBase64(blob);
    const res = await Filesystem.writeFile({ path: `exports/${fileName}`, data, directory: Directory.Cache, recursive: true });
    await Share.share({ title: fileName, files: [res.uri], dialogTitle: 'Save or share' });
    return;
  }
  const url = URL.createObjectURL(new Blob([blob], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Shares plain text (native share sheet, Web Share, or the clipboard). */
export async function shareText(title: string, text: string): Promise<'shared' | 'copied'> {
  if (isNative()) {
    await Share.share({ title, text, dialogTitle: title });
    return 'shared';
  }
  if (navigator.share) {
    await navigator.share({ title, text });
    return 'shared';
  }
  await navigator.clipboard.writeText(text);
  return 'copied';
}

/** CSV with a BOM so Excel opens UTF-8 (₹, names) correctly. */
export function csvBlob(rows: string[][]): Blob {
  return new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

/** Quotes a CSV cell and neutralises spreadsheet formulas (=, +, -, @ at the start). */
export function csvCell(v: string): string {
  let s = v ?? '';
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
