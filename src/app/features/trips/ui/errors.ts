import { DataError } from '../../../core/data/data-gateway';

/**
 * User-safe message for an error thrown by a trip action. Server errors (DataError) and the
 * calculation engine's validation errors (plain `Error`) are written for users; anything
 * else (TypeError etc.) falls back to a generic sentence.
 */
export function tripErrorMessage(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (e instanceof DataError) return e.message;
  if (e instanceof Error && e.constructor === Error && e.message.length < 200) return e.message;
  return fallback;
}
