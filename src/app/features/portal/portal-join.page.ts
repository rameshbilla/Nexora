import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { readCode } from '../../shared/domain/customer-invite';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { PortalService } from './portal.service';

/** Someone already signed in uses an invitation: their own account is linked, no second one is made. */
@Component({
  selector: 'nx-portal-join',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <nx-back-header title="Use an invitation" fallback="/tabs/profile" />
      <main class="nx-page">
        <p class="rn-note"><ion-icon name="information-circle-outline"></ion-icon><span>This links your rent or loan to the account you are using now. The owner or lender sees your name and when you last opened the app. They cannot see anything else in your Nexora.</span></p>
        @if (error()) { <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div> }
        <form class="nx-form" (submit)="$event.preventDefault(); join()" novalidate>
          <div class="nx-field"><label for="pj-code">Code</label><input id="pj-code" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD-EFGH-JKLM-NPQR" [value]="text()" (input)="text.set($any($event.target).value)" /></div>
          <button class="nx-btn" type="submit" [disabled]="busy() || !code()">{{ busy() ? 'Linking…' : 'Link to my account' }}</button>
        </form>
      </main>
    </ion-content>
  `,
})
export class PortalJoinPage implements OnInit {
  private readonly svc = inject(PortalService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  readonly text = signal('');
  readonly code = computed(() => readCode(this.text()));
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.text.set((history.state as { code?: string } | null)?.code ?? '');
  }

  async join(): Promise<void> {
    const code = this.code();
    if (!code || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.svc.join(code);
      await this.toast.show('Linked to your account', 'success');
      await this.router.navigateByUrl('/portal', { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not use this code.');
    } finally {
      this.busy.set(false);
    }
  }
}
