import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { arrangeItems } from '../../core/config/app-config';
import { AppConfigService } from '../../core/config/app-config.service';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { HOME_SHORTCUTS, HomeShortcut } from '../home/home-shortcuts';

/** Lets the user choose and order the shortcuts on their Home screen. */
@Component({
  selector: 'nx-dashboard-prefs',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Customise Home" fallback="/tabs/home" />
      <main class="nx-page">
        <p class="nx-muted intro">Choose which shortcuts appear on your Home screen and in what order. Hiding a shortcut never deletes anything.</p>
        <ul class="nx-list" aria-label="Home shortcuts">
          @for (s of ordered(); track s.id; let i = $index, last = $last) {
            <li class="nx-row" [class.off]="hidden().has(s.id)">
              <span [class]="'nx-tile ' + s.color"><ion-icon [name]="s.icon" aria-hidden="true"></ion-icon></span>
              <span class="body">
                <span class="title">{{ s.label }}</span>
                <span class="sub nx-muted">{{ available(s) ? s.hint : 'Turned off by Nexora for now' }}</span>
              </span>
              <button class="ic" type="button" [disabled]="i === 0" (click)="move(i, -1)" [attr.aria-label]="'Move ' + s.label + ' up'"><ion-icon name="chevron-up"></ion-icon></button>
              <button class="ic" type="button" [disabled]="last" (click)="move(i, 1)" [attr.aria-label]="'Move ' + s.label + ' down'"><ion-icon name="chevron-down"></ion-icon></button>
              <button class="ic" type="button" (click)="toggle(s.id)" [attr.aria-pressed]="!hidden().has(s.id)" [attr.aria-label]="(hidden().has(s.id) ? 'Show ' : 'Hide ') + s.label">
                <ion-icon [name]="hidden().has(s.id) ? 'eye-off-outline' : 'eye-outline'"></ion-icon>
              </button>
            </li>
          }
        </ul>
        <div class="nx-grid-2">
          <button class="nx-btn" type="button" [disabled]="busy()" (click)="save()">{{ busy() ? 'Saving…' : 'Save' }}</button>
          <button class="nx-btn outline" type="button" [disabled]="busy()" (click)="reset()">Reset to default</button>
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .intro { font-size: 13.5px; margin: 0; line-height: 1.5; }
    ul { list-style: none; margin: 0; padding: 0; }
    .nx-row { padding: 8px 8px 8px 12px; gap: 6px; }
    .nx-row.off .nx-tile, .nx-row.off .body { opacity: .45; }
    .body { flex: 1; display: flex; flex-direction: column; min-width: 0; margin-left: 6px; }
    .title { font-weight: 600; font-size: 14px; }
    .sub { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ic { background: none; border: 0; width: 36px; height: 36px; display: grid; place-items: center; font-size: 19px; color: var(--nx-ink); border-radius: 10px; cursor: pointer; }
    .ic:disabled { opacity: .25; cursor: default; }
    .ic:active:not(:disabled) { background: var(--nx-primary-soft); }
  `,
})
export class DashboardPrefsPage implements OnInit {
  private readonly config = inject(AppConfigService);
  private readonly toast = inject(ToastService);
  readonly order = signal<string[]>([]);
  readonly hidden = signal(new Set<string>());
  readonly busy = signal(false);
  /** Set once the user changes something, so a late server answer does not undo it. */
  private touched = false;
  readonly ordered = computed(() => {
    const byId = new Map(HOME_SHORTCUTS.map((s) => [s.id, s]));
    return this.order().map((id) => byId.get(id)!).filter(Boolean);
  });

  ngOnInit(): void {
    void this.config.loadPrefs().finally(() => this.touched || this.fromPrefs());
    this.fromPrefs();
  }

  private fromPrefs(): void {
    const p = this.config.prefs();
    this.order.set(arrangeItems(HOME_SHORTCUTS, (s) => s.id, p.order, []).map((s) => s.id));
    this.hidden.set(new Set(p.hidden.filter((id) => HOME_SHORTCUTS.some((s) => s.id === id))));
  }

  available(s: HomeShortcut): boolean {
    return this.config.isAvailable(s.link);
  }

  move(i: number, by: -1 | 1): void {
    const list = [...this.order()];
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    this.touched = true;
    [list[i], list[j]] = [list[j], list[i]];
    this.order.set(list);
  }

  toggle(id: string): void {
    this.touched = true;
    this.hidden.update((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  reset(): void {
    this.touched = true;
    this.order.set(HOME_SHORTCUTS.map((s) => s.id));
    this.hidden.set(new Set());
  }

  async save(): Promise<void> {
    this.busy.set(true);
    try {
      await this.config.savePrefs({ hidden: [...this.hidden()], order: this.order() });
      await this.toast.show('Home screen updated', 'success');
    } catch {
      // Already applied on this phone; the server copy updates next time.
      await this.toast.show('Saved on this phone. It will sync when the server is reachable.', 'info');
    } finally {
      this.busy.set(false);
    }
  }
}
