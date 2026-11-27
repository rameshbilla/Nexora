import { ErrorHandler, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

/**
 * Last-resort handler for uncaught errors. It logs only the error name and message,
 * never component state, so amounts or message text cannot leak into crash reports.
 * Wire a crash-reporting SDK (e.g. Sentry with beforeSend scrubbing) here in Phase 8.
 */
@Injectable()
export class AppErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    const e = error instanceof Error ? error : new Error(String(error));
    if (!environment.production) {
      console.error(e);
      return;
    }
    console.error(`[nexora] ${e.name}: ${e.message.slice(0, 200)}`);
  }
}
