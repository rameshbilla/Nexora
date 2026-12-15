import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, Router } from '@angular/router';
import { AppConfigService } from './app-config.service';

/**
 * Stops a screen from opening when an admin has switched its feature off, put it under
 * maintenance, limited it to another plan or requires a newer app. The user's data is not
 * touched: the screen opens again as soon as the switch is turned back on.
 */
export const featureGuard: CanActivateFn & CanActivateChildFn = (_route, state) => {
  const block = inject(AppConfigService).blockForUrl(state.url);
  if (!block) return true;
  return inject(Router).createUrlTree(['/unavailable'], { queryParams: { feature: block.feature.key } });
};
