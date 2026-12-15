import { NoteColor } from '../../../shared/models/domain';

/** Card / page background for a note colour (theme tokens, so dark mode works). */
export function noteBg(c: NoteColor): string {
  return c === 'default' ? 'var(--nx-surface)' : `var(--nx-tile-${c}-bg)`;
}

/** Accent (dot, border) for a note colour. */
export function noteAccent(c: NoteColor): string {
  return c === 'default' ? 'var(--nx-line)' : `var(--nx-tile-${c})`;
}

const CHECK_SVG = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3 8.5l3 3 7-7' fill='none' stroke='white' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`;

/**
 * Styles for note HTML (editor and preview). Note HTML is inserted at run time, so these rules
 * are global but scoped under `.nx-note-body`.
 */
export const NOTE_BODY_CSS = `
  .nx-note-body { font: 400 15.5px/1.6 var(--nx-font-body); color: var(--nx-ink); overflow-wrap: anywhere; }
  .nx-note-body h1 { font: 600 24px/1.3 var(--nx-font-display); margin: 14px 0 6px; }
  .nx-note-body h2 { font: 600 20px/1.3 var(--nx-font-display); margin: 12px 0 6px; }
  .nx-note-body h3 { font: 600 17px/1.35 var(--nx-font-display); margin: 10px 0 4px; }
  .nx-note-body > :first-child { margin-top: 0; }
  .nx-note-body p { margin: 0 0 6px; }
  .nx-note-body div { margin: 0; }
  .nx-note-body ul, .nx-note-body ol { margin: 4px 0 8px; padding-left: 24px; }
  .nx-note-body li { margin: 2px 0; }
  .nx-note-body a { color: var(--nx-primary); text-decoration: underline; }
  .nx-note-body blockquote { border-left: 3px solid var(--nx-line); margin: 6px 0; padding: 2px 12px; color: var(--nx-muted); }
  .nx-note-body [style*="background-color"] { color: #17153a; border-radius: 3px; padding: 0 2px; }
  .nx-note-body ul[data-check] { list-style: none; padding-left: 2px; }
  .nx-note-body ul[data-check] > li { position: relative; padding-left: 30px; min-height: 24px; }
  .nx-note-body ul[data-check] > li::before { content: ''; position: absolute; left: 0; top: 3px; width: 19px; height: 19px; border: 2px solid var(--nx-primary); border-radius: 6px; box-sizing: border-box; cursor: pointer; }
  .nx-note-body ul[data-check] > li[data-done="1"] { color: var(--nx-muted); text-decoration: line-through; }
  .nx-note-body ul[data-check] > li[data-done="1"]::before { background: var(--nx-primary) ${CHECK_SVG} center / 13px no-repeat; }
`;

/** Toggles a checklist item when its box (the first 30 px of the line) was tapped. */
export function toggleCheckAt(ev: MouseEvent, root: HTMLElement): boolean {
  const li = (ev.target as HTMLElement | null)?.closest?.('li');
  if (!li || !root.contains(li) || !li.parentElement?.hasAttribute('data-check')) return false;
  const box = li.getBoundingClientRect();
  if (ev.clientX - box.left > 30) return false;
  if (li.getAttribute('data-done') === '1') li.removeAttribute('data-done');
  else li.setAttribute('data-done', '1');
  ev.preventDefault();
  return true;
}
