import { Injectable, NgZone, inject } from '@angular/core';
import { amountTokens, frameText, shouldCount } from '../../shared/domain/count-anim';

const DURATION = 750;
/** Where amounts are left alone: inputs and editors, amounts that animate themselves, and short ones ("₹1.62L"). */
const SKIP = 'nx-count-up, nx-amount, input, textarea, select, option, [contenteditable], [data-no-count], script, style';

interface Run {
  /** The real text (what Angular wrote); shown again at the end. */
  target: string;
  frame: number;
}

/**
 * Every rupee amount in the app counts up when it appears and counts from the old to the new
 * figure when it changes, with no per-screen code: a MutationObserver finds text nodes holding
 * "₹…" and animates their text for ~0.75 s, ending on exactly what Angular rendered.
 * Off for "reduce motion".
 */
@Injectable({ providedIn: 'root' })
export class CountAnimatorService {
  private readonly zone = inject(NgZone);
  private readonly runs = new WeakMap<Text, Run>();
  /** Text this service wrote last, per node, so its own writes are not taken as changes. */
  private readonly written = new WeakMap<Text, string>();
  private started = false;

  start(): void {
    if (this.started || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.started = true;
    this.zone.runOutsideAngular(() => {
      const obs = new MutationObserver((list) => this.onMutations(list));
      obs.observe(document.body, { subtree: true, childList: true, characterData: true, characterDataOldValue: true });
    });
  }

  private onMutations(list: MutationRecord[]): void {
    for (const m of list) {
      if (m.type === 'characterData') {
        const node = m.target as Text;
        const text = node.data;
        if (this.written.get(node) === text) continue; // our own frame
        const run = this.runs.get(node);
        // Angular changed the figure: count from what was on screen to the new one.
        this.animate(node, text, run ? this.written.get(node) ?? m.oldValue ?? '' : m.oldValue ?? '');
      } else {
        m.addedNodes.forEach((n) => this.scan(n));
      }
    }
  }

  private scan(n: Node): void {
    if (n.nodeType === Node.TEXT_NODE) {
      this.animate(n as Text, (n as Text).data, '');
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE || (n as Element).closest(SKIP)) return;
    if (!(n as Element).textContent?.includes('₹')) return;
    const walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) this.animate(t as Text, (t as Text).data, '');
  }

  private animate(node: Text, target: string, previous: string): void {
    // Inserted together with its parent, or moved while counting: this is our own frame ("₹0"), not the amount.
    if (this.runs.has(node) && this.written.get(node) === target) return;
    // The text was replaced: a count still running must not write the old amount back ("•••" when hidden).
    const old = this.runs.get(node);
    if (old) cancelAnimationFrame(old.frame);
    this.runs.delete(node);
    if (!shouldCount(target)) return;
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIP)) return;
    const tokens = amountTokens(target);
    const before = amountTokens(previous);
    const from = before.length === tokens.length ? before.map((t) => t.value) : [];
    if (from.length && from.every((v, i) => v === tokens[i].value)) return; // same figures
    const run: Run = { target, frame: 0 };
    this.runs.set(node, run);
    const t0 = performance.now();
    const step = (now: number) => {
      // Angular replaced the text meanwhile: that write wins (it starts its own run).
      if (this.runs.get(node) !== run) return;
      const p = (now - t0) / DURATION;
      const text = frameText(target, tokens, p, from);
      this.written.set(node, text);
      if (node.data !== text) node.data = text;
      if (p < 1) run.frame = requestAnimationFrame(step);
      else this.runs.delete(node);
    };
    step(t0);
  }
}
