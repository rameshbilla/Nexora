import { ChangeDetectionStrategy, Component, effect, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import {
  preferredTranslateLanguage,
  savePreferredTranslateLanguage,
  TRANSLATE_LANGUAGES,
  translationAvailable,
  Translator,
} from '../../core/native/translate';

/** Translations done this session, so switching back and forth is instant. */
const cache = new Map<string, string>();

/**
 * "Translate" link under a message: translates the text on the phone into the chosen language
 * and shows it below the original. The chosen language is remembered for next time.
 */
@Component({
  selector: 'nx-translate',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tr">
      <div class="bar">
        @if (state() === 'done') {
          <button type="button" class="link" (click)="state.set('idle')">
            <ion-icon name="language-outline"></ion-icon> Show original only
          </button>
        } @else {
          <button type="button" class="link" (click)="run()" [disabled]="state() === 'loading'">
            <ion-icon name="language-outline"></ion-icon>
            {{ state() === 'loading' ? 'Translating…' : 'Translate' }}
          </button>
        }
        <label class="lang">
          <span class="sr">Translate to</span>
          <select
            [value]="target()"
            (change)="choose($any($event.target).value)"
            [disabled]="state() === 'loading'"
            aria-label="Translate to"
          >
            @for (l of languages; track l.code) {
              <option [value]="l.code" [selected]="l.code === target()">{{ l.label }}</option>
            }
          </select>
        </label>
      </div>
      @if (state() === 'loading' && firstUse()) {
        <p class="hint">
          Downloading this language once (about 30 MB). Later translations work offline.
        </p>
      }
      @if (state() === 'done') {
        <p class="out" [attr.lang]="target()">{{ result() }}</p>
        <p class="hint">
          Translated on your phone · may not be exact. Amounts and dates: check the original.
        </p>
      }
      @if (state() === 'error') {
        <p class="hint err">{{ error() }}</p>
      }
    </div>
  `,
  styles: `
    .tr {
      margin-top: 8px;
    }
    .bar {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: none;
      border: 0;
      padding: 4px 0;
      color: var(--nx-primary);
      font-weight: 600;
      font-size: 13.5px;
      cursor: pointer;
    }
    .link:disabled {
      opacity: 0.6;
    }
    .lang select {
      font: inherit;
      font-size: 13px;
      padding: 4px 8px;
      border-radius: 8px;
      border: 1px solid var(--nx-line);
      background: var(--nx-surface);
      color: inherit;
      max-width: 200px;
    }
    .out {
      margin: 8px 0 0;
      padding: 10px 12px;
      border-radius: 10px;
      background: var(--nx-primary-soft);
      line-height: 1.55;
      white-space: pre-wrap;
    }
    .hint {
      margin: 6px 0 0;
      font-size: 12px;
      color: var(--nx-muted);
    }
    .hint.err {
      color: var(--nx-danger);
    }
    .sr {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class TranslateComponent {
  /** The message text to translate. */
  readonly text = input.required<string>();
  readonly languages = TRANSLATE_LANGUAGES;
  readonly target = signal(preferredTranslateLanguage());
  readonly state = signal<'idle' | 'loading' | 'done' | 'error'>('idle');
  readonly result = signal('');
  readonly error = signal('');
  readonly firstUse = signal(false);

  constructor() {
    // A different message in the same view: start from the original again.
    effect(() => {
      this.text();
      this.state.set('idle');
    });
  }

  choose(code: string): void {
    this.target.set(code);
    savePreferredTranslateLanguage(code);
    if (this.state() === 'done' || this.state() === 'error') void this.run();
  }

  async run(): Promise<void> {
    const text = this.text().trim();
    const target = this.target();
    if (!text) return;
    if (!translationAvailable()) {
      this.error.set('Translation works in the Nexora Android app.');
      this.state.set('error');
      return;
    }
    const key = `${target}|${text}`;
    const hit = cache.get(key);
    if (hit !== undefined) {
      this.result.set(hit);
      this.state.set('done');
      return;
    }
    this.state.set('loading');
    this.firstUse.set(
      !(await Translator.isDownloaded({ language: target }).catch(() => ({ downloaded: false })))
        .downloaded,
    );
    try {
      const r = await Translator.translate({ text, target });
      if (r.same) {
        this.error.set('This message is already in that language.');
        this.state.set('error');
        return;
      }
      cache.set(key, r.text);
      this.result.set(r.text);
      this.state.set('done');
    } catch {
      this.error.set(
        this.firstUse()
          ? 'Could not download the language. Check your internet connection and try again.'
          : 'Could not translate this message. Please try again.',
      );
      this.state.set('error');
    }
  }
}
