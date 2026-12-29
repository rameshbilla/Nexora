import { TestBed } from '@angular/core/testing';
import { CountAnimatorService } from './count-animator.service';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('CountAnimatorService', () => {
  let box: HTMLElement;

  beforeEach(() => {
    TestBed.inject(CountAnimatorService).start();
    box = document.createElement('p');
    document.body.append(box);
  });
  afterEach(() => box.remove());

  it('never writes an amount back after it was hidden during the count', async () => {
    const text = document.createTextNode('₹1,61,778');
    box.append(text);
    await wait(120);
    expect(text.data).not.toBe('₹1,61,778'); // still counting
    text.data = '•••';
    for (let i = 0; i < 10; i++) {
      await wait(90);
      expect(text.data).toBe('•••');
    }
  });

  it('leaves short amounts alone', async () => {
    const el = document.createElement('nx-amount');
    el.textContent = '₹1.62L';
    box.append(el);
    await wait(60);
    expect(el.textContent).toBe('₹1.62L');
  });
});
