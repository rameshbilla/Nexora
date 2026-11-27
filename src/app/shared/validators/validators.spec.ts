import { FormControl, FormGroup } from '@angular/forms';
import { dayOfMonth, last4, matches, rupeeAmount, strongPassword } from './validators';

describe('validators', () => {
  it('requires strong passwords', () => {
    expect(strongPassword(new FormControl('abc'))).toEqual({ weakPassword: true });
    expect(strongPassword(new FormControl('password'))).toEqual({ weakPassword: true });
    expect(strongPassword(new FormControl('secure123'))).toBeNull();
  });

  it('validates rupee amounts', () => {
    expect(rupeeAmount(new FormControl('1850'))).toBeNull();
    expect(rupeeAmount(new FormControl('1,850.50'))).toBeNull();
    expect(rupeeAmount(new FormControl('0'))).not.toBeNull();
    expect(rupeeAmount(new FormControl('12.345'))).not.toBeNull();
  });

  it('accepts only 4 digits for stored identifiers', () => {
    expect(last4(new FormControl('4521'))).toBeNull();
    expect(last4(new FormControl('45210000'))).not.toBeNull();
    expect(last4(new FormControl(''))).toBeNull();
  });

  it('checks EMI day range', () => {
    expect(dayOfMonth(new FormControl('5'))).toBeNull();
    expect(dayOfMonth(new FormControl('32'))).not.toBeNull();
  });

  it('matches confirm password', () => {
    const g = new FormGroup({ password: new FormControl('secure123'), confirm: new FormControl('secure12', matches('password')) });
    g.controls.confirm.updateValueAndValidity();
    expect(g.controls.confirm.errors).toEqual({ mismatch: true });
    g.controls.confirm.setValue('secure123');
    expect(g.controls.confirm.errors).toBeNull();
  });
});
