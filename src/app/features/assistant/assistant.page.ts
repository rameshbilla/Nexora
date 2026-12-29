import { AfterViewChecked, ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, OnDestroy, signal, viewChild } from '@angular/core';
import { listen, stopListening, VoiceLang, voiceSupported } from '../../core/native/speech';
import { speak, stopSpeaking, ttsSupported } from '../../core/native/tts';
import { ChatTurn } from '../../shared/models/assistant';
import { RouterLink } from '@angular/router';
import { IonContent, IonFooter, IonIcon } from '@ionic/angular';
import { SettingsService } from '../../core/settings/settings.service';
import { copySensitive } from '../../core/security/card-vault.service';
import { PasswordVaultService } from '../../core/security/password-vault.service';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { InrPipe } from '../../shared/ui/pipes';
import { AssistantService, MAX_QUESTION_LENGTH } from './assistant.service';

const STARTERS = [
  'How much did I pay for internet bills in the last 6 months?',
  'My credit cards',
  'Who owes whom in my trip?',
  'Latest OTP',
  'My saved passwords',
  'How much EMI did I pay this year?',
  'How much did I send to Susmitha this month?',
  'Messages about Netflix',
  'Category-wise spending this month',
  'How much did I spend on Swiggy this year?',
  'What are my pending bills?',
  'Which EMI is due next?',
  'Upcoming birthdays',
  "What's on this week?",
  'Who owes me money?',
  'When is my next chit payment?',
];

const MEDICINE_STARTERS = [
  'జ్వరం కోసం మందుల వివరాలు చూపించు',
  'Headache medicines in my saved records',
  'Show medicines restricted for children',
  'Which medicines require a prescription?',
  'Show medicines containing Paracetamol',
  'నా Medicine Cabinet లో Expired Medicines చూపించు',
  'Show possible medicine interactions',
];

@Component({
  selector: 'nx-assistant',
  imports: [IonContent, IonFooter, IonIcon, RouterLink, BackHeaderComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content #content>
      <nx-back-header [title]="med() ? 'Medicine Assistant' : 'AI Financial Assistant'" [fallback]="med() ? '/medicines' : '/tabs/home'">
        <button class="nx-icon-btn" type="button" (click)="svc.clear(topic())" aria-label="Clear chat"><ion-icon name="ellipsis-vertical"></ion-icon></button>
      </nx-back-header>

      <main class="chat" aria-live="polite">
        @if (med()) {
          <div class="nx-banner info"><ion-icon name="lock-closed-outline"></ion-icon><span>Searches your saved medicines on this phone only. It cannot diagnose, prescribe or give doses. In an emergency call 112.</span></div>
        } @else if (aiOff()) {
          <div class="nx-banner warn"><ion-icon name="information-circle-outline"></ion-icon><span>AI processing is off in Privacy settings. Answers are worked out on this phone only.</span></div>
        }
        @if (turns().length === 0) {
          <div class="intro">
            <span class="bot big" aria-hidden="true"><ion-icon [name]="med() ? 'medkit-outline' : 'sparkles'"></ion-icon></span>
            <h2>{{ med() ? 'Ask about your medicines' : 'Ask about your money' }}</h2>
            <p class="nx-muted">@if (med()) { Ask in English or తెలుగు. Answers come only from the records you saved, with their warnings and source. } @else { Ask about any bill, payee, category or period. Answers are calculated exactly from your transactions and messages. The assistant can't make payments. }</p>
            <div class="starters">
              @for (s of starters(); track s) { <button type="button" (click)="ask(s)">{{ s }}</button> }
            </div>
          </div>
        }

        @for (t of turns(); track t.id) {
          @if (t.role === 'user') {
            <div class="bubble user">{{ t.text }}</div>
          } @else {
            <div class="row">
              <span class="bot" aria-hidden="true"><ion-icon name="happy-outline"></ion-icon></span>
              <div class="bubble ai" [class.alert]="t.reply?.alert">
                @if (t.error) {
                  <span class="nx-due">{{ t.error }}</span>
                } @else if (t.reply; as r) {
                  <p>{{ r.answer }}</p>
                  @if (r.items.length) {
                    <ul>
                      @for (i of r.items; track $index) {
                        <li>
                          @if (i.secretId; as sid) {
                            <ion-icon name="key-outline" aria-hidden="true"></ion-icon>
                            <span class="secret">
                              <b>{{ i.label }}</b><span class="nx-muted">{{ i.detail }}</span>
                              @if (revealed()[sid] !== undefined) { <code>{{ revealed()[sid] }}</code> }
                              <span class="pwacts">
                                <button type="button" (click)="reveal(sid, i.label)">{{ revealed()[sid] !== undefined ? 'Hide' : 'Show' }}</button>
                                <button type="button" (click)="copyPw(sid, i.label)">Copy</button>
                              </span>
                            </span>
                          } @else if (i.link) {
                            <a class="item" [routerLink]="i.link">
                              <ion-icon [name]="i.warnings ? 'medkit-outline' : 'checkmark-circle'" [style.color]="i.warnings ? 'var(--nx-muted)' : null" aria-hidden="true"></ion-icon>
                              <span><b>{{ i.label }}@if (i.amount !== null) { – {{ i.amount | inr }} }</b>@if (i.warnings || i.source) {
                                <span class="nx-muted lines">{{ i.detail }}</span>
                                @if (i.warnings?.length) { <span class="tags">@for (w of i.warnings; track w) { <em>{{ w }}</em> }</span> }
                                @if (i.source) { <small>{{ i.source }}</small> }
                                @if (i.missing) { <small>{{ i.missing }}</small> }
                              } @else { <span class="nx-muted">({{ i.detail }})</span> }</span>
                              <ion-icon name="chevron-forward" class="go" aria-hidden="true"></ion-icon>
                            </a>
                          } @else {
                            <ion-icon name="checkmark-circle" aria-hidden="true"></ion-icon>
                            <span><b>{{ i.label }}@if (i.amount !== null) { – {{ i.amount | inr }} }</b><span class="nx-muted">({{ i.detail }})</span></span>
                          }
                        </li>
                      }
                    </ul>
                  }
                  @if (r.total !== null) { <p class="total">{{ r.totalLabel }}: {{ r.total | inr }}</p> }
                  @if (r.alert) { <a class="call" [href]="'tel:' + callNumber(r.answer)"><ion-icon name="call-outline"></ion-icon> Call {{ callNumber(r.answer) }}</a> }
                  @if (r.notice) { <p class="notice">{{ r.notice }}</p> }
                }
                @if (ttsOk) {
                  <button type="button" class="speak" (click)="toggleSpeak(t)" [attr.aria-label]="speakingId() === t.id ? 'Stop reading' : 'Read this answer aloud'">
                    <ion-icon [name]="speakingId() === t.id ? 'stop-circle-outline' : 'volume-high-outline'"></ion-icon>{{ speakingId() === t.id ? 'Stop' : 'Listen' }}
                  </button>
                }
              </div>
            </div>
          }
        }
        @if (svc.busy()) {
          <div class="row"><span class="bot" aria-hidden="true"><ion-icon name="happy-outline"></ion-icon></span><div class="bubble ai typing" aria-label="Thinking"><i></i><i></i><i></i></div></div>
        }
      </main>
    </ion-content>

    <ion-footer class="ion-no-border">
      <div class="composer">
        <div class="nx-chips">
          @for (s of chips(); track s) { <button type="button" (click)="ask(s)" [disabled]="svc.busy()">{{ s }}</button> }
        </div>
        <form class="send" (submit)="$event.preventDefault(); ask(draft())">
          <input type="text" [placeholder]="listening() ? 'Listening… ask your question' : 'Ask anything...'" [class.live]="listening()" [value]="draft()" (input)="draft.set($any($event.target).value)" [attr.maxlength]="max" aria-label="Ask the assistant" />
          @if (voiceOk && med()) {
            <button type="button" class="mic lang" (click)="toggleLang()" [attr.aria-label]="voiceLang() === 'te-IN' ? 'Voice language: Telugu. Tap for English' : 'Voice language: English. Tap for Telugu'">{{ voiceLang() === 'te-IN' ? 'తె' : 'EN' }}</button>
          }
          @if (voiceOk) {
            <button type="button" class="mic" [class.on]="listening()" (click)="toggleVoice()" [disabled]="svc.busy() && !listening()" [attr.aria-label]="listening() ? 'Stop listening' : 'Ask by voice'" [attr.aria-pressed]="listening()">
              <ion-icon [name]="listening() ? 'mic' : 'mic-outline'"></ion-icon>
            </button>
          }
          <button type="submit" [disabled]="!draft().trim() || svc.busy() || listening()" aria-label="Send"><ion-icon name="send"></ion-icon></button>
        </form>
      </div>
    </ion-footer>
  `,
  styles: `
    .chat { padding: 8px 16px 24px; display: flex; flex-direction: column; gap: 14px; }
    .intro { text-align: center; padding: 24px 8px; display: flex; flex-direction: column; align-items: center; gap: 8px; }
    .intro h2 { font-family: var(--nx-font-display); font-size: 18px; margin: 6px 0 0; }
    .intro p { margin: 0; font-size: 13.5px; }
    .starters { display: flex; flex-direction: column; gap: 8px; width: 100%; margin-top: 10px; }
    .starters button { background: var(--nx-surface); border: 1px solid var(--nx-line); border-radius: 14px; padding: 12px 14px; text-align: left; font: 500 14px var(--nx-font-body); color: var(--nx-ink); cursor: pointer; }
    .bubble { max-width: 82%; border-radius: 18px; padding: 12px 14px; font-size: 14px; line-height: 1.45; }
    .user { align-self: flex-end; background: var(--nx-primary); color: var(--nx-primary-contrast); border-bottom-right-radius: 6px; box-shadow: 0 8px 18px rgba(91,63,228,.25); }
    .row { display: flex; gap: 8px; align-items: flex-start; }
    .bot { width: 34px; height: 34px; border-radius: 50%; background: var(--nx-primary-soft); color: var(--nx-primary); display: grid; place-items: center; font-size: 20px; flex: none; }
    .bot.big { width: 64px; height: 64px; font-size: 32px; background: var(--nx-hero-gradient); color: #fff; }
    .ai { background: var(--nx-surface); box-shadow: var(--nx-shadow-card); border-top-left-radius: 6px; }
    .ai p { margin: 0; }
    .ai ul { list-style: none; padding: 0; margin: 10px 0 0; display: flex; flex-direction: column; gap: 10px; }
    .ai li { display: flex; gap: 8px; }
    .ai li ion-icon { color: var(--nx-success); font-size: 18px; flex: none; margin-top: 1px; }
    .ai li span { display: flex; flex-direction: column; }
    .ai li .item { display: flex; gap: 8px; width: 100%; color: inherit; text-decoration: none; border-radius: 10px; padding: 2px 0; }
    .ai li .item span { flex: 1; }
    .ai li .go { color: var(--nx-muted); margin-top: 2px; }
    .ai li .nx-muted { font-size: 12.5px; }
    .ai li .secret { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .ai li code { font: 500 14px ui-monospace, monospace; color: var(--nx-ink); background: var(--nx-primary-soft); border-radius: 6px; padding: 2px 6px; margin-top: 4px; align-self: flex-start; }
    .pwacts { display: flex !important; flex-direction: row !important; gap: 8px; margin-top: 6px; }
    .pwacts button { background: none; border: 1px solid var(--nx-line); border-radius: 999px; padding: 4px 12px; color: var(--nx-primary); font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .speak { display: inline-flex; align-items: center; gap: 4px; margin-top: 10px; background: none; border: 1px solid var(--nx-line); border-radius: 999px; padding: 4px 12px; color: var(--nx-primary); font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .speak ion-icon { font-size: 16px; }
    .ai .lines { white-space: pre-line; overflow-wrap: anywhere; }
    .ai li small { font-size: 11.5px; color: var(--nx-muted); margin-top: 2px; }
    .ai li .tags { flex-direction: row; flex-wrap: wrap; gap: 4px; margin: 4px 0 2px; }
    .ai li .tags em { font: 600 11px var(--nx-font-body); color: var(--nx-danger); background: var(--nx-danger-soft); border-radius: 999px; padding: 2px 8px; }
    .notice { margin-top: 10px !important; padding-top: 8px; border-top: 1px solid var(--nx-line); font-size: 11.5px; color: var(--nx-muted); }
    .bubble.alert { background: var(--nx-danger-soft); border: 1.5px solid var(--nx-danger); font-weight: 500; }
    .call { display: inline-flex; align-items: center; gap: 6px; margin-top: 10px; background: var(--nx-danger); color: #fff; border-radius: 999px; padding: 10px 18px; font: 600 14px var(--nx-font-body); text-decoration: none; }
    .total { margin-top: 12px !important; font-family: var(--nx-font-display); font-weight: 600; }
    .typing { display: flex; gap: 4px; }
    .typing i { width: 7px; height: 7px; border-radius: 50%; background: var(--nx-muted); animation: blink 1s infinite; }
    .typing i:nth-child(2) { animation-delay: .15s; } .typing i:nth-child(3) { animation-delay: .3s; }
    @keyframes blink { 50% { opacity: .25; } }
    @media (prefers-reduced-motion: reduce) { .typing i { animation: none; } }
    ion-footer { background: var(--nx-bg); }
    .composer { padding: 8px 16px calc(10px + env(safe-area-inset-bottom, 0px)); display: flex; flex-direction: column; gap: 10px; }
    .send { display: flex; gap: 10px; align-items: center; }
    .send input { flex: 1; border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 12px 16px; font: 400 14.5px var(--nx-font-body); outline: none; min-width: 0; }
    .send input:focus { border-color: var(--nx-primary); }
    .send button { width: 46px; height: 46px; border-radius: 50%; border: 0; background: var(--nx-primary); color: #fff; font-size: 20px; display: grid; place-items: center; cursor: pointer; flex: none; }
    .send button:disabled { opacity: .5; }
    .send input.live { border-color: var(--nx-danger); }
    .send .mic { background: var(--nx-primary-soft); color: var(--nx-primary); }
    .send .lang { font: 600 14px var(--nx-font-body); }
    .send .mic.on { background: var(--nx-danger); color: #fff; animation: pulse 1.2s infinite; }
    @keyframes pulse { 0% { box-shadow: 0 0 0 0 rgba(229,57,53,.45); } 70% { box-shadow: 0 0 0 12px rgba(229,57,53,0); } 100% { box-shadow: 0 0 0 0 rgba(229,57,53,0); } }
    @media (prefers-reduced-motion: reduce) { .send .mic.on { animation: none; } }
  `,
})
export class AssistantPage implements AfterViewChecked, OnDestroy {
  readonly svc = inject(AssistantService);
  private readonly settings = inject(SettingsService);
  private readonly content = viewChild('content', { read: ElementRef<HTMLIonContentElement> });
  /** Set by the /medicines/assistant route: only the medicine conversation, answered on the phone. */
  readonly topic = input<'medicine' | undefined>(undefined);
  readonly med = computed(() => this.topic() === 'medicine');
  readonly turns = computed(() => (this.med() ? this.svc.turns().filter((t) => t.topic === 'medicine') : this.svc.turns()));
  readonly starters = computed(() => (this.med() ? MEDICINE_STARTERS : STARTERS));
  readonly voiceLang = signal<VoiceLang>('en-IN');
  readonly max = MAX_QUESTION_LENGTH;
  readonly draft = signal('');
  readonly listening = signal(false);
  readonly voiceOk = voiceSupported();
  readonly ttsOk = ttsSupported();
  /** The answer being read aloud, if any. */
  readonly speakingId = signal<string | null>(null);
  private lastCount = 0;
  private readonly vault = inject(PasswordVaultService);
  private readonly toast = inject(ToastService);
  /** Passwords shown in the chat: kept only in this page, never in the chat history, hidden after 30 s. */
  readonly revealed = signal<Record<string, string>>({});

  async reveal(id: string, label: string): Promise<void> {
    if (this.revealed()[id] !== undefined) return this.hidePw(id);
    const s = await this.vault.reveal(id, `Show ${label} password`);
    if (!s) return void this.toast.show('Verification needed to show passwords.', 'error');
    this.revealed.update((m) => ({ ...m, [id]: s.password || '(no password saved)' }));
    setTimeout(() => this.hidePw(id), 30_000);
  }

  async copyPw(id: string, label: string): Promise<void> {
    const s = await this.vault.reveal(id, `Copy ${label} password`);
    if (!s?.password) return void this.toast.show(s ? 'No password saved for this login.' : 'Verification needed to copy passwords.', s ? 'info' : 'error');
    await copySensitive(s.password);
    await this.toast.show('Password copied. The clipboard clears in 30 seconds.', 'success');
  }

  private hidePw(id: string): void {
    this.revealed.update((m) => {
      const { [id]: _, ...rest } = m;
      return rest;
    });
  }

  aiOff(): boolean {
    return this.settings.settings()?.ai_enabled === false;
  }

  chips(): string[] {
    const last = [...this.turns()].reverse().find((t) => t.reply);
    if (last?.reply?.suggestions.length) return last.reply.suggestions;
    return this.med() ? ['Expired medicines', 'Show possible medicine interactions', 'గడువు తీరిన మందులు చూపించు'] : ['Category-wise spending this month', 'Internet bill this year', 'Pending bills'];
  }

  toggleLang(): void {
    this.voiceLang.update((l) => (l === 'te-IN' ? 'en-IN' : 'te-IN'));
  }

  /** Emergency answers: the helpline named in the answer (14416), else 112. */
  callNumber(answer: string): string {
    return answer.includes('14416') ? '14416' : '112';
  }

  ask(q: string): void {
    this.draft.set('');
    void this.stopReading();
    void this.svc.ask(q, !this.aiOff(), this.topic());
  }

  /** A question asked by voice gets its answer read aloud too. */
  private async askAndSpeak(q: string): Promise<void> {
    this.draft.set('');
    await this.stopReading();
    await this.svc.ask(q, !this.aiOff(), this.topic());
    const last = this.turns().at(-1);
    if (last?.role === 'assistant' && this.ttsOk) await this.read(last);
  }

  toggleSpeak(t: ChatTurn): void {
    if (this.speakingId() === t.id) void this.stopReading();
    else void this.read(t);
  }

  private async read(t: ChatTurn): Promise<void> {
    const text = spokenText(t);
    if (!text) return;
    this.speakingId.set(t.id);
    await speak(text);
    if (this.speakingId() === t.id) this.speakingId.set(null);
  }

  private async stopReading(): Promise<void> {
    if (this.speakingId() === null) return;
    this.speakingId.set(null);
    await stopSpeaking();
  }

  /** Mic tap: listen, show the words live, then send the transcript the assistant understands best. */
  async toggleVoice(): Promise<void> {
    if (this.listening()) return void stopListening();
    if (this.svc.busy()) return;
    await this.stopReading();
    const before = this.draft();
    this.listening.set(true);
    const res = await listen({ partial: (t) => this.draft.set(t), state: (on) => this.listening.set(on) }, this.med() ? this.voiceLang() : 'en-IN');
    this.listening.set(false);
    if (!res.ok) {
      this.draft.set(before);
      const msg = {
        denied: 'Allow microphone access to ask by voice.',
        unavailable: 'Voice input is not available on this device.',
        'no-speech': "I didn't catch that. Tap the mic and try again.",
        error: 'Voice input stopped. Please try again.',
      }[res.reason];
      return void this.toast.show(msg, res.reason === 'no-speech' ? 'info' : 'error');
    }
    const q = await this.svc.bestVoiceQuery(res.alternatives, this.topic());
    if (q) await this.askAndSpeak(q);
    else this.draft.set(before);
  }

  ngOnDestroy(): void {
    if (this.listening()) void stopListening();
    void stopSpeaking();
  }

  ngAfterViewChecked(): void {
    const n = this.turns().length + (this.svc.busy() ? 1 : 0);
    if (n !== this.lastCount) {
      this.lastCount = n;
      void this.content()?.nativeElement.scrollToBottom(250);
    }
  }
}

const rupees = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/** "1,850 rupees": read naturally by Indian English voices (the ₹ sign is not always spoken). */
function spokenAmount(paise: number): string {
  return `${rupees.format(paise / 100)} rupees`;
}

/** What is read aloud for an answer: the answer, up to five items and the total. Passwords never. */
function spokenText(t: ChatTurn): string {
  if (t.error) return t.error;
  const r = t.reply;
  if (!r) return '';
  const parts = [r.answer];
  const items = r.items.filter((i) => !i.secretId);
  for (const i of items.slice(0, 5)) parts.push(i.amount !== null ? `${i.label}, ${spokenAmount(i.amount)}.` : `${i.label}.`);
  if (items.length > 5) parts.push(`And ${items.length - 5} more.`);
  if (r.total !== null) parts.push(`${r.totalLabel ?? 'Total'}: ${spokenAmount(r.total)}.`);
  if (r.notice) parts.push(r.notice);
  return parts.join(' ');
}
