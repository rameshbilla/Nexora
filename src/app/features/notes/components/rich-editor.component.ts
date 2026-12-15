import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, effect, ElementRef, inject, input, output, signal, viewChild, ViewEncapsulation } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { listen, stopListening, voiceSupported } from '../../../core/native/speech';
import { DICTATION_HELP, dictationCommand, parseDictation } from '../../../shared/domain/dictation';
import { HIGHLIGHT_COLORS, normaliseLink, sanitizeNoteHtml, TEXT_COLORS } from '../../../shared/domain/notes';
import { NOTE_BODY_CSS, toggleCheckAt } from './note-styles';

type Panel = null | 'color' | 'highlight' | 'link';
type Block = 'p' | 'h1' | 'h2' | 'h3';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ESC[c]);

/**
 * Rich-text editor for notes: a `contenteditable` area with a formatting toolbar (bold, italic,
 * underline, strikethrough, headings, alignment, lists, checklists, text and highlight colours,
 * links, undo / redo). Uses the browser's editing commands, so it needs no extra library.
 * Pasted content goes through the same allow-list as saved notes.
 */
@Component({
  selector: 'nx-rich-editor',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="nx-rte">
      <div class="nx-rte-bar" role="toolbar" aria-label="Formatting" (mousedown)="keepFocus($event)">
        @if (voiceOk) {
          <button type="button" class="mic" [class.live]="dictating()" (click)="toggleVoice()" [attr.aria-label]="dictating() ? 'Stop dictation' : 'Dictate by voice'" [attr.aria-pressed]="dictating()"><ion-icon [name]="dictating() ? 'mic' : 'mic-outline'"></ion-icon></button>
          <span class="sep"></span>
        }
        <button type="button" (click)="exec('undo')" aria-label="Undo"><ion-icon name="arrow-undo-outline"></ion-icon></button>
        <button type="button" (click)="exec('redo')" aria-label="Redo"><ion-icon name="arrow-redo-outline"></ion-icon></button>
        <span class="sep"></span>
        <button type="button" [class.on]="state().bold" (click)="exec('bold')" aria-label="Bold" [attr.aria-pressed]="state().bold"><b>B</b></button>
        <button type="button" [class.on]="state().italic" (click)="exec('italic')" aria-label="Italic" [attr.aria-pressed]="state().italic"><i>I</i></button>
        <button type="button" [class.on]="state().underline" (click)="exec('underline')" aria-label="Underline" [attr.aria-pressed]="state().underline"><u>U</u></button>
        <button type="button" [class.on]="state().strike" (click)="exec('strikeThrough')" aria-label="Strikethrough" [attr.aria-pressed]="state().strike"><s>S</s></button>
        <span class="sep"></span>
        <button type="button" class="txt" [class.on]="state().block === 'h1'" (click)="heading('h1')" aria-label="Heading 1">H1</button>
        <button type="button" class="txt" [class.on]="state().block === 'h2'" (click)="heading('h2')" aria-label="Heading 2">H2</button>
        <button type="button" class="txt" [class.on]="state().block === 'h3'" (click)="heading('h3')" aria-label="Heading 3">H3</button>
        <span class="sep"></span>
        <button type="button" [class.on]="state().ul" (click)="exec('insertUnorderedList')" aria-label="Bullet list"><ion-icon name="list-outline"></ion-icon></button>
        <button type="button" [class.on]="state().ol" (click)="exec('insertOrderedList')" aria-label="Numbered list">
          <svg viewBox="0 0 24 24" aria-hidden="true"><text x="1" y="9" font-size="7" fill="currentColor">1</text><text x="1" y="20" font-size="7" fill="currentColor">2</text><path d="M9 6h13M9 17h13" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
        <button type="button" [class.on]="state().check" (click)="checklist()" aria-label="Checklist"><ion-icon name="checkbox-outline"></ion-icon></button>
        <span class="sep"></span>
        @for (a of aligns; track a.cmd) {
          <button type="button" [class.on]="state().align === a.key" (click)="exec(a.cmd)" [attr.aria-label]="a.label">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="a.path" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>
          </button>
        }
        <span class="sep"></span>
        <button type="button" [class.on]="panel() === 'color'" (click)="toggle('color')" aria-label="Text colour"><span class="a">A<i [style.background]="lastColor()"></i></span></button>
        <button type="button" [class.on]="panel() === 'highlight'" (click)="toggle('highlight')" aria-label="Highlight colour"><ion-icon name="color-fill-outline"></ion-icon></button>
        <button type="button" [class.on]="panel() === 'link'" (click)="toggle('link')" aria-label="Add link"><ion-icon name="link-outline"></ion-icon></button>
        <button type="button" (click)="exec('unlink')" aria-label="Remove link"><ion-icon name="unlink-outline"></ion-icon></button>
        <button type="button" class="txt" (click)="clearFormat()" aria-label="Clear formatting">T<sub>x</sub></button>
      </div>

      @if (dictating() || voiceMsg()) {
        <div class="nx-rte-voice" [class.err]="!dictating()" role="status" aria-live="polite" (mousedown)="keepFocus($event)">
          @if (dictating()) {
            <span class="dot" aria-hidden="true"></span>
            <span class="said">{{ heard() || 'Listening… speak now' }}</span>
            <button type="button" (click)="toggleVoice()">Stop</button>
          } @else {
            <span class="said">{{ voiceMsg() }}</span>
            <button type="button" (click)="voiceMsg.set(null)" aria-label="Dismiss">×</button>
          }
        </div>
        @if (dictating() && !heard()) { <p class="nx-rte-tip">Say {{ help.join(' · ') }}</p> }
      }

      @switch (panel()) {
        @case ('color') {
          <div class="nx-rte-panel" (mousedown)="keepFocus($event)">
            @for (c of textColors; track c) { <button type="button" class="sw" [style.background]="c" (click)="color(c)" [attr.aria-label]="'Text colour ' + c"></button> }
            <button type="button" class="sw none" (click)="color(null)" aria-label="Default text colour">×</button>
          </div>
        }
        @case ('highlight') {
          <div class="nx-rte-panel" (mousedown)="keepFocus($event)">
            @for (c of highlights; track c) { <button type="button" class="sw" [style.background]="c" (click)="highlight(c)" [attr.aria-label]="'Highlight ' + c"></button> }
            <button type="button" class="sw none" (click)="highlight(null)" aria-label="No highlight">×</button>
          </div>
        }
        @case ('link') {
          <form class="nx-rte-panel link" (submit)="$event.preventDefault(); applyLink()">
            <input #linkInput type="url" inputmode="url" placeholder="https://example.com" [value]="linkText()" (input)="linkText.set($any($event.target).value); linkErr.set(null)" aria-label="Link address" />
            <button type="submit" class="go">Add</button>
            @if (linkErr()) { <span class="err" role="alert">{{ linkErr() }}</span> }
          </form>
        }
      }

      <div
        #area
        class="nx-note-body nx-rte-area"
        contenteditable="true"
        role="textbox"
        aria-multiline="true"
        [attr.aria-label]="placeholder()"
        [attr.data-placeholder]="placeholder()"
        (input)="changedNow()"
        (paste)="paste($event)"
        (click)="click($event)"
        (keydown)="key($event)"
        (focus)="focused()"
      ></div>
    </div>
  `,
  styles: `
    ${NOTE_BODY_CSS}
    .nx-rte { display: flex; flex-direction: column; gap: 8px; }
    .nx-rte-bar { position: sticky; top: 0; z-index: 2; display: flex; gap: 2px; align-items: center; overflow-x: auto; scrollbar-width: none; padding: 6px; background: var(--nx-surface); border: 1px solid var(--nx-line); border-radius: 14px; box-shadow: var(--nx-shadow-card); }
    .nx-rte-bar::-webkit-scrollbar { display: none; }
    .nx-rte-bar button { flex: none; width: 36px; height: 36px; border: 0; border-radius: 10px; background: none; color: var(--nx-ink); display: grid; place-items: center; font: 600 15px var(--nx-font-body); cursor: pointer; }
    .nx-rte-bar button.txt { font-size: 13px; }
    .nx-rte-bar button ion-icon { font-size: 19px; }
    .nx-rte-bar button svg { width: 20px; height: 20px; }
    .nx-rte-bar button.on { background: var(--nx-primary-soft); color: var(--nx-primary); }
    .nx-rte-bar .sep { flex: none; width: 1px; height: 22px; background: var(--nx-line); margin: 0 3px; }
    .nx-rte-bar .a { position: relative; font-weight: 700; }
    .nx-rte-bar .a i { position: absolute; left: -2px; right: -2px; bottom: -3px; height: 3px; border-radius: 2px; }
    .nx-rte-panel { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 10px; background: var(--nx-surface); border: 1px solid var(--nx-line); border-radius: 14px; }
    .nx-rte-panel .sw { width: 30px; height: 30px; border-radius: 50%; border: 2px solid var(--nx-surface); box-shadow: 0 0 0 1px var(--nx-line); cursor: pointer; }
    .nx-rte-panel .sw.none { background: var(--nx-surface-2); color: var(--nx-muted); font-size: 16px; }
    .nx-rte-panel.link input { flex: 1; min-width: 0; font: 400 14px var(--nx-font-body); color: var(--nx-ink); background: var(--nx-bg); border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 8px 10px; outline: none; }
    .nx-rte-panel.link input:focus { border-color: var(--nx-primary); }
    .nx-rte-panel .go { border: 0; border-radius: 999px; background: var(--nx-primary); color: var(--nx-primary-contrast); font: 600 13px var(--nx-font-body); padding: 8px 16px; cursor: pointer; }
    .nx-rte-panel .err { flex-basis: 100%; color: var(--nx-danger); font-size: 12px; }
    .nx-rte-bar button.mic { color: var(--nx-primary); }
    .nx-rte-bar button.mic.live { background: var(--nx-danger); color: #fff; animation: nx-rte-pulse 1.2s infinite; }
    @keyframes nx-rte-pulse { 50% { box-shadow: 0 0 0 6px color-mix(in srgb, var(--nx-danger) 25%, transparent); } }
    .nx-rte-voice { display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 12px; background: var(--nx-primary-soft); color: var(--nx-ink); border-radius: 14px; font-size: 13.5px; }
    .nx-rte-voice.err { background: var(--nx-surface-2); color: var(--nx-muted); }
    .nx-rte-voice .dot { flex: none; width: 10px; height: 10px; border-radius: 50%; background: var(--nx-danger); animation: nx-rte-blink 1s infinite; }
    @keyframes nx-rte-blink { 50% { opacity: .3; } }
    .nx-rte-voice .said { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .nx-rte-voice button { flex: none; border: 0; border-radius: 999px; background: var(--nx-surface); color: var(--nx-ink); font: 600 12.5px var(--nx-font-body); padding: 6px 12px; cursor: pointer; }
    .nx-rte-tip { margin: -2px 4px 0; font-size: 11.5px; color: var(--nx-muted); }
    @media (prefers-reduced-motion: reduce) { .nx-rte-bar button.mic.live, .nx-rte-voice .dot { animation: none; } }
    .nx-rte-area { min-height: 45vh; outline: none; padding: 4px 2px 80px; }
    .nx-rte-area:empty::before { content: attr(data-placeholder); color: var(--nx-muted); pointer-events: none; }
  `,
})
export class RichEditorComponent {
  /** HTML shown when the editor opens, or when the note is replaced (e.g. a restored copy). */
  readonly value = input('');
  readonly placeholder = input('Start writing…');
  readonly changed = output<string>();

  private readonly areaRef = viewChild<ElementRef<HTMLDivElement>>('area');
  private readonly linkInput = viewChild<ElementRef<HTMLInputElement>>('linkInput');

  readonly textColors = TEXT_COLORS;
  readonly highlights = HIGHLIGHT_COLORS;
  readonly aligns = [
    { key: 'left', cmd: 'justifyLeft', label: 'Align left', path: 'M3 6h18M3 10h12M3 14h18M3 18h12' },
    { key: 'center', cmd: 'justifyCenter', label: 'Align centre', path: 'M3 6h18M6 10h12M3 14h18M6 18h12' },
    { key: 'right', cmd: 'justifyRight', label: 'Align right', path: 'M3 6h18M9 10h12M3 14h18M9 18h12' },
    { key: 'justify', cmd: 'justifyFull', label: 'Justify', path: 'M3 6h18M3 10h18M3 14h18M3 18h18' },
  ];

  readonly voiceOk = voiceSupported();
  readonly help = DICTATION_HELP;
  readonly dictating = signal(false);
  readonly heard = signal('');
  readonly voiceMsg = signal<string | null>(null);

  readonly panel = signal<Panel>(null);
  readonly linkText = signal('');
  readonly linkErr = signal<string | null>(null);
  readonly lastColor = signal(TEXT_COLORS[0]);
  readonly state = signal({ bold: false, italic: false, underline: false, strike: false, ul: false, ol: false, check: false, block: 'p' as Block | string, align: 'left' });

  /** The last selection inside the editor, restored before each command (toolbar taps can move it). */
  private range: Range | null = null;
  /** The HTML this editor last reported, so a parent echoing it back does not reset the caret. */
  private current = '';

  constructor() {
    effect(() => {
      const v = this.value();
      const el = this.areaRef()?.nativeElement;
      if (!el || v === this.current) return;
      this.current = v;
      el.innerHTML = sanitizeNoteHtml(v);
    });
    const onSel = () => this.trackSelection();
    afterNextRender(() => document.addEventListener('selectionchange', onSel));
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('selectionchange', onSel);
      if (this.dictating()) {
        this.dictating.set(false);
        void stopListening();
      }
    });
  }

  /** The editable element (always present once the view exists). */
  private area(): ElementRef<HTMLDivElement> {
    return this.areaRef()!;
  }

  /** Current HTML (unsanitised; the service cleans it before saving). */
  html(): string {
    return this.area().nativeElement.innerHTML;
  }

  focus(): void {
    this.area().nativeElement.focus();
  }

  keepFocus(ev: MouseEvent): void {
    // Keep the caret in the text while tapping toolbar buttons (but let the link box take focus).
    if (!(ev.target instanceof HTMLInputElement)) ev.preventDefault();
  }

  focused(): void {
    document.execCommand('defaultParagraphSeparator', false, 'p');
  }

  changedNow(): void {
    const el = this.area().nativeElement;
    // A cleared editor can keep a stray <br>; treat it as empty so the placeholder returns.
    if (el.innerHTML === '<br>' || el.innerHTML === '<p><br></p>') el.innerHTML = '';
    this.current = el.innerHTML;
    this.changed.emit(this.current);
  }

  private trackSelection(): void {
    const sel = document.getSelection();
    const el = this.areaRef()?.nativeElement;
    if (!sel?.rangeCount || !el || !el.contains(sel.anchorNode)) return;
    this.range = sel.getRangeAt(0).cloneRange();
    const q = (c: string) => {
      try {
        return document.queryCommandState(c);
      } catch {
        return false;
      }
    };
    const list = this.listAtCaret();
    const block = (this.blockAtCaret()?.tagName ?? 'P').toLowerCase();
    const alignEl = this.blockAtCaret();
    const align = alignEl ? getComputedStyle(alignEl).textAlign.replace('start', 'left').replace('end', 'right') : 'left';
    this.state.set({
      bold: q('bold'),
      italic: q('italic'),
      underline: q('underline'),
      strike: q('strikeThrough'),
      ul: list?.tagName === 'UL' && !list.hasAttribute('data-check'),
      ol: list?.tagName === 'OL',
      check: !!list?.hasAttribute('data-check'),
      block,
      align,
    });
  }

  private restore(): void {
    const el = this.area().nativeElement;
    el.focus();
    const sel = document.getSelection();
    if (this.range && sel && el.contains(this.range.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(this.range);
    }
  }

  private nodeAtCaret(): HTMLElement | null {
    const n = document.getSelection()?.anchorNode ?? null;
    const el = n?.nodeType === Node.TEXT_NODE ? n.parentElement : (n as HTMLElement | null);
    return el && this.area().nativeElement.contains(el) ? el : null;
  }

  private listAtCaret(): HTMLElement | null {
    const l = this.nodeAtCaret()?.closest('ul,ol') as HTMLElement | null;
    return l && this.area().nativeElement.contains(l) ? l : null;
  }

  private blockAtCaret(): HTMLElement | null {
    const b = this.nodeAtCaret()?.closest('p,h1,h2,h3,li,div,blockquote') as HTMLElement | null;
    return b && b !== this.area().nativeElement && this.area().nativeElement.contains(b) ? b : null;
  }

  exec(cmd: string, value?: string): void {
    this.restore();
    document.execCommand('styleWithCSS', false, 'true');
    if (cmd === 'undo' || cmd === 'redo') document.execCommand(cmd, false);
    else this.keepCaret(() => document.execCommand(cmd, false, value));
    this.changedNow();
    this.trackSelection();
  }

  /**
   * Runs an editing command and puts a collapsed caret back where it was: Chrome moves it to the
   * start of the line after list commands, so the next words would land in front.
   */
  private keepCaret(run: () => void): void {
    const s = document.getSelection();
    const at = s?.isCollapsed && s.anchorNode ? this.lineOffset(s.anchorNode, s.anchorOffset) : null;
    run();
    // The command rebuilt the line: find it again by the caret Chrome left in it.
    const line = this.blockAtCaret();
    this.unwrapLists();
    if (at !== null && line?.isConnected) this.placeCaret(line, at);
  }

  private isBlockNode(n: Node): boolean {
    return n.nodeType === Node.ELEMENT_NODE && /^(P|DIV|H1|H2|H3|LI|UL|OL|BLOCKQUOTE)$/.test((n as Element).tagName);
  }

  /** Characters from the start of the caret's line (block or <br>) to the caret. */
  private lineOffset(node: Node, offset: number): number {
    const area = this.area().nativeElement;
    let total = node.nodeType === Node.TEXT_NODE ? offset : Array.from(node.childNodes).slice(0, offset).reduce((n, c) => n + (c.textContent?.length ?? 0), 0);
    let cur: Node | null = node;
    while (cur && cur !== area) {
      for (let sib = cur.previousSibling; sib; sib = sib.previousSibling) {
        if (this.isBlockNode(sib) || sib.nodeName === 'BR') return total;
        total += sib.textContent?.length ?? 0;
      }
      cur = cur.parentNode;
      if (cur && this.isBlockNode(cur)) return total;
    }
    return total;
  }

  private placeCaret(block: HTMLElement, offset: number): void {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let left = offset;
    let last: Text | null = null;
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      if (left <= n.length) return void document.getSelection()?.setBaseAndExtent(n, left, n, left);
      left -= n.length;
      last = n;
    }
    // An empty line (just <br>) has no text: put the caret at its start.
    if (last) document.getSelection()?.setBaseAndExtent(last, last.length, last, last.length);
    else document.getSelection()?.setBaseAndExtent(block, 0, block, 0);
  }

  /** Chrome can put a new list inside a paragraph or div (<p><ul>): lift it out. */
  private unwrapLists(): void {
    for (const p of Array.from(this.area().nativeElement.querySelectorAll('p, div'))) {
      const only = p.firstElementChild;
      if (p.children.length === 1 && only && (only.tagName === 'UL' || only.tagName === 'OL') && p.textContent === only.textContent) p.replaceWith(only);
    }
  }

  heading(tag: Block): void {
    this.exec('formatBlock', this.state().block === tag ? '<p>' : `<${tag}>`);
  }

  /** Turns the current list (or line) into a checklist, or a checklist back into lines. */
  checklist(): void {
    this.restore();
    this.keepCaret(() => {
      const list = this.listAtCaret();
      if (list?.hasAttribute('data-check')) {
        document.execCommand('insertUnorderedList');
      } else if (list?.tagName === 'UL') {
        list.setAttribute('data-check', '1');
      } else {
        document.execCommand('insertUnorderedList');
        this.listAtCaret()?.setAttribute('data-check', '1');
      }
    });
    this.changedNow();
    this.trackSelection();
  }

  toggle(p: Exclude<Panel, null>): void {
    if (this.panel() === p) {
      this.panel.set(null);
      return;
    }
    this.panel.set(p);
    if (p === 'link') {
      const a = this.nodeAtCaret()?.closest('a');
      this.linkText.set(a?.getAttribute('href') ?? '');
      this.linkErr.set(null);
      setTimeout(() => this.linkInput()?.nativeElement.focus(), 0);
    }
  }

  color(c: string | null): void {
    if (c) this.lastColor.set(c);
    this.exec('foreColor', c ?? getComputedStyle(this.area().nativeElement).color);
    this.panel.set(null);
  }

  highlight(c: string | null): void {
    this.exec('hiliteColor', c ?? 'transparent');
    this.panel.set(null);
  }

  applyLink(): void {
    const url = normaliseLink(this.linkText());
    if (!url) {
      this.linkErr.set('Enter a web address (https://…), an email address or a phone link.');
      return;
    }
    this.restore();
    const sel = document.getSelection();
    if (!sel || sel.isCollapsed) document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(url.replace(/^(mailto:|tel:)/, ''))}</a>&nbsp;`);
    else document.execCommand('createLink', false, url);
    this.panel.set(null);
    this.linkText.set('');
    this.changedNow();
  }

  clearFormat(): void {
    this.exec('removeFormat');
    if (this.state().block !== 'p' && this.state().block !== 'li') this.exec('formatBlock', '<p>');
  }

  paste(ev: ClipboardEvent): void {
    const data = ev.clipboardData;
    if (!data) return;
    ev.preventDefault();
    const html = data.getData('text/html');
    if (html) document.execCommand('insertHTML', false, sanitizeNoteHtml(html));
    else document.execCommand('insertText', false, data.getData('text/plain'));
    this.changedNow();
  }

  click(ev: MouseEvent): void {
    if (toggleCheckAt(ev, this.area().nativeElement)) this.changedNow();
  }

  /** Mic tap: keep dictating (one phrase after another) until Stop, a pause, or "stop listening". */
  async toggleVoice(): Promise<void> {
    if (this.dictating()) {
      this.dictating.set(false);
      await stopListening();
      return;
    }
    this.voiceMsg.set(null);
    this.panel.set(null);
    this.dictating.set(true);
    let phrases = 0;
    while (this.dictating()) {
      this.heard.set('');
      const res = await listen({ partial: (t) => this.heard.set(t), state: () => undefined });
      this.heard.set('');
      if (res.ok) {
        phrases++;
        if (this.applySpoken(res.alternatives[0]) === 'stop') break;
        continue;
      }
      // Silence after some dictation just ends it; other failures say why.
      if (!(res.reason === 'no-speech' && phrases > 0) && this.dictating()) {
        this.voiceMsg.set(
          {
            denied: 'Allow microphone access to dictate notes.',
            unavailable: 'Voice typing is not available on this device.',
            'no-speech': "Didn't catch that. Tap the mic and try again.",
            error: 'Voice typing stopped. Tap the mic to try again.',
          }[res.reason],
        );
      }
      break;
    }
    this.dictating.set(false);
  }

  /** Types one recognised phrase at the caret, or runs it when it is a command. */
  private applySpoken(spoken: string): 'stop' | 'ok' {
    const cmd = dictationCommand(spoken);
    if (cmd === 'stop') return 'stop';
    if (cmd === 'bullets') this.exec('insertUnorderedList');
    else if (cmd === 'numbers') this.exec('insertOrderedList');
    else if (cmd === 'checklist') this.checklist();
    else if (cmd === 'heading') this.heading('h2');
    else if (cmd === 'undo') this.exec('undo');
    else {
      this.restore();
      // Never tapped into the text yet: dictate at the end of the note.
      const el = this.area().nativeElement;
      const sel = document.getSelection();
      if (sel && (!this.range || !el.contains(this.range.startContainer))) {
        sel.selectAllChildren(el);
        sel.collapseToEnd();
      }
      this.focused();
      for (const op of parseDictation(spoken, this.textBeforeCaret())) {
        if (op.kind === 'text') document.execCommand('insertText', false, op.text);
        else {
          document.execCommand('insertParagraph');
          // A new checklist line starts unticked.
          this.nodeAtCaret()?.closest('li')?.removeAttribute('data-done');
        }
      }
      this.changedNow();
      this.trackSelection();
    }
    return 'ok';
  }

  /** Text on the caret's line before the caret (for spacing and capitals). */
  private textBeforeCaret(): string {
    const sel = document.getSelection();
    if (!sel?.rangeCount) return '';
    const r = sel.getRangeAt(0);
    const line = this.blockAtCaret() ?? this.area().nativeElement;
    const before = document.createRange();
    before.setStart(line, 0);
    before.setEnd(r.startContainer, r.startOffset);
    return before.toString().split('\n').pop() ?? '';
  }

  key(ev: KeyboardEvent): void {
    if (ev.key === 'Enter') {
      // A new checklist line copies the previous line's tick: start it unticked.
      setTimeout(() => {
        const li = this.nodeAtCaret()?.closest('li');
        if (li?.parentElement?.hasAttribute('data-check') && li.getAttribute('data-done') === '1' && !li.textContent?.trim()) {
          li.removeAttribute('data-done');
          this.changedNow();
        }
      }, 0);
    }
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      this.toggle('link');
    }
  }
}
