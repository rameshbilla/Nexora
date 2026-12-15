import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { fmt, STATUS_TONE } from '../core/format';

/** Status word with a tone. Text always carries the meaning; color only reinforces it. */
@Component({
  selector: 'ax-pill',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="pill" [class]="'pill ' + tone()">{{ text() }}</span>`,
})
export class PillComponent {
  readonly value = input.required<string>();
  readonly label = input<string>();
  protected readonly tone = computed(() => STATUS_TONE[this.value()] ?? 'muted');
  protected readonly text = computed(() => this.label() ?? fmt.label(this.value()));
}
