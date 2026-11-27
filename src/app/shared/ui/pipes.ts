import { Pipe, PipeTransform } from '@angular/core';
import { longDate, relativeDue, shortDate } from '../domain/dates';
import { formatInr } from '../domain/money';

/** 145760_00 → "₹1,45,760" */
@Pipe({ name: 'inr' })
export class InrPipe implements PipeTransform {
  transform(paise: number | null | undefined): string {
    return paise === null || paise === undefined ? '—' : formatInr(paise);
  }
}

@Pipe({ name: 'shortDate' })
export class ShortDatePipe implements PipeTransform {
  transform(iso: string | null | undefined): string {
    return iso ? shortDate(iso) : '—';
  }
}

@Pipe({ name: 'longDate' })
export class LongDatePipe implements PipeTransform {
  transform(iso: string | null | undefined): string {
    return iso ? longDate(iso) : '—';
  }
}

@Pipe({ name: 'relativeDue' })
export class RelativeDuePipe implements PipeTransform {
  transform(iso: string | null | undefined): string {
    return iso ? relativeDue(iso) : '';
  }
}
