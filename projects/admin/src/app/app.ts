import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { OverlaysComponent } from './shared/overlays';

@Component({
  selector: 'ax-root',
  imports: [RouterOutlet, OverlaysComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<router-outlet /><ax-overlays />`,
})
export class App {}
