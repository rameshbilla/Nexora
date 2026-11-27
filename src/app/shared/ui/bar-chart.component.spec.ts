import { TestBed } from '@angular/core/testing';
import { BarChartComponent } from './bar-chart.component';

describe('BarChartComponent', () => {
  it('renders one pair of bars per bucket with an accessible summary', async () => {
    const fixture = TestBed.createComponent(BarChartComponent);
    fixture.componentRef.setInput('bars', [
      { day: 1, income: 75_000_00, expense: 0 },
      { day: 3, income: 0, expense: 2_499_00 },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.pair').length).toBe(2);
    expect(el.querySelector('.chart')!.getAttribute('aria-label')).toContain('₹75,000');
    const firstIncome = el.querySelector('.pair .in') as HTMLElement;
    expect(firstIncome.style.height).toBe('100%');
  });
});
