import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { parseRupees } from '../domain/money';

/** At least 8 characters with a letter and a digit. */
export const strongPassword: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '');
  if (!v) return null;
  return v.length >= 8 && /[a-z]/i.test(v) && /\d/.test(v) ? null : { weakPassword: true };
};

/** Positive rupee amount up to ₹10 crore with at most 2 decimals. */
export const rupeeAmount: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  if (c.value === null || c.value === '' || c.value === undefined) return null;
  const p = parseRupees(c.value as string);
  if (p === null) return { amount: 'Enter an amount like 1850 or 1850.50' };
  if (p <= 0) return { amount: 'Amount must be more than zero' };
  if (p > 1_000_000_000_00) return { amount: 'Amount is too large' };
  return null;
};

/** Exactly four digits: the only part of an account/card/policy number Nexora stores. */
export const last4: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '').trim();
  if (!v) return null;
  return /^\d{4}$/.test(v) ? null : { last4: 'Enter only the last 4 digits' };
};

export const dayOfMonth: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const n = Number(c.value);
  return Number.isInteger(n) && n >= 1 && n <= 31 ? null : { day: 'Enter a day between 1 and 31' };
};

/** Matches another control's value (confirm password). */
export function matches(otherName: string): ValidatorFn {
  return (c: AbstractControl): ValidationErrors | null => {
    const other = c.parent?.get(otherName);
    return other && other.value !== c.value ? { mismatch: true } : null;
  };
}

/** First human-readable error for a control, or null. */
export function errorText(c: AbstractControl | null, label: string): string | null {
  if (!c || !c.errors || !(c.touched || c.dirty)) return null;
  const e = c.errors;
  if (e['required']) return `${label} is required`;
  if (e['email']) return 'Enter a valid email address';
  if (e['weakPassword']) return 'Use at least 8 characters with letters and numbers';
  if (e['mismatch']) return 'Passwords do not match';
  if (e['minlength']) return `${label} is too short`;
  if (e['maxlength']) return `${label} is too long`;
  if (typeof e['amount'] === 'string') return e['amount'];
  if (typeof e['last4'] === 'string') return e['last4'];
  if (typeof e['day'] === 'string') return e['day'];
  return `${label} is not valid`;
}
