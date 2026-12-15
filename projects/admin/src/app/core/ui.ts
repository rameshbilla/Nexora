import { Injectable, signal } from '@angular/core';
import { ApiError } from './api';

export interface Toast {
  id: number;
  kind: 'ok' | 'error' | 'info';
  text: string;
}

@Injectable({ providedIn: 'root' })
export class Toasts {
  private seq = 0;
  readonly items = signal<Toast[]>([]);

  show(text: string, kind: Toast['kind'] = 'ok'): void {
    const id = ++this.seq;
    this.items.update((l) => [...l, { id, kind, text }]);
    setTimeout(() => this.dismiss(id), kind === 'error' ? 7000 : 4000);
  }

  error(e: unknown): void {
    this.show(errorText(e), 'error');
  }

  dismiss(id: number): void {
    this.items.update((l) => l.filter((t) => t.id !== id));
  }
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return 'Something went wrong. Please try again.';
}

export interface DialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  /** Ask for text (e.g. a reason). The dialog resolves to the text. */
  input?: { label: string; required?: boolean; multiline?: boolean; placeholder?: string };
  /** The user must type exactly this to enable the confirm button. */
  typeToConfirm?: string;
}

interface OpenDialog extends DialogOptions {
  resolve(v: string | null): void;
}

/** Confirmation and short-input dialogs (rendered once by the shell). Resolves null on cancel. */
@Injectable({ providedIn: 'root' })
export class Dialogs {
  readonly current = signal<OpenDialog | null>(null);

  open(opts: DialogOptions): Promise<string | null> {
    this.current()?.resolve(null);
    return new Promise((resolve) => this.current.set({ ...opts, resolve }));
  }

  async confirm(opts: DialogOptions): Promise<boolean> {
    return (await this.open(opts)) !== null;
  }

  close(value: string | null): void {
    const d = this.current();
    this.current.set(null);
    d?.resolve(value);
  }
}
