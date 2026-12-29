import { TestBed } from '@angular/core/testing';
import { CountAnimatorService } from './count-animator.service';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// In its own file: only one CountAnimatorService may watch the page, as in the app.
describe('CountAnimatorService, nested rows', () => {
  it('ends on the real amount when a row is added together with its parent', async () => {
    // jsdom's frame time starts at another moment than performance.now().
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 16));
    TestBed.inject(CountAnimatorService).start();
    const list = document.createElement('div');
    document.body.append(list);
    const row = document.createElement('span');
    row.append('₹12,000');
    list.append(row);
    await wait(100);
    expect(row.textContent).not.toBe('₹12,000'); // still counting
    await wait(1100);
    expect(row.textContent).toBe('₹12,000');
    list.remove();
    vi.unstubAllGlobals();
  });
});
