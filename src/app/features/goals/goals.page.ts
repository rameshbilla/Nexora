import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { goalLook } from '../../shared/domain/goal-look';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { goalProgress } from '../../shared/domain/wealth';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { CountUpComponent } from '../../shared/ui/count-up.component';
import { MountainSceneComponent } from '../../shared/ui/mountain-scene.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';

const BURST = Array.from({ length: 14 }, (_, i) => ({ a: (i / 14) * 360, e: ['🎉', '✨', '💜', '⭐'][i % 4] }));

/** Savings goals: progress per goal, add money / withdraw, add and edit goals. */
@Component({
  selector: 'nx-goals',
  imports: [IonContent, IonIcon, MountainSceneComponent, BackHeaderComponent, CountUpComponent, EmptyStateComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="My Goals" fallback="/tabs/home">
        <button class="nx-icon-btn" type="button" (click)="openForm(null)" aria-label="Add goal"><ion-icon name="add"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        <section class="banner" aria-label="Goals summary">
          <nx-mountain-scene class="art" tone="page" />
          <div class="words">
            <h1>Small Steps<br /><span>Big Dreams</span></h1>
            <p>Save, plan and reach your goals.</p>
            @if (totals().target > 0) {
              <div class="sum"><b><nx-count-up [value]="totals().saved" /></b><small>saved of {{ totals().target | inr }}</small></div>
            }
          </div>
        </section>

        @if (formOpen()) {
          <form class="nx-card form" (submit)="$event.preventDefault(); save()" aria-label="Goal form">
            <h2>{{ editing() ? 'Edit goal' : 'New goal' }}</h2>
            <div class="nx-field"><label for="g-name">Goal</label><input id="g-name" maxlength="80" [value]="fName()" (input)="fName.set($any($event.target).value)" placeholder="e.g. New car, Dream house, Goa trip" /></div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="g-target">Target (₹)</label><input id="g-target" inputmode="decimal" [value]="fTarget()" (input)="fTarget.set($any($event.target).value)" /></div>
              <div class="nx-field"><label for="g-date">By (optional)</label><input id="g-date" type="date" [value]="fDate()" (change)="fDate.set($any($event.target).value)" /></div>
            </div>
            @if (fName().trim()) {
              <p class="preview"><span class="gi" [style.--c]="look(fName()).color">{{ look(fName()).emoji }}</span> Looks like this</p>
            }
            @if (fError(); as e) { <p class="err" role="alert">{{ e }}</p> }
            <div class="btns">
              <button class="nx-btn" type="submit">{{ editing() ? 'Save changes' : 'Save goal' }}</button>
              <button class="nx-btn outline" type="button" (click)="formOpen.set(false)">Cancel</button>
            </div>
          </form>
        }

        <div class="nx-list goals" aria-label="Goals">
          @for (p of goals(); track p.goal.id; let i = $index) {
            <article class="nx-card goal" [class.open]="open() === p.goal.id" [class.done]="p.state === 'done'" [style.--c]="look(p.goal.name).color" [style.animation-delay.ms]="i * 70">
              <button type="button" class="gtop" (click)="toggle(p.goal.id)" [attr.aria-expanded]="open() === p.goal.id">
                <span class="gi">{{ look(p.goal.name).emoji }}</span>
                <span class="gb">
                  <span class="gt"><b>{{ p.goal.name }}</b><b class="pct">{{ p.pct }}%</b></span>
                  <span class="nx-muted small">{{ p.goal.target_amount | inr }} goal@if (p.goal.target_date) { · by {{ p.goal.target_date | shortDate }} }</span>
                  <span class="bar" role="progressbar" [attr.aria-valuenow]="p.pct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="p.pct + '% saved'"><i [style.width.%]="p.pct"></i></span>
                  <span class="gl"><span>{{ p.goal.saved_amount | inr }} saved</span><span>{{ p.state === 'done' ? 'Reached 🎉' : (p.left | inr) + ' left' }}</span></span>
                </span>
              </button>
              @if (open() === p.goal.id) {
                <div class="acts">
                  @switch (p.state) {
                    @case ('on_track') { <span class="nx-pill ok">On track</span><span class="nx-muted small">Save {{ p.perMonth! | inr }}/month · {{ p.monthsLeft }} month{{ p.monthsLeft === 1 ? '' : 's' }} left</span> }
                    @case ('behind') { <span class="nx-pill warn">Behind</span><span class="nx-muted small">Save {{ p.perMonth! | inr }}/month to make it</span> }
                    @case ('overdue') { <span class="nx-pill bad">Date passed</span><span class="nx-muted small">Pick a new date or keep saving</span> }
                    @case ('no_date') { <span class="nx-muted small">Add a target date to see how much to save each month.</span> }
                  }
                  @if (p.state !== 'done') {
                    <form class="addrow" (submit)="$event.preventDefault(); move(p.goal.id, false)">
                      <input inputmode="decimal" placeholder="Amount ₹" aria-label="Amount" [value]="amount()" (input)="amount.set($any($event.target).value)" />
                      <button class="nx-btn sm" type="submit">Add</button>
                      <button class="nx-btn sm outline" type="button" (click)="move(p.goal.id, true)">Withdraw</button>
                    </form>
                  }
                  <div class="links">
                    <button type="button" (click)="openForm(p.goal.id)"><ion-icon name="create-outline"></ion-icon> Edit</button>
                    <button type="button" class="danger" (click)="remove(p.goal.id, p.goal.name)"><ion-icon name="trash-outline"></ion-icon> Delete</button>
                  </div>
                </div>
              }
              @if (burst() === p.goal.id) {
                <span class="burst" aria-hidden="true">@for (b of burstBits; track $index) { <i [style.--a.deg]="b.a">{{ b.e }}</i> }</span>
              }
            </article>
          } @empty {
            <nx-empty-state icon="flag-outline" title="No goals yet" text="Saving for a car, a house, a trip or an emergency fund? Add a goal and see how much to put aside each month." />
          }
        </div>
        @if (!formOpen()) {
          <button class="nx-btn add" type="button" (click)="openForm(null)"><ion-icon name="add"></ion-icon> Add a goal</button>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .banner { position: relative; overflow: hidden; border-radius: var(--nx-radius-hero); min-height: 190px; background: linear-gradient(180deg, color-mix(in srgb, var(--nx-primary-soft) 85%, #fff), var(--nx-surface)); box-shadow: var(--nx-shadow-card); padding: 18px; }
    .art { position: absolute; right: -6px; bottom: 0; top: 0; width: 62%; }
    .words { position: relative; max-width: 58%; }
    h1 { margin: 0; font: 800 26px/1.08 var(--nx-font-display); color: var(--nx-ink); }
    h1 span { background: linear-gradient(90deg, var(--nx-primary), var(--nx-hero-b)); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .words p { margin: 8px 0 0; font-size: 12.5px; color: var(--nx-muted); }
    .sum { margin-top: 12px; display: inline-flex; flex-direction: column; background: var(--nx-surface); border-radius: 12px; padding: 6px 10px; box-shadow: var(--nx-shadow-card); }
    .sum b { font: 700 15px var(--nx-font-display); color: var(--nx-primary); }
    .sum small { font-size: 11px; color: var(--nx-muted); }
    .form h2 { font: 600 16px var(--nx-font-display); margin: 0 0 10px; }
    .form { display: flex; flex-direction: column; gap: 10px; }
    .preview { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 13px; color: var(--nx-muted); }
    .btns { display: flex; gap: 8px; }
    .err { color: var(--nx-danger); font-size: 13px; margin: 0; }
    .goal { position: relative; padding: 14px; animation: nx-rise .5s cubic-bezier(.2,.8,.2,1) both; }
    .gtop { display: flex; gap: 14px; align-items: center; width: 100%; border: 0; background: none; padding: 0; text-align: left; font: inherit; color: inherit; cursor: pointer; }
    .gi { flex: none; width: 58px; height: 58px; border-radius: 18px; display: grid; place-items: center; font-size: 30px; background: color-mix(in srgb, var(--c) 16%, var(--nx-surface)); box-shadow: inset 0 -4px 0 color-mix(in srgb, var(--c) 18%, transparent); }
    .preview .gi { width: 40px; height: 40px; font-size: 22px; border-radius: 12px; }
    .goal:hover .gi, .goal.open .gi { animation: nx-bounce .5s; }
    .gb { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    .gt { display: flex; justify-content: space-between; gap: 8px; font-size: 15px; }
    .pct { color: var(--c); font: 700 17px var(--nx-font-display); }
    .small { font-size: 12px; }
    .bar { height: 9px; border-radius: 5px; background: var(--nx-surface-2); overflow: hidden; margin-top: 2px; }
    .bar i { display: block; height: 100%; border-radius: 5px; background: linear-gradient(90deg, color-mix(in srgb, var(--c) 70%, #fff), var(--c)); }
    .gl { display: flex; justify-content: space-between; font-size: 12px; color: var(--nx-muted); }
    .done .pct { color: var(--nx-success); }
    .acts { display: flex; flex-direction: column; gap: 10px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--nx-line); animation: nx-rise .3s both; }
    .acts > .nx-pill { align-self: flex-start; }
    .addrow { display: flex; gap: 6px; }
    .addrow input { flex: 1; min-width: 0; border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 8px 10px; font: 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); }
    .links { display: flex; gap: 16px; }
    .links button { display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; color: var(--nx-primary); font: 600 13px var(--nx-font-body); padding: 0; }
    .links .danger { color: var(--nx-danger); }
    .add { align-self: center; }
    .burst { position: absolute; left: 44px; top: 44px; pointer-events: none; }
    .burst i { position: absolute; font-style: normal; font-size: 16px; animation: fly 1.1s cubic-bezier(.2,.8,.2,1) forwards; }
    @keyframes fly { from { transform: rotate(var(--a)) translateX(0) scale(.4); opacity: 1; } to { transform: rotate(var(--a)) translateX(90px) scale(1.1); opacity: 0; } }
  `,
})
export class GoalsPage implements OnInit {
  private readonly store = inject(DataStore);
  private readonly toast = inject(ToastService);

  readonly goals = computed(() =>
    this.store.goals
      .items()
      .filter((g) => !g.deleted_at)
      .map((g) => goalProgress(g))
      .sort((a, b) => Number(a.state === 'done') - Number(b.state === 'done')),
  );
  readonly totals = computed(() => this.goals().reduce((s, p) => ({ saved: s.saved + Math.min(p.goal.saved_amount, p.goal.target_amount), target: s.target + p.goal.target_amount }), { saved: 0, target: 0 }));
  readonly open = signal<string | null>(null);
  readonly amount = signal('');
  readonly burst = signal<string | null>(null);
  readonly burstBits = BURST;

  readonly formOpen = signal(false);
  readonly editing = signal<string | null>(null);
  readonly fName = signal('');
  readonly fTarget = signal('');
  readonly fDate = signal('');
  readonly fError = signal<string | null>(null);

  ngOnInit(): void {
    void this.store.goals.load();
  }

  look(name: string) {
    return goalLook(name);
  }

  toggle(id: string): void {
    this.amount.set('');
    this.open.set(this.open() === id ? null : id);
  }

  openForm(id: string | null): void {
    const g = id ? this.store.goals.items().find((x) => x.id === id) : null;
    this.editing.set(g?.id ?? null);
    this.fName.set(g?.name ?? '');
    this.fTarget.set(g ? String(g.target_amount / 100) : '');
    this.fDate.set(g?.target_date ?? '');
    this.fError.set(null);
    this.formOpen.set(true);
  }

  async save(): Promise<void> {
    const name = this.fName().trim();
    const target = parseRupees(this.fTarget());
    const err = !name ? 'Name the goal.' : !target ? 'Enter the target amount.' : this.fDate() && !/^\d{4}-\d{2}-\d{2}$/.test(this.fDate()) ? 'Pick a valid date.' : null;
    this.fError.set(err);
    if (err) return;
    try {
      const row = { name: name.slice(0, 80), target_amount: target!, target_date: this.fDate() || null };
      const id = this.editing();
      if (id) await this.store.goals.patch(id, row);
      else await this.store.goals.add({ ...row, saved_amount: 0 });
      this.formOpen.set(false);
      await this.toast.show(id ? 'Goal updated' : 'Goal added. Small steps, big dreams!', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async move(id: string, withdraw: boolean): Promise<void> {
    const g = this.store.goals.items().find((x) => x.id === id);
    const amt = parseRupees(this.amount());
    if (!g || !amt) {
      await this.toast.show('Enter an amount.', 'info');
      return;
    }
    const saved = Math.max(0, g.saved_amount + (withdraw ? -amt : amt));
    try {
      await this.store.goals.patch(id, { saved_amount: saved });
      this.amount.set('');
      if (!withdraw && saved >= g.target_amount) {
        this.burst.set(id);
        setTimeout(() => this.burst.set(null), 1300);
        await this.toast.show(`🎉 You reached "${g.name}"!`, 'success');
      } else {
        await this.toast.show(withdraw ? `Took out ${formatInr(amt)}` : `Added ${formatInr(amt)}`, 'success');
      }
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async remove(id: string, name: string): Promise<void> {
    try {
      await this.store.goals.remove(id);
      this.open.set(null);
      await this.toast.show(`"${name}" deleted`, 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
