import { TestBed } from '@angular/core/testing';
import { AmountComponent } from './amount.component';

describe('AmountComponent', () => {
  const make = (value: number | null, extra: Record<string, unknown> = {}) => {
    const f = TestBed.createComponent(AmountComponent);
    f.componentRef.setInput('value', value);
    for (const [k, v] of Object.entries(extra)) f.componentRef.setInput(k, v);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const tap = () => {
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      f.detectChanges();
      return ev.defaultPrevented;
    };
    return { f, el, tap, text: () => el.textContent!.trim() };
  };

  it('shows the complete amount on tap, without opening the card, then shortens it again', () => {
    const a = make(1_61_778_50);
    expect(a.text()).toBe('₹1.62L');
    expect(a.el.title).toBe('₹1,61,778.50');
    expect(a.tap()).toBe(true);
    expect(a.text()).toBe('₹1,61,778.50');
    a.tap();
    expect(a.text()).toBe('₹1.62L');
  });

  it('lets the tap through when nothing was shortened', () => {
    const a = make(17_017_00);
    expect(a.text()).toBe('₹17,017');
    expect(a.tap()).toBe(false);
  });

  it('never reveals a hidden amount', () => {
    const a = make(1_61_778_00, { hidden: true });
    expect(a.text()).toBe('•••');
    expect(a.el.title).toBe('');
    expect(a.tap()).toBe(false);
    expect(a.text()).toBe('•••');
    a.f.componentRef.setInput('hidden', false);
    a.f.detectChanges();
    a.tap();
    a.f.componentRef.setInput('hidden', true);
    a.f.detectChanges();
    expect(a.text()).toBe('•••');
    expect(make(null).text()).toBe('—');
  });
});
