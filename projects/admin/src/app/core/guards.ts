import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Session } from './session';
import { Permission } from './permissions';

export const signedIn: CanActivateFn = () => !!inject(Session).admin() || inject(Router).parseUrl('/login');
export const signedOut: CanActivateFn = () => !inject(Session).admin() || inject(Router).parseUrl('/');

/** Hides screens a role cannot use. The server still checks every request. */
export function needs(p: Permission): CanActivateFn {
  return () => inject(Session).can(p) || inject(Router).parseUrl('/');
}
