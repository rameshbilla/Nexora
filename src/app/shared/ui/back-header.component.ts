import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { IonIcon, NavController } from '@ionic/angular';

/** Screen header with a back button, title and optional action slot. */
@Component({
  selector: 'nx-back-header',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="nx-header">
      <div class="lead">
        <button class="nx-icon-btn" type="button" (click)="back()" aria-label="Back">
          <ion-icon name="chevron-back"></ion-icon>
        </button>
        <h1 class="nx-title">{{ title() }}</h1>
      </div>
      <div class="actions"><ng-content /></div>
    </header>
  `,
})
export class BackHeaderComponent {
  private readonly nav = inject(NavController);
  readonly title = input.required<string>();
  readonly fallback = input('/tabs/home');

  back(): void {
    if (window.history.length > 1) this.nav.back();
    else void this.nav.navigateBack(this.fallback());
  }
}
