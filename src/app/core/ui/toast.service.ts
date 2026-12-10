import { inject, Injectable } from '@angular/core';
import { ToastController } from '@ionic/angular';
import { DataError } from '../data/data-gateway';

@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly toasts = inject(ToastController);

  async show(message: string, tone: 'success' | 'error' | 'info' = 'info'): Promise<void> {
    const t = await this.toasts.create({
      message,
      duration: tone === 'error' ? 4000 : 2200,
      position: 'bottom',
      color: tone === 'success' ? 'success' : tone === 'error' ? 'danger' : 'dark',
      cssClass: 'nx-toast',
      buttons: tone === 'error' ? [{ text: 'OK', role: 'cancel' }] : undefined,
    });
    await t.present();
  }

  /** A message with one action button (e.g. "Undo"); the action runs only if tapped. */
  async withAction(message: string, action: string, run: () => void | Promise<void>, duration = 4000): Promise<void> {
    const t = await this.toasts.create({
      message,
      duration,
      position: 'bottom',
      color: 'dark',
      cssClass: 'nx-toast',
      buttons: [{ text: action, role: 'action', handler: () => void run() }],
    });
    await t.present();
  }

  /** Shows a user-safe message for any thrown error. */
  error(err: unknown, fallback = 'Something went wrong. Please try again.'): Promise<void> {
    const msg = err instanceof DataError || (err instanceof Error && err.name === 'AuthError') ? err.message : fallback;
    return this.show(msg, 'error');
  }
}
