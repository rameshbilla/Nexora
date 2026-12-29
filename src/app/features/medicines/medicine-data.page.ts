import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { isShareCancel } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { MedicineService } from './medicine.service';

/** Where medicine data is kept, and the user's controls over it: export and delete. */
@Component({
  selector: 'nx-medicine-data',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Medicine data" fallback="/medicines" />
      <main class="nx-page">
        <section class="nx-card md-fact"><h2><ion-icon name="lock-closed-outline"></ion-icon>Your privacy</h2>
          <p>Medicines are saved to your Nexora account, where only you can open them. This phone keeps an encrypted copy so search works offline; it is erased when you sign out.</p>
          <p>Medicine questions are answered on this phone. They, and your records, are not sent to an AI service.</p>
          <p>Labels are read on this phone. Reminders never show a medicine's name.</p></section>
        <section class="nx-card md-fact"><h2><ion-icon name="download-outline"></ion-icon>Export</h2>
          <p>The file is not encrypted. Share it only with people you trust.</p>
          <div class="md-row-acts"><button class="nx-btn sm" type="button" (click)="export('csv')" [disabled]="busy()">Excel (CSV)</button><button class="nx-btn sm outline" type="button" (click)="export('json')" [disabled]="busy()">Full copy (JSON)</button></div></section>
        <section class="nx-card md-fact"><h2><ion-icon name="trash-outline"></ion-icon>Delete everything</h2>
          <p>Deletes every medicine, pack, source, reminder, photo and category you added. Family members stay in the Personal Vault. This cannot be undone.</p>
          @if (asking()) {
            <div class="nx-field" style="margin-top: 10px"><label for="md-del">Type DELETE to confirm</label><input id="md-del" autocomplete="off" [value]="word()" (input)="word.set($any($event.target).value)" /></div>
            <div class="md-row-acts"><button class="nx-btn sm danger" type="button" (click)="remove()" [disabled]="busy() || word().trim() !== 'DELETE'">{{ busy() ? 'Deleting…' : 'Delete all medicine data' }}</button><button class="nx-btn sm ghost" type="button" (click)="asking.set(false)">Cancel</button></div>
          } @else { <div class="md-row-acts"><button class="nx-btn sm danger" type="button" (click)="asking.set(true)">Delete all medicine data</button></div> }</section>
      </main>
    </ion-content>
  `,
})
export class MedicineDataPage {
  readonly svc = inject(MedicineService);
  private readonly toast = inject(ToastService);
  readonly asking = signal(false);
  readonly word = signal('');
  readonly busy = signal(false);

  async export(kind: 'csv' | 'json'): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.load();
      await this.svc.export(kind);
    } catch (e) {
      if (!isShareCancel(e)) void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.deleteAll();
      this.asking.set(false);
      this.word.set('');
      void this.toast.show('All medicine data deleted', 'success');
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
