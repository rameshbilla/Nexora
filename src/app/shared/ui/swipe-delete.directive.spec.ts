import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwipeDeleteDirective } from './swipe-delete.directive';

@Component({
  imports: [SwipeDeleteDirective],
  template: `<div nxSwipeDelete (swipeDelete)="deleted = deleted + 1" style="width: 300px"><a href="#" (click)="opened = opened + 1">Row</a></div>`,
})
class HostComponent {
  deleted = 0;
  opened = 0;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ev = (type: string, x: number, y = 0) => new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, pointerType: 'touch' });

describe('SwipeDeleteDirective', () => {
  function setup() {
    const f = TestBed.createComponent(HostComponent);
    f.detectChanges();
    const host = f.nativeElement.querySelector('[nxSwipeDelete]') as HTMLElement;
    Object.defineProperty(host, 'offsetWidth', { value: 300 });
    return { f, host, link: host.querySelector('a') as HTMLAnchorElement };
  }

  it('deletes after a long swipe to the right, without opening the row', async () => {
    const { f, host, link } = setup();
    host.dispatchEvent(ev('pointerdown', 10));
    host.dispatchEvent(ev('pointermove', 60));
    host.dispatchEvent(ev('pointermove', 200));
    host.dispatchEvent(ev('pointerup', 200));
    link.click();
    await wait(400);
    expect(f.componentInstance.deleted).toBe(1);
    expect(f.componentInstance.opened).toBe(0);
  });

  it('springs back after a short swipe', async () => {
    const { f, host } = setup();
    host.dispatchEvent(ev('pointerdown', 10));
    host.dispatchEvent(ev('pointermove', 40));
    host.dispatchEvent(ev('pointermove', 60));
    host.dispatchEvent(ev('pointerup', 60));
    await wait(400);
    expect(f.componentInstance.deleted).toBe(0);
  });

  it('ignores left swipes and vertical scrolls, and a plain tap still opens the row', async () => {
    const { f, host, link } = setup();
    host.dispatchEvent(ev('pointerdown', 200));
    host.dispatchEvent(ev('pointermove', 20));
    host.dispatchEvent(ev('pointerup', 20));
    host.dispatchEvent(ev('pointerdown', 10, 0));
    host.dispatchEvent(ev('pointermove', 30, 200));
    host.dispatchEvent(ev('pointerup', 30, 200));
    await wait(400);
    link.click();
    expect(f.componentInstance.deleted).toBe(0);
    expect(f.componentInstance.opened).toBe(1);
  });
});
