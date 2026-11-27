import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';

@Component({
  selector: 'nx-empty-state',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="nx-empty">
      <ion-icon [name]="icon()" aria-hidden="true"></ion-icon>
      <h3>{{ title() }}</h3>
      <p>{{ text() }}</p>
      <ng-content />
    </div>
  `,
})
export class EmptyStateComponent {
  readonly icon = input('sparkles-outline');
  readonly title = input.required<string>();
  readonly text = input('');
}

@Component({
  selector: 'nx-error-state',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="nx-banner err" role="alert">
      <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
      <span style="flex:1">{{ message() }}</span>
      <ng-content />
    </div>
  `,
})
export class ErrorStateComponent {
  readonly message = input.required<string>();
}

@Component({
  selector: 'nx-skeleton-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="nx-list" aria-busy="true" aria-label="Loading">
      @for (i of rows(); track i) {
        <div class="nx-skel"></div>
      }
    </div>
  `,
})
export class SkeletonListComponent {
  readonly count = input(4);
  rows() {
    return Array.from({ length: this.count() }, (_, i) => i);
  }
}
