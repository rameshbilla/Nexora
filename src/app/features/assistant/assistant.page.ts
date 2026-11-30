import { AfterViewChecked, ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { IonContent, IonFooter, IonIcon } from '@ionic/angular';
import { SettingsService } from '../../core/settings/settings.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { InrPipe } from '../../shared/ui/pipes';
import { AssistantService, MAX_QUESTION_LENGTH } from './assistant.service';

const STARTERS = [
  'How much did I pay for internet bills in the last 6 months?',
  'Category-wise spending this month',
  'How much did I spend on Swiggy this year?',
  'What are my pending bills?',
  'Which EMI is due next?',
];

@Component({
  selector: 'nx-assistant',
  imports: [IonContent, IonFooter, IonIcon, BackHeaderComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content #content>
      <nx-back-header title="AI Financial Assistant" fallback="/tabs/home">
        <button class="nx-icon-btn" type="button" (click)="svc.clear()" aria-label="Clear chat"><ion-icon name="ellipsis-vertical"></ion-icon></button>
      </nx-back-header>

      <main class="chat" aria-live="polite">
        @if (aiOff()) {
          <div class="nx-banner warn"><ion-icon name="information-circle-outline"></ion-icon><span>AI processing is off in Privacy settings. Answers are worked out on this phone only.</span></div>
        }
        @if (svc.turns().length === 0) {
          <div class="intro">
            <span class="bot big" aria-hidden="true"><ion-icon name="sparkles"></ion-icon></span>
            <h2>Ask about your money</h2>
            <p class="nx-muted">Ask about any bill, payee, category or period. Answers are calculated exactly from your transactions and messages. The assistant can't make payments.</p>
            <div class="starters">
              @for (s of starters; track s) { <button type="button" (click)="ask(s)">{{ s }}</button> }
            </div>
          </div>
        }

        @for (t of svc.turns(); track t.id) {
          @if (t.role === 'user') {
            <div class="bubble user">{{ t.text }}</div>
          } @else {
            <div class="row">
              <span class="bot" aria-hidden="true"><ion-icon name="happy-outline"></ion-icon></span>
              <div class="bubble ai">
                @if (t.error) {
                  <span class="nx-due">{{ t.error }}</span>
                } @else if (t.reply; as r) {
                  <p>{{ r.answer }}</p>
                  @if (r.items.length) {
                    <ul>
                      @for (i of r.items; track $index) {
                        <li>
                          <ion-icon name="checkmark-circle" aria-hidden="true"></ion-icon>
                          <span><b>{{ i.label }}@if (i.amount !== null) { – {{ i.amount | inr }} }</b><span class="nx-muted">({{ i.detail }})</span></span>
                        </li>
                      }
                    </ul>
                  }
                  @if (r.total !== null) { <p class="total">{{ r.totalLabel }}: {{ r.total | inr }}</p> }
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
          <input type="text" placeholder="Ask anything..." [value]="draft()" (input)="draft.set($any($event.target).value)" [attr.maxlength]="max" aria-label="Ask the assistant" />
          <button type="submit" [disabled]="!draft().trim() || svc.busy()" aria-label="Send"><ion-icon name="send"></ion-icon></button>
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
    .ai li .nx-muted { font-size: 12.5px; }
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
  `,
})
export class AssistantPage implements AfterViewChecked {
  readonly svc = inject(AssistantService);
  private readonly settings = inject(SettingsService);
  private readonly content = viewChild('content', { read: ElementRef<HTMLIonContentElement> });
  readonly starters = STARTERS;
  readonly max = MAX_QUESTION_LENGTH;
  readonly draft = signal('');
  private lastCount = 0;

  aiOff(): boolean {
    return this.settings.settings()?.ai_enabled === false;
  }

  chips(): string[] {
    const last = [...this.svc.turns()].reverse().find((t) => t.reply);
    return last?.reply?.suggestions.length ? last.reply.suggestions : ['Category-wise spending this month', 'Internet bill this year', 'Pending bills'];
  }

  ask(q: string): void {
    this.draft.set('');
    void this.svc.ask(q, !this.aiOff());
  }

  ngAfterViewChecked(): void {
    const n = this.svc.turns().length + (this.svc.busy() ? 1 : 0);
    if (n !== this.lastCount) {
      this.lastCount = n;
      void this.content()?.nativeElement.scrollToBottom(250);
    }
  }
}
