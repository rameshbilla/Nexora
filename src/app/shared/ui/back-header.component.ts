import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { IonIcon, IonRouterOutlet, NavController } from '@ionic/angular';
import { goBack } from './go-back';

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
        <h1 class="nx-title" [class.long]="title().length > 13 && title().length <= 18" [class.longer]="title().length > 18" [attr.title]="title()">{{ title() }}</h1>
      </div>
      <div class="actions"><ng-content /></div>
    </header>
  `,
})
export class BackHeaderComponent {
  private readonly nav = inject(NavController);
  /** The outlet showing this screen: knows whether there is a screen to go back to. */
  private readonly outlet = inject(IonRouterOutlet, { optional: true });
  readonly title = input.required<string>();
  readonly fallback = input('/tabs/home');

  back(): void {
    void goBack(this.outlet, this.nav, this.fallback());
  }
}
